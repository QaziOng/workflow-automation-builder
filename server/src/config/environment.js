export function getClientOrigin() {
  return process.env.CLIENT_ORIGIN || "http://localhost:5173";
}

export function validateEnvironment() {
  if (
    !process.env.JWT_SECRET ||
    Buffer.byteLength(process.env.JWT_SECRET) < 32
  ) {
    throw new Error("JWT_SECRET must be set to a secret of at least 32 bytes");
  }
}
