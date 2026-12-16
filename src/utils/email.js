

import nodemailer from "nodemailer";

let transporter;

function getTransporter() {
  if (transporter) return transporter;

  const {
    SMTP_HOST,
    SMTP_PORT,
    SMTP_USER,
    SMTP_PASS
  } = process.env;

  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    throw new Error("Email SMTP configuration is incomplete.");
  }

  const port = Number(SMTP_PORT || 587);

  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS
    }
  });

  return transporter;
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

export async function sendEmail({ to, subject, text, html }) {
  if (!to || !subject) {
    throw new Error("Recipient and subject are required.");
  }

  const mailer = getTransporter();

  return mailer.sendMail({
    from: process.env.SMTP_FROM ||
      `"StudyHub" <${process.env.SMTP_USER}>`,
    to,
    subject,
    text,
    html
  });
}

// Welcome email after student registration
export async function sendWelcomeEmail(email, name) {
  const safeName = escapeHtml(name);

  return sendEmail({
    to: email,
    subject: "Welcome to StudyHub!",
    text: `Hello ${name},

Welcome to StudyHub!

Your student account has been created successfully.

You can now log in and access your Student Dashboard.

Thank you for joining StudyHub!

StudyHub Team`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:25px;color:#222">
        <h2 style="color:#15803d">Welcome to StudyHub!</h2>
        <p>Hello ${safeName},</p>
        <p>Your student account has been created successfully.</p>
        <p>You can now log in and access your Student Dashboard.</p>
        <p>Thank you for joining our learning community!</p>
        <hr/>
        <p style="color:#777">StudyHub Team</p>
      </div>
    `
  });
}

// Optional student email verification
export async function sendVerificationEmail(email, name, link) {
  const safeName = escapeHtml(name);

  return sendEmail({
    to: email,
    subject: "Verify your StudyHub account",
    text: `Hello ${name},

Welcome to StudyHub!

You can optionally verify your email address using this link:

${link}

StudyHub Team`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:25px;color:#222">
        <h2 style="color:#15803d">Verify your StudyHub email</h2>
        <p>Hello ${safeName},</p>
        <p>You can optionally verify your email address using the button below.</p>
        <p style="margin:30px 0">
          <a href="${escapeHtml(link)}"
             style="background:#15803d;color:white;padding:13px 24px;text-decoration:none;border-radius:7px">
            Verify Email Address
          </a>
        </p>
        <p style="color:#777">StudyHub Team</p>
      </div>
    `
  });
}

// Password reset email
export async function sendPasswordResetEmail(email, name, link) {
  const safeName = escapeHtml(name);

  return sendEmail({
    to: email,
    subject: "Reset your StudyHub password",
    text: `Hello ${name},

You requested a password reset.

Use this link to create a new password:

${link}

If you did not request this, ignore this email.

StudyHub Team`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:25px;color:#222">
        <h2 style="color:#15803d">Password Reset</h2>
        <p>Hello ${safeName},</p>
        <p>We received a request to reset your StudyHub password.</p>
        <p style="margin:30px 0">
          <a href="${escapeHtml(link)}"
             style="background:#15803d;color:white;padding:13px 24px;text-decoration:none;border-radius:7px">
            Reset Password
          </a>
        </p>
        <p>If you did not request this reset, you can safely ignore this email.</p>
        <p style="color:#777">StudyHub Team</p>
      </div>
    `
  });
}

// Purchase approval or rejection notification
export async function sendPurchaseStatusEmail({
  email,
  name,
  paperName,
  status,
  downloadLink
}) {
  const approved = status === "approved";
  const safeName = escapeHtml(name);
  const safePaper = escapeHtml(paperName);

  const subject = approved
    ? "Your StudyHub PDF purchase is approved!"
    : "Your StudyHub purchase request update";

  const message = approved
    ? `Your purchase of ${paperName} has been approved. You can now access your PDF.`
    : `Your purchase request for ${paperName} was not approved. Please contact StudyHub support for assistance.`;

  return sendEmail({
    to: email,
    subject,
    text: `Hello ${name},

${message}

${approved && downloadLink ? `Download your PDF: ${downloadLink}` : ""}

StudyHub Team`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:25px;color:#222">
        <h2 style="color:${approved ? "#15803d" : "#dc2626"}">
          ${approved ? "Purchase Approved!" : "Purchase Request Update"}
        </h2>
        <p>Hello ${safeName},</p>
        <p>${escapeHtml(message)}</p>
        <p><strong>PDF:</strong> ${safePaper}</p>
        ${
          approved && downloadLink
            ? `<p style="margin:30px 0">
                <a href="${escapeHtml(downloadLink)}"
                   style="background:#15803d;color:white;padding:13px 24px;text-decoration:none;border-radius:7px">
                  Download PDF
                </a>
              </p>`
            : ""
        }
        <p style="color:#777">StudyHub Team</p>
      </div>
    `
  });
}
