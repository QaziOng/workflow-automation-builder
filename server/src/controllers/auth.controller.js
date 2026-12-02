import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

import User from "../models/user.model.js";
import { httpError } from "../utils/http-error.js";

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
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: tokenLifetimeSeconds * 1000,
  };
}

function toPublicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function issueAuthCookie(res, user) {
  const token = jwt.sign({ sub: user.id }, getJwtSecret(), {
    expiresIn: tokenLifetimeSeconds,
  });
  res.cookie(authCookieName, token, getCookieOptions());
}

export async function register(req, res) {
  const { name, email, password } = req.validatedBody;
  const passwordHash = await bcrypt.hash(password, 12);

  const user = await User.create({ name, email, passwordHash });

  return res.status(201).json({ data: toPublicUser(user) });
}

export async function login(req, res) {
  const { email, password } = req.validatedBody;
  const user = await User.findOne({ email }).select("+passwordHash");

  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw httpError(401, "INVALID_CREDENTIALS", "Invalid email or password");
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
