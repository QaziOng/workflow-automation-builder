import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { createHash, randomBytes } from "node:crypto";

import User from "../models/user.model.js";
import EmailVerification from "../models/email-verification.model.js";
import MagicLink from "../models/magic-link.model.js";
import PasswordReset from "../models/password-reset.model.js";
import { getClientOrigin } from "../config/environment.js";
import { httpError } from "../utils/http-error.js";
import {
  canResend,
  generateChallengeReference,
  generateOtp,
  hashChallengeReference,
  getOtpExpiry,
  hashOtp,
  MAX_ATTEMPTS,
  verifyOtpHash,
} from "../services/otp.service.js";
import {
  sendLoginOtp,
  sendMagicLoginEmail,
  sendPasswordResetEmail,
  sendVerificationOtp,
} from "../services/mail.service.js";

const authCookieName = "authToken";
const tokenLifetimeSeconds = 60 * 60;

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw httpError(
      500,
      "SERVER_MISCONFIGURED",
      "Authentication is not configured",
    );
  }
  return secret;
}

function getCookieOptions() {
  const isProduction = process.env.NODE_ENV === "production";

  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
    path: "/",
    maxAge: tokenLifetimeSeconds * 1000,
  };
}

export function toPublicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    isEmailVerified: user.isEmailVerified,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export function issueAuthCookie(res, user) {
  const token = jwt.sign(
    { sub: user.id, ver: user.authVersion },
    getJwtSecret(),
    { expiresIn: tokenLifetimeSeconds },
  );
  res.cookie(authCookieName, token, getCookieOptions());
}

export async function register(req, res) {
  const { name, email, password } = req.validatedBody;
  const passwordHash = await bcrypt.hash(password, 12);

  const user = await User.create({ name, email, passwordHash });

  issueAuthCookie(res, user);
  return res.status(201).json({ data: toPublicUser(user) });
}

function getLoginOtpContext(userId, challengeHash) {
  return `login:${userId}:${challengeHash}`;
}

async function sendLoginCode(email, code, challenge) {
  try {
    await sendLoginOtp(email, code);
  } catch (error) {
    await EmailVerification.deleteOne({ _id: challenge._id });
    if (error.code === "SMTP_NOT_CONFIGURED") {
      throw httpError(
        503,
        "SMTP_NOT_CONFIGURED",
        "Email delivery is unavailable because SMTP credentials are not configured",
      );
    }
    throw httpError(
      502,
      "EMAIL_DELIVERY_FAILED",
      "We could not send the sign-in code",
    );
  }
}

export async function login(req, res) {
  const { email, password } = req.validatedBody;
  const user = await User.findOne({ email }).select("+passwordHash");

  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw httpError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  }

  if (user.isEmailVerified) {
    const challengeId = generateChallengeReference();
    const challengeHash = hashChallengeReference(challengeId);
    const code = generateOtp();

    await EmailVerification.deleteMany({ userId: user._id, purpose: "login" });
    const challenge = await EmailVerification.create({
      userId: user._id,
      codeHash: hashOtp(code, getLoginOtpContext(user.id, challengeHash)),
      purpose: "login",
      authVersion: user.authVersion,
      challengeHash,
      expiresAt: getOtpExpiry(),
      lastSentAt: new Date(),
    });
    await sendLoginCode(user.email, code, challenge);

    return res.status(200).json({
      data: {
        message: "Login verification code sent.",
        otpRequired: true,
        challengeId,
        resendAvailableInSeconds: 60,
      },
    });
  }

  issueAuthCookie(res, user);
  return res.status(200).json({ data: toPublicUser(user) });
}

