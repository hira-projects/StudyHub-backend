
import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";

import User from "../models/User.js";
import { makeToken } from "../utils/token.js";

import {
  sendWelcomeEmail,
  sendVerificationCodeEmail,
  sendLoginNotificationEmail,
  sendPasswordResetEmail
} from "../utils/email.js";

const router = Router();

const CODE_EXPIRY_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_VERIFICATION_ATTEMPTS = 5;

const safe = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  role: user.role
});

const hashToken = (token) =>
  crypto.createHash("sha256").update(token).digest("hex");

const createVerificationCode = () =>
  crypto.randomInt(100000, 1000000).toString();

const sendCode = async (user) => {
  const code = createVerificationCode();

  user.emailVerificationCodeHash = hashToken(code);
  user.emailVerificationExpires = new Date(
    Date.now() + CODE_EXPIRY_MS
  );
  user.emailVerificationAttempts = 0;
  user.emailVerificationLastSentAt = new Date();

  await user.save();

  try {
    await sendVerificationCodeEmail(
      user.email,
      user.name,
      code
    );
  } catch (error) {
    // Allow an immediate retry if email delivery fails.
    user.emailVerificationCodeHash = null;
    user.emailVerificationExpires = null;
    user.emailVerificationLastSentAt = null;
    user.emailVerificationAttempts = 0;

    await user.save();
    throw error;
  }
};


// ========================================
// STUDENT REGISTRATION
// POST /api/auth/register
// ========================================
router.post("/register", async (req, res, next) => {
  try {
    const { name, email, password, phone } = req.body || {};

    if (
      typeof name !== "string" ||
      !name.trim() ||
      typeof email !== "string" ||
      typeof password !== "string" ||
      typeof phone !== "string" ||
      !phone.trim() ||
      !/^\S+@\S+\.\S+$/.test(email.trim()) ||
      password.length < 8 ||
      phone.trim().length > 20
    ) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid name, email, mobile number and password of at least 8 characters."
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedPhone = phone.trim();

    const existingUser = await User.findOne({
      $or: [
        { email: normalizedEmail },
        { phone: normalizedPhone }
      ]
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "Email or mobile number is already registered. If your account is unverified, use Resend Verification Code."
      });
    }

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      phone: normalizedPhone,
      passwordHash: await bcrypt.hash(password, 12),
      role: "student",
      isEmailVerified: false
    });

    try {
      await sendCode(user);
    } catch (emailError) {
      console.error("Verification email could not be sent:", emailError.message);

      return res.status(503).json({
        success: false,
        verificationRequired: true,
        message: "Your account has been created, but the verification email could not be sent. Please try Resend Verification Code."
      });
    }

    return res.status(201).json({
      success: true,
      verificationRequired: true,
      email: user.email,
      message: "A 6-digit verification code has been sent to your email. Please check your inbox."
    });

  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Email or mobile number is already registered."
      });
    }

    next(error);
  }
});

// ========================================
// VERIFY 6-DIGIT EMAIL CODE
// POST /api/auth/verify-code
// ========================================
router.post("/verify-code", async (req, res, next) => {
  try {
    const { email, code } = req.body || {};

    if (
      typeof email !== "string" ||
      typeof code !== "string" ||
      !/^\d{6}$/.test(code) ||
      !email.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Enter your email address and a valid 6-digit verification code."
      });
    }

    const user = await User.findOne({
      email: email.trim().toLowerCase(),
      role: "student"
    }).select(
      "+emailVerificationCodeHash " +
      "+emailVerificationExpires " +
      "+emailVerificationAttempts"
    );

    if (!user || user.isEmailVerified) {
      return res.status(400).json({
        success: false,
        message: "Verification code is invalid or expired. Please request a new code."
      });
    }

    if (
      !user.emailVerificationCodeHash ||
      !user.emailVerificationExpires ||
      user.emailVerificationExpires <= new Date()
    ) {
      return res.status(400).json({
        success: false,
        message: "Verification code has expired. Please request a new code."
      });
    }

    if (
      user.emailVerificationAttempts >= MAX_VERIFICATION_ATTEMPTS
    ) {
      return res.status(429).json({
        success: false,
        message: "Too many incorrect attempts. Please request a new verification code."
      });
    }

    const submittedHash = hashToken(code);

    if (
      submittedHash !== user.emailVerificationCodeHash
    ) {
      user.emailVerificationAttempts += 1;

      if (
        user.emailVerificationAttempts >= MAX_VERIFICATION_ATTEMPTS
      ) {
        user.emailVerificationCodeHash = null;
        user.emailVerificationExpires = null;
      }

      await user.save();

      return res.status(400).json({
        success: false,
        message: user.emailVerificationAttempts >= MAX_VERIFICATION_ATTEMPTS
          ? "Too many incorrect attempts. Please request a new verification code."
          : `Incorrect verification code. ${MAX_VERIFICATION_ATTEMPTS - user.emailVerificationAttempts} attempts remaining.`
      });
    }

    user.isEmailVerified = true;

    user.emailVerificationCodeHash = null;
    user.emailVerificationExpires = null;
    user.emailVerificationAttempts = 0;
    user.emailVerificationLastSentAt = null;

    await user.save();

    // Send welcome email after successful verification.
    // Email failure must not prevent account access.
    try {
      await sendWelcomeEmail(user.email, user.name);
    } catch (emailError) {
      console.error("Welcome email could not be sent:", emailError.message);
    }

    return res.status(200).json({
      success: true,
      message: "Email verified successfully. Welcome to StudyHub!",
      token: makeToken(user._id),
      user: safe(user)
    });

  } catch (error) {
    next(error);
  }
});

