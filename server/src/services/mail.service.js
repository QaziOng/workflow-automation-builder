import { readFile } from "node:fs/promises";

import transporter from "../config/mail.config.js";

const workflowLogo = await readFile(
  new URL("../assets/workflow-builder-mark.png", import.meta.url),
);

function escapeHtml(value) {
  return String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[char],
  );
}

function renderAuthEmail({ title, description, content, notice }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${escapeHtml(title)} | Workflow Builder</title>
</head>
<body style="margin:0;padding:0;background-color:#f7f9fc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#17283f;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background-color:#f7f9fc;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" align="center" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;margin:0 auto;">
          <tr>
            <td style="padding:0 0 24px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td width="36" height="36" align="center" valign="middle" style="width:36px;height:36px;background-color:#285dc4;border-radius:9px;">
                    <img src="cid:workflow-builder-mark" alt="" width="36" height="36" style="display:block;width:36px;height:36px;border:0;border-radius:9px;">
                  </td>
                  <td style="padding-left:12px;font-size:17px;font-weight:600;color:#17283f;">
                    Workflow Builder
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background-color:#ffffff;border:1px solid #e5ebf2;border-radius:12px;padding:32px;">
              <h1 style="margin:0 0 12px;font-size:24px;line-height:1.35;font-weight:600;color:#17283f;">
                ${escapeHtml(title)}
              </h1>
              <p style="margin:0 0 24px;font-size:14px;line-height:1.7;color:#68788d;">
                ${escapeHtml(description)}
              </p>
              ${content}
              <div style="border-top:1px solid #e5ebf2;margin-top:24px;padding-top:16px;">
                <p style="margin:0;font-size:12px;line-height:1.7;color:#68788d;">
                  ${escapeHtml(notice)}
                </p>
              </div>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:24px 12px 0;">
              <p style="margin:0;font-size:11px;line-height:1.6;color:#8795a7;">
                &copy; ${new Date().getFullYear()} Workflow Builder. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendOtp(email, code, purpose) {
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    const error = new Error(
      "Email delivery is unavailable because SMTP credentials are not configured",
    );
    error.code = "SMTP_NOT_CONFIGURED";
    throw error;
  }

  const isLogin = purpose === "login";
  const action = isLogin ? "sign-in" : "email verification";
  const title = isLogin ? "Your sign-in code" : "Verify your email";
  const safeCode = escapeHtml(code);
  const mailOptions = {
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: email,
    subject: isLogin
      ? "Your sign-in verification code"
      : "Your email verification code",
    text: `Your Workflow Builder ${action} code is ${code}. It expires in 10 minutes.`,
    attachments: [
      {
        filename: "workflow-builder-mark.png",
        content: workflowLogo,
        contentType: "image/png",
        contentDisposition: "inline",
        cid: "workflow-builder-mark",
      },
    ],
    html: renderAuthEmail({
      title,
      description: `Enter this code to complete your ${action} request.`,
      content: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f7fb;border:1px solid #e5ebf2;border-radius:8px;">
  <tr>
    <td align="center" style="padding:24px 16px;">
      <p style="margin:0 0 8px;font-size:13px;line-height:1.5;font-weight:500;color:#68788d;">Verification code</p>
      <p style="margin:0;font-family:'Courier New',monospace;font-size:32px;line-height:1.4;font-weight:600;letter-spacing:6px;color:#285dc4;">${safeCode}</p>
      <p style="margin:8px 0 0;font-size:12px;line-height:1.5;color:#68788d;">Expires in 10 minutes</p>
    </td>
  </tr>
</table>`,
      notice:
        "If you did not request this code, you can safely ignore this email. Never share your verification code.",
    }),
  };

  return transporter.sendMail(mailOptions);
}

export function sendVerificationOtp(email, code) {
  return sendOtp(email, code, "email_verification");
}

export function sendLoginOtp(email, code) {
  return sendOtp(email, code, "login");
}

export async function sendPasswordResetEmail(email, resetUrl) {
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    const error = new Error(
      "Email delivery is unavailable because SMTP credentials are not configured",
    );
    error.code = "SMTP_NOT_CONFIGURED";
    throw error;
  }

  const safeResetUrl = escapeHtml(resetUrl);
  return transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: email,
    subject: "Reset your Workflow Builder password",
    text: `Use this link to reset your Workflow Builder password. It expires in one hour:\n\n${resetUrl}\n\nIf you did not request a reset, you can ignore this email.`,
    attachments: [
      {
        filename: "workflow-builder-mark.png",
        content: workflowLogo,
        contentType: "image/png",
        contentDisposition: "inline",
        cid: "workflow-builder-mark",
      },
    ],
    html: renderAuthEmail({
      title: "Reset your password",
      description:
        "Use the button below to choose a new password. The link expires in one hour.",
      content: `<p style="margin:0 0 16px;">
  <a href="${safeResetUrl}" style="display:inline-block;background-color:#285dc4;border-radius:8px;padding:12px 20px;color:#ffffff;font-size:14px;line-height:1.4;font-weight:600;text-decoration:none;">Reset password</a>
</p>
<p style="margin:0;font-size:12px;line-height:1.7;color:#68788d;">
  If the button does not work, copy this link into your browser:<br>
  <a href="${safeResetUrl}" style="color:#285dc4;word-break:break-all;">${safeResetUrl}</a>
</p>`,
      notice:
        "If you did not request a password reset, you can safely ignore this email.",
    }),
  });
}

export async function sendMagicLoginEmail(email, loginUrl) {
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    const error = new Error(
      "Email delivery is unavailable because SMTP credentials are not configured",
    );
    error.code = "SMTP_NOT_CONFIGURED";
    throw error;
  }

  const safeLoginUrl = escapeHtml(loginUrl);
  return transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: email,
    subject: "Your Workflow Builder sign-in link",
    text: `Use this link to sign in to Workflow Builder. It expires in 15 minutes:\n\n${loginUrl}\n\nIf you did not request this link, you can ignore this email.`,
    attachments: [
      {
        filename: "workflow-builder-mark.png",
        content: workflowLogo,
        contentType: "image/png",
        contentDisposition: "inline",
        cid: "workflow-builder-mark",
      },
    ],
    html: renderAuthEmail({
      title: "Your sign-in link",
      description:
        "Use this link to securely sign in to your Workflow Builder account.",
      content: `<p style="margin:0 0 16px;">
  <a href="${safeLoginUrl}" style="display:inline-block;background-color:#285dc4;border-radius:8px;padding:12px 20px;color:#ffffff;font-size:14px;line-height:1.4;font-weight:600;text-decoration:none;">Sign in to Workflow Builder</a>
</p>
<p style="margin:0;font-size:12px;line-height:1.7;color:#68788d;">
  If the button does not work, copy this link into your browser:<br>
  <a href="${safeLoginUrl}" style="color:#285dc4;word-break:break-all;">${safeLoginUrl}</a>
</p>`,
      notice:
        "This sign-in link expires in 15 minutes and can only be used once. If you did not request it, you can safely ignore this email.",
    }),
  });
}

export async function sendCompanyInvitationEmail(email, invitationUrl) {
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    const error = new Error(
      "Email delivery is unavailable because SMTP credentials are not configured",
    );
    error.code = "SMTP_NOT_CONFIGURED";
    throw error;
  }

  const safeInvitationUrl = escapeHtml(invitationUrl);
  return transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: email,
    subject: "Your company registration is approved",
    text: `Your company registration request has been approved. Complete company setup using this one-time link, which expires in 7 days:\n\n${invitationUrl}\n\nIf you did not submit this request, you can ignore this email.`,
    attachments: [
      {
        filename: "workflow-builder-mark.png",
        content: workflowLogo,
        contentType: "image/png",
        contentDisposition: "inline",
        cid: "workflow-builder-mark",
      },
    ],
    html: renderAuthEmail({
      title: "Company registration approved",
      description:
        "Your company registration request has been approved. Use the link below to complete setup.",
      content: `<p style="margin:0 0 16px;">
  <a href="${safeInvitationUrl}" style="display:inline-block;background-color:#285dc4;border-radius:8px;padding:12px 20px;color:#ffffff;font-size:14px;line-height:1.4;font-weight:600;text-decoration:none;">Complete company setup</a>
</p>
<p style="margin:0;font-size:12px;line-height:1.7;color:#68788d;">
  This one-time link expires in 7 days. If it does not work, contact the administrator.
</p>`,
      notice:
        "If you did not submit this company registration request, you can safely ignore this email.",
    }),
  });
}

export async function sendCompanyMemberInvitationEmail(
  email,
  invitationUrl,
  { companyName, role, teamName },
) {
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    const error = new Error(
      "Email delivery is unavailable because SMTP credentials are not configured",
    );
    error.code = "SMTP_NOT_CONFIGURED";
    throw error;
  }

  const safeInvitationUrl = escapeHtml(invitationUrl);
  const roleLabel = role.replaceAll("_", " ");
  const assignment = teamName ? ` as a ${roleLabel} on ${teamName}` : ` as a ${roleLabel}`;
  const description = `You have been invited to join ${companyName}${assignment}.`;
  return transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: email,
    subject: `Invitation to join ${companyName}`,
    text: `${description} Accept this one-time invitation within 7 days:\n\n${invitationUrl}\n\nIf you did not expect this invitation, you can ignore this email.`,
    attachments: [
      {
        filename: "workflow-builder-mark.png",
        content: workflowLogo,
        contentType: "image/png",
        contentDisposition: "inline",
        cid: "workflow-builder-mark",
      },
    ],
    html: renderAuthEmail({
      title: "Company invitation",
      description,
      content: `<p style="margin:0 0 16px;">
  <a href="${safeInvitationUrl}" style="display:inline-block;background-color:#285dc4;border-radius:8px;padding:12px 20px;color:#ffffff;font-size:14px;line-height:1.4;font-weight:600;text-decoration:none;">Accept invitation</a>
</p>
<p style="margin:0;font-size:12px;line-height:1.7;color:#68788d;">
  This one-time link expires in 7 days.
</p>`,
      notice:
        "If you did not expect this invitation, you can safely ignore this email.",
    }),
  });
}

export async function sendCompanyApplicationDeniedEmail(email) {
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    const error = new Error(
      "Email delivery is unavailable because SMTP credentials are not configured",
    );
    error.code = "SMTP_NOT_CONFIGURED";
    throw error;
  }

  return transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: email,
    subject: "Update on your company registration request",
    text: "Your Workflow Builder company registration request was not approved. You may contact the administrator if you believe this was a mistake.",
    attachments: [
      {
        filename: "workflow-builder-mark.png",
        content: workflowLogo,
        contentType: "image/png",
        contentDisposition: "inline",
        cid: "workflow-builder-mark",
      },
    ],
    html: renderAuthEmail({
      title: "Company registration update",
      description:
        "Your Workflow Builder company registration request was not approved.",
      content: "",
      notice:
        "You may contact the administrator if you believe this decision was made in error.",
    }),
  });
}
