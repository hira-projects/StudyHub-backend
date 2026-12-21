

import nodemailer from "nodemailer";

let transporter;

// ========================================
// SMTP TRANSPORTER
// ========================================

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
    },

    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000
  });

  return transporter;
}

// ========================================
// HTML ESCAPING
// ========================================

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

// ========================================
// EMAIL TEMPLATE
// ========================================

function emailTemplate(content) {
  return `
    <div style="font-family:Arial,sans-serif;background:#f4f6f8;padding:25px">
      <div style="max-width:600px;margin:auto;background:#ffffff;border-radius:12px;overflow:hidden">

        <div style="background:#15803d;padding:25px;text-align:center;color:white">
          <h2 style="margin:0">SH | StudyHub</h2>
          <p style="margin:8px 0 0;font-size:12px;letter-spacing:1px">
            YOUR DIGITAL STUDY SPACE
          </p>
        </div>

        <div style="padding:30px;color:#222;line-height:1.7">
          ${content}
        </div>

        <div style="background:#f8fafc;padding:20px;text-align:center;border-top:1px solid #eee">
          <strong style="color:#15803d">STUDYHUB | HOOR</strong>
          <p style="margin:6px 0;color:#777;font-size:12px">
            Quality exam resources for focused learners.
          </p>
        </div>

      </div>
    </div>
  `;
}

// ========================================
// COMMON SEND EMAIL FUNCTION
// ========================================

export async function sendEmail({ to, subject, text, html }) {
  if (!to || !subject) {
    throw new Error("Recipient and subject are required.");
  }

  const mailer = getTransporter();
  const startedAt = Date.now();

  try {
    const info = await mailer.sendMail({
      from: process.env.SMTP_FROM ||
        `"StudyHub" <${process.env.SMTP_USER}>`,
      to,
      subject,
      text,
      html
    });

    console.log(
      `[EMAIL] SMTP accepted email in ${Date.now() - startedAt}ms`,
      {
        to,
        subject,
        messageId: info.messageId
      }
    );

    return info;

  } catch (error) {
    console.error(
      `[EMAIL] Sending failed after ${Date.now() - startedAt}ms:`,
      error.message
    );

    throw error;
  }
}

// ========================================
// 6-DIGIT EMAIL VERIFICATION CODE
// ========================================

export async function sendVerificationCodeEmail(email, name, code) {
  const safeName = escapeHtml(name);
  const safeCode = escapeHtml(code);

  return sendEmail({
    to: email,
    subject: "Your StudyHub verification code",

    text: `Hello ${name},

Welcome to StudyHub!

Your email verification code is: ${code}

This code expires in 10 minutes.

If you did not create a StudyHub account, you can ignore this email.

StudyHub | Hoor`,

    html: emailTemplate(`
      <h2 style="color:#15803d">Verify your email address</h2>

      <p>Hello ${safeName},</p>

      <p>Welcome to StudyHub! Enter the following code on the website to verify your email address.</p>

      <div style="margin:25px 0;padding:18px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;text-align:center">
        <div style="font-size:32px;font-weight:bold;letter-spacing:9px;color:#15803d">
          ${safeCode}
        </div>
      </div>

      <p>This code expires in <strong>10 minutes</strong>.</p>

      <p>If you did not create a StudyHub account, you can ignore this email.</p>
    `)
  });
}

// ========================================
// WELCOME EMAIL AFTER EMAIL VERIFICATION
// ========================================

export async function sendWelcomeEmail(email, name) {
  const safeName = escapeHtml(name);

  return sendEmail({
    to: email,
    subject: "Welcome to StudyHub!",

    text: `Hello ${name},

Welcome to StudyHub!

Your email has been successfully verified and your student account is ready.

Your learning journey starts here.

Explore notes, past papers, university resources and more.

StudyHub | Hoor
Quality exam resources for focused learners.`,

    html: emailTemplate(`
      <h2 style="color:#15803d">Welcome to StudyHub!</h2>

      <p>Hello ${safeName},</p>

      <p>Your email has been successfully verified and your student account is ready.</p>

      <p><strong>Your learning journey starts here.</strong></p>

      <p>Explore notes, past papers, university resources and more.</p>

      <p>Thank you for joining our learning community!</p>
    `)
  });
}

// ========================================
// SUCCESSFUL STUDENT LOGIN NOTIFICATION
// ========================================