export async function requestPasswordReset(req, res) {
  const { email } = req.validatedBody;
  const user = await User.findOne({ email });

  if (!user) {
    throw httpError(
      404,
      "USER_NOT_FOUND",
      "No account exists for that email address.",
    );
  }

  const token = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  const resetUrl = new URL("/reset-password", getClientOrigin());
  resetUrl.searchParams.set("token", token);
  const reset = await PasswordReset.findOneAndUpdate(
    { userId: user._id },
    { $set: { tokenHash, expiresAt, consumedAt: null } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );

  try {
    await sendPasswordResetEmail(user.email, resetUrl.toString());
  } catch (error) {
    await PasswordReset.updateOne(
      { _id: reset._id, tokenHash, consumedAt: null },
      { $set: { consumedAt: new Date() } },
    );
    if (error.code === "SMTP_NOT_CONFIGURED") {
      throw httpError(
        503,
        "SMTP_NOT_CONFIGURED",
        "Email delivery is unavailable because SMTP credentials are not configured",
      );
    }
    throw httpError(
      502,
      "EMAIL_DELIVERY_FAILED",
      "We could not send the password reset email",
    );
  }

  return res.status(200).json({
    data: { sent: true, message: "Password reset link sent." },
  });
}

export async function requestMagicLink(req, res) {
  const { email } = req.validatedBody;
  const user = await User.findOne({ email });

  if (!user) {
    throw httpError(
      404,
      "USER_NOT_FOUND",
      "No account exists for that email address.",
    );
  }
  if (!user.isEmailVerified) {
    throw httpError(
      403,
      "EMAIL_NOT_VERIFIED",
      "Verify your email address before using passwordless sign-in.",
    );
  }

  const token = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
  const loginUrl = new URL("/magic-login", getClientOrigin());
  loginUrl.searchParams.set("token", token);
  const magicLink = await MagicLink.findOneAndUpdate(
    { userId: user._id },
    {
      $set: {
        email: user.email,
        tokenHash,
        authVersion: user.authVersion,
        expiresAt,
        consumedAt: null,
      },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );

  try {
    await sendMagicLoginEmail(user.email, loginUrl.toString());
  } catch (error) {
    await MagicLink.updateOne(
      { _id: magicLink._id, tokenHash, consumedAt: null },
      { $set: { consumedAt: new Date() } },
    );
    if (error.code === "SMTP_NOT_CONFIGURED") {
      throw httpError(
        503,
        "SMTP_NOT_CONFIGURED",
        "Email delivery is unavailable because SMTP credentials are not configured",
      );
    }
    throw httpError(
      502,
      "EMAIL_DELIVERY_FAILED",
      "We could not send the sign-in link",
    );
  }

  return res.status(200).json({
    data: { sent: true, message: "Sign-in link sent." },
  });
}

export async function consumeMagicLink(req, res) {
  const { token } = req.validatedBody;
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const now = new Date();
  const magicLink = await MagicLink.findOneAndUpdate(
    { tokenHash, consumedAt: null, expiresAt: { $gt: now } },
    { $set: { consumedAt: now } },
    { returnDocument: "after" },
  );

  if (!magicLink) {
    throw httpError(
      410,
      "MAGIC_LINK_INVALID",
      "This sign-in link is invalid, expired, or has already been used.",
    );
  }

  const user = await User.findOne({
    _id: magicLink.userId,
    email: magicLink.email,
    isEmailVerified: true,
    authVersion: magicLink.authVersion,
  });
  if (!user) {
    throw httpError(
      410,
      "MAGIC_LINK_INVALID",
      "This sign-in link is invalid, expired, or has already been used.",
    );
  }

  issueAuthCookie(res, user);
  return res.status(200).json({ data: toPublicUser(user) });
}

export async function confirmPasswordReset(req, res) {
  const { token, password } = req.validatedBody;
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const now = new Date();
  const reset = await PasswordReset.findOneAndUpdate(
    { tokenHash, consumedAt: null, expiresAt: { $gt: now } },
    { $set: { consumedAt: now } },
    { returnDocument: "after" },
  );

  if (!reset) {
    throw httpError(
      410,
      "RESET_TOKEN_INVALID",
      "This password reset link is invalid or expired. Request a new one.",
    );
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const updatedUser = await User.updateOne(
    { _id: reset.userId },
    { $set: { passwordHash }, $inc: { authVersion: 1 } },
  );
  if (!updatedUser.matchedCount) {
    throw httpError(
      410,
      "RESET_TOKEN_INVALID",
      "This password reset link is invalid or expired. Request a new one.",
    );
  }

  await EmailVerification.deleteMany({
    userId: reset.userId,
    purpose: "login",
  });
  const { maxAge, ...clearOptions } = getCookieOptions();
  res.clearCookie(authCookieName, clearOptions);
  return res.status(200).json({ data: { message: "Password updated." } });
}

export async function resendLoginOtp(req, res) {
  const { challengeId } = req.validatedBody;
  const challengeHash = hashChallengeReference(challengeId);
  const challenge = await EmailVerification.findOne({
    challengeHash,
    purpose: "login",
    consumedAt: null,
  });

  if (!challenge) {
    throw httpError(
      410,
      "CHALLENGE_NOT_FOUND",
      "This sign-in challenge is invalid or expired",
    );
  }
  if (challenge.expiresAt <= new Date()) {
    throw httpError(
      410,
      "OTP_EXPIRED",
      "The sign-in code has expired. Sign in again to request a new code.",
    );
  }
  if (!canResend(challenge.lastSentAt)) {
    throw httpError(
      429,
      "RESEND_COOLDOWN",
      "Please wait before requesting another sign-in code",
    );
  }

  const user = await User.findById(challenge.userId);
  if (!user?.isEmailVerified) {
    throw httpError(
      410,
      "CHALLENGE_NOT_FOUND",
      "This sign-in challenge is no longer valid",
    );
  }
  if (
    challenge.authVersion !== user.authVersion &&
    (challenge.authVersion !== undefined || user.authVersion !== 0)
  ) {
    throw httpError(
      410,
      "CHALLENGE_NOT_FOUND",
      "This sign-in challenge is no longer valid",
    );
  }

  const sentAt = new Date();
  const code = generateOtp();
  const updatedChallenge = await EmailVerification.findOneAndUpdate(
    {
      _id: challenge._id,
      userId: user._id,
      purpose: "login",
      challengeHash,
      consumedAt: null,
      expiresAt: { $gt: sentAt },
      lastSentAt: challenge.lastSentAt,
    },
    {
      $set: {
        codeHash: hashOtp(code, getLoginOtpContext(user.id, challengeHash)),
        expiresAt: getOtpExpiry(),
        lastSentAt: sentAt,
      },
    },
    { returnDocument: "after" },
  );

  if (!updatedChallenge) {
    throw httpError(
      429,
      "RESEND_COOLDOWN",
      "Please wait before requesting another sign-in code",
    );
  }

  await sendLoginCode(user.email, code, updatedChallenge);
  return res.status(200).json({
    data: { sent: true, expiresInSeconds: 600, resendAvailableInSeconds: 60 },
  });
}

export async function verifyLoginOtp(req, res) {
  const { challengeId, otp } = req.validatedBody;
  const challengeHash = hashChallengeReference(challengeId);
  const challenge = await EmailVerification.findOne({
    challengeHash,
    purpose: "login",
    consumedAt: null,
  });

  if (!challenge) {
    throw httpError(
      410,
      "CHALLENGE_NOT_FOUND",
      "This sign-in challenge is invalid or has already been used",
    );
  }
  if (challenge.expiresAt <= new Date()) {
    throw httpError(
      410,
      "OTP_EXPIRED",
      "The sign-in code has expired. Sign in again to request a new code.",
    );
  }

  const user = await User.findById(challenge.userId);
  if (!user?.isEmailVerified) {
    throw httpError(
      410,
      "CHALLENGE_NOT_FOUND",
      "This sign-in challenge is no longer valid",
    );
  }
  if (
    challenge.authVersion !== user.authVersion &&
    (challenge.authVersion !== undefined || user.authVersion !== 0)
  ) {
    throw httpError(
      410,
      "CHALLENGE_NOT_FOUND",
      "This sign-in challenge is no longer valid",
    );
  }

  const context = getLoginOtpContext(user.id, challengeHash);
  if (!verifyOtpHash(otp, challenge.codeHash, context)) {
    const now = new Date();
    const attempted = await EmailVerification.findOneAndUpdate(
      {
        _id: challenge._id,
        userId: user._id,
        purpose: "login",
        challengeHash,
        consumedAt: null,
        expiresAt: { $gt: now },
        attempts: { $lt: MAX_ATTEMPTS },
      },
      [
        {
          $set: {
            attempts: { $add: ["$attempts", 1] },
            consumedAt: {
              $cond: [
                { $gte: [{ $add: ["$attempts", 1] }, MAX_ATTEMPTS] },
                now,
                "$consumedAt",
              ],
            },
          },
        },
      ],
      { returnDocument: "after", updatePipeline: true },
    );

    if (!attempted) {
      throw httpError(
        410,
        "OTP_REUSED",
        "The sign-in challenge has expired or been consumed",
      );
    }
    if (attempted.attempts >= MAX_ATTEMPTS) {
      throw httpError(
        429,
        "MAX_ATTEMPTS",
        "Too many incorrect attempts. Sign in again to request a new code",
      );
    }
    throw httpError(
      400,
      "INVALID_OTP",
      `Incorrect sign-in code. ${MAX_ATTEMPTS - attempted.attempts} attempts remaining`,
    );
  }

  const consumed = await EmailVerification.findOneAndUpdate(
    {
      _id: challenge._id,
      userId: user._id,
      purpose: "login",
      challengeHash,
      consumedAt: null,
      expiresAt: { $gt: new Date() },
      attempts: { $lt: MAX_ATTEMPTS },
    },
    { $set: { consumedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!consumed) {
    throw httpError(
      410,
      "OTP_REUSED",
      "The sign-in challenge has expired or already been used",
    );
  }

  issueAuthCookie(res, user);
  return res.status(200).json({ data: toPublicUser(user) });
}

export function logout(req, res) {
  const { maxAge, ...clearOptions } = getCookieOptions();
  res.clearCookie(authCookieName, clearOptions);
  return res.status(200).json({ data: { message: "Logged out" } });
}

export function getCurrentUser(req, res) {
  return res.status(200).json({ data: toPublicUser(req.user) });
}

async function replaceChallenge(userId, pendingEmail) {
  const code = generateOtp();
  await sendVerificationOtp(pendingEmail, code);
  await EmailVerification.deleteMany({
    userId,
    purpose: "email_verification",
  });
  await EmailVerification.create({
    userId,
    codeHash: hashOtp(code),
    purpose: "email_verification",
    pendingEmail,
    expiresAt: getOtpExpiry(),
  });
  return true;
}

export async function requestEmailVerification(req, res) {
  const { email } = req.validatedBody;

  if (req.user.isEmailVerified && req.user.email === email) {
    throw httpError(
      409,
      "ALREADY_VERIFIED",
      "This email address is already verified",
    );
  }

  if (email !== req.user.email) {
    const existing = await User.findOne({ email });
    if (existing && existing.id !== req.user.id) {
      throw httpError(
        409,
        "EMAIL_IN_USE",
        "That email address is already associated with another account",
      );
    }
  }

  try {
    await replaceChallenge(req.user._id, email);
  } catch (error) {
    if (error.code === "SMTP_NOT_CONFIGURED") {
      throw httpError(
        503,
        "SMTP_NOT_CONFIGURED",
        "Email delivery is unavailable because SMTP credentials are not configured",
      );
    }
    throw httpError(
      502,
      "EMAIL_DELIVERY_FAILED",
      "We could not send the verification email",
    );
  }

  return res.status(200).json({
    data: {
      sent: true,
      pendingEmail: email,
      expiresInSeconds: 600,
      resendAvailableInSeconds: 60,
    },
  });
}

export async function resendEmailVerification(req, res) {
  const challenge = await EmailVerification.findOne({
    userId: req.user._id,
    purpose: "email_verification",
    consumedAt: null,
  }).sort({ createdAt: -1 });

  if (!challenge) {
    throw httpError(
      404,
      "CHALLENGE_NOT_FOUND",
      "Request a verification code before resending",
    );
  }
  if (challenge.expiresAt <= new Date()) {
    await challenge.deleteOne();
    throw httpError(410, "OTP_EXPIRED", "The verification code has expired");
  }
  if (!canResend(challenge.createdAt)) {
    throw httpError(
      429,
      "RESEND_COOLDOWN",
      "Please wait before requesting another verification code",
    );
  }

  try {
    await replaceChallenge(req.user._id, challenge.pendingEmail);
  } catch (error) {
    if (error.code === "SMTP_NOT_CONFIGURED") {
      throw httpError(
        503,
        "SMTP_NOT_CONFIGURED",
        "Email delivery is unavailable because SMTP credentials are not configured",
      );
    }
    throw httpError(
      502,
      "EMAIL_DELIVERY_FAILED",
      "We could not resend the verification email",
    );
  }

  return res.status(200).json({
    data: {
      sent: true,
      expiresInSeconds: 600,
      resendAvailableInSeconds: 60,
    },
  });
}

export async function confirmEmailVerification(req, res) {
  const { code } = req.validatedBody;
  const challenge = await EmailVerification.findOne({
    userId: req.user._id,
    purpose: "email_verification",
    consumedAt: null,
  }).sort({ createdAt: -1 });

  if (!challenge) {
    throw httpError(
      410,
      "CHALLENGE_NOT_FOUND",
      "The verification code is invalid or has already been used",
    );
  }
  if (challenge.expiresAt <= new Date()) {
    await challenge.deleteOne();
    throw httpError(410, "OTP_EXPIRED", "The verification code has expired");
  }
  if (!verifyOtpHash(code, challenge.codeHash)) {
    const attempted = await EmailVerification.findOneAndUpdate(
      {
        _id: challenge._id,
        consumedAt: null,
        expiresAt: { $gt: new Date() },
      },
      { $inc: { attempts: 1 } },
      { returnDocument: "after" },
    );
    if (!attempted) {
      throw httpError(
        410,
        "OTP_REUSED",
        "The verification code has already been used or expired",
      );
    }
    if (attempted.attempts >= MAX_ATTEMPTS) {
      attempted.consumedAt = new Date();
      await attempted.save();
      throw httpError(
        429,
        "MAX_ATTEMPTS",
        "Too many incorrect attempts. Request a new verification code",
      );
    }
    throw httpError(
      400,
      "INVALID_OTP",
      `Incorrect verification code. ${MAX_ATTEMPTS - attempted.attempts} attempts remaining`,
    );
  }

  if (challenge.pendingEmail !== req.user.email) {
    const existing = await User.findOne({ email: challenge.pendingEmail });
    if (existing && existing.id !== req.user.id) {
      throw httpError(
        409,
        "EMAIL_IN_USE",
        "That email address is no longer available",
      );
    }
  }

  const consumed = await EmailVerification.findOneAndUpdate(
    {
      _id: challenge._id,
      userId: req.user._id,
      consumedAt: null,
      expiresAt: { $gt: new Date() },
    },
    { $set: { consumedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!consumed) {
    throw httpError(
      410,
      "OTP_REUSED",
      "The verification code has already been used or expired",
    );
  }

  req.user.email = challenge.pendingEmail;
  req.user.isEmailVerified = true;
  await req.user.save();

  return res.status(200).json({ data: toPublicUser(req.user) });
}
