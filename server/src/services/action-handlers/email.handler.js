import transporter from "../../config/mail.config.js";
import { resolveDynamicValue } from "../execution-context.service.js";
import { httpError } from "../../utils/http-error.js";

const MAX_EMAIL_BODY_BYTES = 256 * 1024;
const MAX_EMAIL_SUBJECT_BYTES = 998;

function invalidEmailConfiguration() {
  return httpError(
    400,
    "INVALID_EMAIL_CONFIGURATION",
    "Email configuration is invalid",
  );
}

function resolveText(value, context) {
  let resolved;
  try {
    resolved = resolveDynamicValue(value, context);
  } catch {
    throw invalidEmailConfiguration();
  }

  if (typeof resolved === "string") {
    return resolved;
  }
  if (resolved === null || typeof resolved !== "object") {
    return String(resolved);
  }
  return JSON.stringify(resolved);
}

export async function emailActionHandler({ node, context, signal }) {
  const config = node.data?.config;
  if (
    typeof config?.recipient !== "string" ||
    typeof config?.subject !== "string" ||
    typeof config?.body !== "string"
  ) {
    throw invalidEmailConfiguration();
  }

  const recipient = resolveText(config.recipient, context).trim();
  const subject = resolveText(config.subject, context);
  const body = resolveText(config.body, context);
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient) ||
    /[\r\n]/.test(recipient) ||
    /[\r\n]/.test(subject) ||
    !subject.trim() ||
    Buffer.byteLength(subject, "utf8") > MAX_EMAIL_SUBJECT_BYTES ||
    Buffer.byteLength(body, "utf8") > MAX_EMAIL_BODY_BYTES
  ) {
    throw invalidEmailConfiguration();
  }

  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    throw httpError(
      503,
      "EMAIL_SMTP_NOT_CONFIGURED",
      "Email delivery is not configured",
    );
  }

  if (signal?.aborted) {
    throw httpError(
      504,
      "EXECUTION_TIMEOUT",
      "Workflow execution exceeded the maximum duration",
    );
  }

  try {
    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: recipient,
      subject,
      text: body,
    });
  } catch {
    throw httpError(502, "EMAIL_SEND_FAILED", "Email could not be sent");
  }

  return { sent: true };
}
