import { z } from "zod";

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .refine((password) => Buffer.byteLength(password, "utf8") <= 72, {
    message: "Password must be no more than 72 bytes",
  });

export const registerSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    email: z.string().trim().toLowerCase().email().max(254),
    password: passwordSchema,
  })
  .strict();

export const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    password: z.string().min(1),
  })
  .strict();

export const verificationEmailSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
  })
  .strict();

export const passwordResetRequestSchema = verificationEmailSchema;

export const passwordResetSchema = z
  .object({
    token: z.string().regex(/^[\da-f]{64}$/i),
    password: passwordSchema,
  })
  .strict();

export const magicLinkRequestSchema = verificationEmailSchema;

export const magicLinkConsumeSchema = z
  .object({
    token: z.string().regex(/^[\da-f]{64}$/i),
  })
  .strict();

export const verificationCodeSchema = z
  .object({
    code: z.string().regex(/^\d{6}$/),
  })
  .strict();

const challengeReferenceSchema = z.string().regex(/^[\da-f]{64}$/i);

export const resendLoginOtpSchema = z
  .object({
    challengeId: challengeReferenceSchema,
  })
  .strict();

export const verifyLoginOtpSchema = z
  .object({
    challengeId: challengeReferenceSchema,
    otp: z.string().regex(/^\d{6}$/),
  })
  .strict();
