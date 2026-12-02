import transporter from "../config/mail.config.js";

async function sendOtp(email, code, purpose) {
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    const error = new Error(
      "Email delivery is unavailable because SMTP credentials are not configured",
    );
    error.code = "SMTP_NOT_CONFIGURED";
    throw error;
  }

  const isLogin = purpose === "login";
  const subject = isLogin
    ? "Your sign-in verification code"
    : "Your email verification code";
  const action = isLogin ? "sign-in" : "email verification";
  const mailOptions = {
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: email,
    subject,
    text: `Your Workflow Builder ${action} code is ${code}. It expires in 10 minutes.`,
    html: `<p>Your Workflow Builder ${action} code is <strong>${code}</strong>.</p><p>This code expires in 10 minutes.</p>`,
  };

  return transporter.sendMail(mailOptions);
}

export function sendVerificationOtp(email, code) {
  return sendOtp(email, code, "email_verification");
}

export function sendLoginOtp(email, code) {
  return sendOtp(email, code, "login");
}