// ========================================
// RESEND VERIFICATION CODE
// POST /api/auth/resend-verification
// ========================================
router.post("/resend-verification", async (req, res, next) => {
  try {
    const { email } = req.body || {};

    if (typeof email !== "string" || !email.trim()) {
      return res.status(400).json({
        success: false,
        message: "Email is required."
      });
    }
const user = await User.findOne({
  email: email.trim().toLowerCase()
}).select("+emailVerificationLastSentAt");
    

    const genericResponse = {
      success: true,
      message: "If an unverified account exists, a verification code will be sent."
    };

    if (!user || user.isEmailVerified) {
      return res.json(genericResponse);
    }

    if (
      user.emailVerificationLastSentAt &&
      Date.now() - user.emailVerificationLastSentAt.getTime() <
        RESEND_COOLDOWN_MS
    ) {
      const remainingSeconds = Math.ceil(
        (
          RESEND_COOLDOWN_MS -
          (Date.now() - user.emailVerificationLastSentAt.getTime())
        ) / 1000
      );

      return res.status(429).json({
        success: false,
        message: `Please wait ${remainingSeconds} seconds before requesting another code.`
      });
    }

    try {
      await sendCode(user);
    } catch (emailError) {
      console.error("Verification code resend failed:", emailError.message);

      return res.status(503).json({
        success: false,
        message: "Unable to send verification code right now. Please try again later."
      });
    }

    return res.json(genericResponse);

  } catch (error) {
    next(error);
  }
});

// ========================================
// USER / ADMIN LOGIN
// POST /api/auth/login
// ========================================
router.post("/login", async (req, res, next) => {
  try {
    const { email, password } = req.body || {};

    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required."
      });
    }

    const user = await User.findOne({
      email: email.trim().toLowerCase()
    });

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Incorrect email or password."
      });
    }

    const passwordMatches = await bcrypt.compare(
      password,
      user.passwordHash
    );

    if (!passwordMatches) {
      return res.status(401).json({
        success: false,
        message: "Incorrect email or password."
      });
    }
// Students must verify their email before login.
if (
  user.role === "student" &&
  !user.isEmailVerified
) {
  const canSendCode =
    !user.emailVerificationLastSentAt ||
    Date.now() - user.emailVerificationLastSentAt.getTime() >=
      RESEND_COOLDOWN_MS;

  if (canSendCode) {
    try {
      await sendCode(user);
    } catch (emailError) {
      console.error(
        "Login verification email failed:",
        emailError.message
      );

      return res.status(503).json({
        success: false,
        verificationRequired: true,
        email: user.email,
        message: "Unable to send verification code. Please try again later."
      });
    }
  }

  return res.status(403).json({
    success: false,
    verificationRequired: true,
    email: user.email,
    message: canSendCode
      ? "A verification code has been sent to your email."
      : "Please enter the verification code already sent to your email."
  });
}
    // Send security notification for successful student logins.
    // Notification failure must not block login.
    if (user.role === "student") {
      try {
        await sendLoginNotificationEmail(
          user.email,
          user.name
        );
      } catch (emailError) {
        console.error("Login notification email failed:", emailError.message);
      }
    }

    return res.status(200).json({
      success: true,
      message: "Login successful.",
      token: makeToken(user._id),
      user: safe(user)
    });

  } catch (error) {
    next(error);
  }
});

// ========================================
// FORGOT PASSWORD
// POST /api/auth/forgot-password
// ========================================
router.post("/forgot-password", async (req, res, next) => {
  try {
    const { email } = req.body || {};

    if (typeof email !== "string" || !email.trim()) {
      return res.status(400).json({
        success: false,
        message: "Please enter your email address."
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const user = await User.findOne({
      email: normalizedEmail,
      role: "student"
    });

    if (!user) {
      return res.json({
        success: true,
        message: "If an account exists, a password reset email will be sent."
      });
    }

    const resetToken = crypto.randomBytes(32).toString("hex");

    user.passwordResetTokenHash = hashToken(resetToken);
    user.passwordResetExpires = new Date(
      Date.now() + 60 * 60 * 1000
    );

    await user.save();

    const frontendUrl = process.env.FRONTEND_URL;

    if (!frontendUrl) {
      throw new Error("FRONTEND_URL is not configured.");
    }

    const resetLink = new URL(
      "/reset-password",
      frontendUrl
    );

    resetLink.searchParams.set("token", resetToken);
    resetLink.searchParams.set("email", user.email);

    await sendPasswordResetEmail(
      user.email,
      user.name,
      resetLink.toString()
    );

    return res.json({
      success: true,
      message: "If an account exists, a password reset email will be sent."
    });

  } catch (error) {
    next(error);
  }
});

// ========================================
// RESET PASSWORD
// POST /api/auth/reset-password
// ========================================
router.post("/reset-password", async (req, res, next) => {
  try {
    const { email, token, password } = req.body || {};

    if (
      typeof email !== "string" ||
      typeof token !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !token ||
      password.length < 8
    ) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid reset link and a password of at least 8 characters."
      });
    }

    const user = await User.findOne({
      email: email.trim().toLowerCase(),
      passwordResetTokenHash: hashToken(token),
      passwordResetExpires: { $gt: new Date() }
    }).select(
      "+passwordResetTokenHash +passwordResetExpires"
    );

    if (!user) {
      return res.status(400).json({
        success: false,
        message: "Password reset link is invalid or expired."
      });
    }

    user.passwordHash = await bcrypt.hash(password, 12);
    user.passwordResetTokenHash = null;
    user.passwordResetExpires = null;

    await user.save();

    return res.json({
      success: true,
      message: "Password changed successfully. You can now log in."
    });

  } catch (error) {
    next(error);
  }
});

export default router;

