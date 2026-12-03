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
  const escapeHtml = (value) =>
    String(value).replace(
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

  const safeCode = escapeHtml(code);
  const safeAction = escapeHtml(action);

  const mailOptions = {
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: email,
    subject,
    text: `Your Workflow Builder ${action} code is ${code}. It expires in 10 minutes.`,
    html: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>Verify your email | Workflow Builder</title>
</head>

<body style="
  margin: 0;
  padding: 0;
  background-color: #f7f8fa;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI',
    Roboto, Helvetica, Arial, sans-serif;
  color: #171717;
">

  <table role="presentation"
    width="100%"
    cellpadding="0"
    cellspacing="0"
    border="0"
    style="background-color: #f7f8fa; padding: 40px 16px;">

    <tr>
      <td align="center">

        <table role="presentation"
          width="100%"
          cellpadding="0"
          cellspacing="0"
          border="0"
          style="max-width: 480px;">

          <!-- Logo -->
          <tr>
            <td align="center" style="padding-bottom: 28px;">

              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="
                    width: 36px;
                    height: 36px;
                    background-color: #2563eb;
                    border-radius: 9px;
                    text-align: center;
                    vertical-align: middle;
                    color: #ffffff;
                    font-size: 19px;
                    font-weight: 700;
                  ">
                    W
                  </td>

                  <td style="
                    padding-left: 10px;
                    font-size: 17px;
                    font-weight: 650;
                    color: #171717;
                    letter-spacing: -0.4px;
                  ">
                    Workflow Builder
                  </td>
                </tr>
              </table>

            </td>
          </tr>

          <!-- Main Card -->
          <tr>
            <td style="
              background-color: #ffffff;
              border: 1px solid #e5e7eb;
              border-radius: 14px;
              padding: 36px 32px;
            ">

              <!-- Icon -->
              <table role="presentation"
                align="center"
                cellpadding="0"
                cellspacing="0">
                <tr>
                  <td style="
                    width: 54px;
                    height: 54px;
                    background-color: #eff6ff;
                    border-radius: 50%;
                    text-align: center;
                    vertical-align: middle;
                    font-size: 25px;
                    color: #2563eb;
                  ">
                    &#10003;
                  </td>
                </tr>
              </table>

              <!-- Heading -->
              <h1 style="
                margin: 24px 0 10px;
                font-size: 25px;
                line-height: 1.3;
                font-weight: 700;
                letter-spacing: -0.8px;
                text-align: center;
                color: #171717;
              ">
                Verify your email
              </h1>

              <p style="
                margin: 0 0 28px;
                font-size: 14px;
                line-height: 1.7;
                color: #64748b;
                text-align: center;
              ">
                One quick step to get you back to building
                amazing workflows.
              </p>

              <!-- Divider -->
              <div style="
                height: 1px;
                background-color: #e5e7eb;
                margin-bottom: 26px;
              "></div>

              <!-- Message -->
              <p style="
                margin: 0 0 10px;
                font-size: 14px;
                line-height: 1.6;
                color: #374151;
              ">
                Hello,
              </p>

              <p style="
                margin: 0 0 24px;
                font-size: 14px;
                line-height: 1.7;
                color: #64748b;
              ">
                Use the verification code below to complete
                your ${safeAction} request.
              </p>

              <!-- OTP Box -->
              <table role="presentation"
                width="100%"
                cellpadding="0"
                cellspacing="0"
                style="
                  background-color: #eff6ff;
                  border: 1px solid #dbeafe;
                  border-radius: 10px;
                  margin-bottom: 22px;
                ">
                <tr>
                  <td align="center" style="padding: 24px 16px;">

                    <p style="
                      margin: 0 0 12px;
                      font-size: 11px;
                      line-height: 1.4;
                      font-weight: 700;
                      letter-spacing: 1.5px;
                      color: #64748b;
                    ">
                      YOUR VERIFICATION CODE
                    </p>

                    <p style="
                      margin: 0;
                      font-size: 34px;
                      line-height: 1.3;
                      font-weight: 750;
                      letter-spacing: 8px;
                      color: #2563eb;
                      font-family: 'Courier New', monospace;
                    ">
                      ${safeCode}
                    </p>

                    <p style="
                      margin: 12px 0 0;
                      font-size: 12px;
                      color: #64748b;
                    ">
                      Enter this code in Workflow Builder
                    </p>

                  </td>
                </tr>
              </table>

              <!-- Expiration -->
              <table role="presentation"
                cellpadding="0"
                cellspacing="0"
                style="margin-bottom: 24px;">
                <tr>
                  <td style="
                    padding-right: 8px;
                    vertical-align: middle;
                    font-size: 15px;
                  ">
                    &#9201;
                  </td>
                  <td style="
                    font-size: 12px;
                    color: #64748b;
                    vertical-align: middle;
                  ">
                    This code expires in
                    <strong style="color: #374151;">
                      10 minutes.
                    </strong>
                  </td>
                </tr>
              </table>

              <!-- Security Notice -->
              <div style="
                border-top: 1px solid #e5e7eb;
                padding-top: 20px;
              ">
                <p style="
                  margin: 0;
                  font-size: 12px;
                  line-height: 1.8;
                  color: #94a3b8;
                ">
                  If you didn't request this code, you can
                  safely ignore this email. For your security,
                  never share your verification code with anyone.
                </p>
              </div>

            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td align="center" style="padding: 26px 12px;">

              <p style="
                margin: 0 0 6px;
                font-size: 11px;
                color: #94a3b8;
              ">
                &copy; ${new Date().getFullYear()}
                Workflow Builder. All rights reserved.
              </p>

              <p style="
                margin: 0;
                font-size: 11px;
                color: #c0c6d0;
              ">
                Built for better workflows.
              </p>

            </td>
          </tr>

        </table>

      </td>
    </tr>
  </table>

</body>
</html>`,
  };

  return transporter.sendMail(mailOptions);
}

export function sendVerificationOtp(email, code) {
  return sendOtp(email, code, "email_verification");
}

export function sendLoginOtp(email, code) {
  return sendOtp(email, code, "login");
}
