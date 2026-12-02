import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";

const OTP_EXPIRY_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;

function getOtpSecret() {
  return process.env.OTP_SECRET || process.env.JWT_SECRET;
}

export function generateOtp() {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function generateChallengeReference() {
  return randomBytes(32).toString("hex");
}

export function hashChallengeReference(reference) {
  return createHash("sha256").update(reference).digest("hex");
}

export function hashOtp(code, context = "") {
  const value = context ? `${context}:${code}` : String(code);
  return createHmac("sha256", getOtpSecret()).update(value).digest("hex");
}

export function verifyOtpHash(code, codeHash, context = "") {
  if (!/^[\da-f]{64}$/i.test(codeHash)) {
    return false;
  }
  return timingSafeEqual(
    Buffer.from(hashOtp(code, context), "hex"),
    Buffer.from(codeHash, "hex"),
  );
}

export function getOtpExpiry() {
  return new Date(Date.now() + OTP_EXPIRY_MS);
}

export function canResend(createdAt) {
  return Date.now() - new Date(createdAt).getTime() >= OTP_RESEND_COOLDOWN_MS;
}

export { MAX_ATTEMPTS, OTP_EXPIRY_MS, OTP_RESEND_COOLDOWN_MS };