export async function sendLoginNotificationEmail(email, name) {
  const safeName = escapeHtml(name);

  const loginTime = new Date().toLocaleString("en-PK", {
    timeZone: "Asia/Karachi",
    dateStyle: "medium",
    timeStyle: "short"
  });

  return sendEmail({
    to: email,
    subject: "New login to your StudyHub account",

    text: `Hello ${name},

Your StudyHub student account was successfully accessed.

Login date and time: ${loginTime} (Pakistan Standard Time)

If this was you, no action is needed.

If you do not recognize this login, please reset your password and contact StudyHub support.

StudyHub | Hoor`,

    html: emailTemplate(`
      <h2 style="color:#15803d">New account login</h2>

      <p>Hello ${safeName},</p>

      <p>Your StudyHub student account was successfully accessed.</p>

      <div style="padding:15px;background:#f0fdf4;border-radius:8px">
        <strong>Login date and time:</strong><br/>
        ${escapeHtml(loginTime)} (Pakistan Standard Time)
      </div>

      <p>If this was you, no action is needed.</p>

      <p>If you do not recognize this login, please reset your password and contact StudyHub support.</p>
    `)
  });
}

// ========================================
// LEGACY VERIFICATION LINK EMAIL
// ========================================

export async function sendVerificationEmail(email, name, link) {
  const safeName = escapeHtml(name);
  const safeLink = escapeHtml(link);

  return sendEmail({
    to: email,
    subject: "Verify your StudyHub account",

    text: `Hello ${name},

Verify your email using this link:

${link}

StudyHub | Hoor`,

    html: emailTemplate(`
      <h2 style="color:#15803d">Verify your StudyHub email</h2>

      <p>Hello ${safeName},</p>

      <p>Click below to verify your email address.</p>

      <p style="margin:25px 0">
        <a href="${safeLink}" style="background:#15803d;color:white;padding:13px 24px;text-decoration:none;border-radius:7px">
          Verify Email Address
        </a>
      </p>
    `)
  });
}

// ========================================
// PASSWORD RESET EMAIL
// ========================================

export async function sendPasswordResetEmail(email, name, link) {
  const safeName = escapeHtml(name);
  const safeLink = escapeHtml(link);

  return sendEmail({
    to: email,
    subject: "Reset your StudyHub password",

    text: `Hello ${name},

You requested a password reset.

Use this link to create a new password:

${link}

If you did not request this, ignore this email.

StudyHub | Hoor`,

    html: emailTemplate(`
      <h2 style="color:#15803d">Password Reset</h2>

      <p>Hello ${safeName},</p>

      <p>We received a request to reset your StudyHub password.</p>

      <p style="margin:25px 0">
        <a href="${safeLink}" style="background:#15803d;color:white;padding:13px 24px;text-decoration:none;border-radius:7px">
          Reset Password
        </a>
      </p>

      <p>If you did not request this reset, you can safely ignore this email.</p>
    `)
  });
}

// ========================================
// PURCHASE APPROVAL / REJECTION EMAIL
// ========================================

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
    ? `Your purchase of ${paperName} has been approved. You can now access your purchased PDF.`
    : `Your purchase request for ${paperName} was not approved. Please contact StudyHub support for assistance.`;

  const safeMessage = escapeHtml(message);
  const safeLink = downloadLink ? escapeHtml(downloadLink) : "";

  return sendEmail({
    to: email,
    subject,

    text: `Hello ${name},

${message}

${approved && downloadLink ? `Download your PDF: ${downloadLink}` : ""}

You can also visit My Purchases in your StudyHub account.

StudyHub | Hoor`,

    html: emailTemplate(`
      <h2 style="color:${approved ? "#15803d" : "#dc2626"}">
        ${approved ? "Purchase Approved!" : "Purchase Request Update"}
      </h2>

      <p>Hello ${safeName},</p>

      <p>${safeMessage}</p>

      <p><strong>PDF:</strong> ${safePaper}</p>

      ${
        approved && downloadLink
          ? `<p style="margin:25px 0">
              <a href="${safeLink}" style="background:#15803d;color:white;padding:13px 24px;text-decoration:none;border-radius:7px">
                Download PDF
              </a>
            </p>`
          : ""
      }

      <p>You can also visit <strong>My Purchases</strong> in your StudyHub account.</p>
    `)
  });
}
