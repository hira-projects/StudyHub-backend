

import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import User from "../models/User.js";
import { makeToken } from "../utils/token.js";
import {
  sendWelcomeEmail,
  sendVerificationEmail,
  sendPasswordResetEmail
} from "../utils/email.js";

const router = Router();

const safe = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  role: user.role
});

const hashToken = (token) =>
  crypto.createHash("sha256").update(token).digest("hex");

const createFrontendLink = (path, token, email) => {
  const frontendUrl = process.env.FRONTEND_URL;

  if (!frontendUrl) {
    throw new Error("FRONTEND_URL is not configured.");
  }

  const url = new URL(path, frontendUrl);
  url.searchParams.set("token", token);
  url.searchParams.set("email", email);

  return url.toString();
};

// ===============================
// STUDENT REGISTRATION
// POST /api/auth/register
// ===============================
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
        message: "Email or mobile number is already registered."
      });
    }

    // Create account. Email verification is optional.
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      phone: normalizedPhone,
      passwordHash: await bcrypt.hash(password, 12),
      role: "student",
      isEmailVerified: false,
      emailVerificationTokenHash: null,
      emailVerificationExpires: null
    });

    // Send welcome email. An email delivery problem
    // should not prevent the student from logging in.
    try {
      await sendWelcomeEmail(user.email, user.name);
    } catch (emailError) {
      console.error("Welcome email could not be sent:", emailError.message);
    }

    // Automatically log in the newly registered student.
    return res.status(201).json({
      success: true,
      message: "Registration successful. Welcome to StudyHub!",
      token: makeToken(user._id),
      user: safe(user)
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

// ===============================
// OPTIONAL EMAIL VERIFICATION
// GET /api/auth/verify-email
// ===============================
router.get("/verify-email", async (req, res, next) => {
  try {
    const { token, email } = req.query;

    if (
      typeof token !== "string" ||
      typeof email !== "string" ||
      !token ||
      !email
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid verification link."
      });
    }

    const user = await User.findOne({
      email: email.trim().toLowerCase(),
      emailVerificationTokenHash: hashToken(token),
      emailVerificationExpires: { $gt: new Date() }
    }).select("+emailVerificationTokenHash +emailVerificationExpires");

    if (!user) {
      return res.status(400).json({
        success: false,
        message: "Verification link is invalid or expired."
      });
    }

    user.isEmailVerified = true;
    user.emailVerificationTokenHash = null;
    user.emailVerificationExpires = null;

    await user.save();

    return res.json({
      success: true,
      message: "Email verified successfully."
    });

  } catch (error) {
    next(error);
  }
});

// ===============================
// OPTIONAL RESEND VERIFICATION
// POST /api/auth/resend-verification
// ===============================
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
      email: email.trim().toLowerCase(),
      role: "student"
    });

    if (!user || user.isEmailVerified) {
      return res.json({
        success: true,
        message: "If an unverified account exists, a verification email will be sent."
      });
    }

    const verificationToken = crypto.randomBytes(32).toString("hex");

    user.emailVerificationTokenHash = hashToken(verificationToken);
    user.emailVerificationExpires = new Date(
      Date.now() + 24 * 60 * 60 * 1000
    );

    await user.save();

    const verificationLink = createFrontendLink(
      "/verify-email",
      verificationToken,
      user.email
    );

    await sendVerificationEmail(
      user.email,
      user.name,
      verificationLink
    );

    return res.json({
      success: true,
      message: "If an unverified account exists, a verification email will be sent."
    });

  } catch (error) {
    next(error);
  }
});

// ===============================
// USER / ADMIN LOGIN
// POST /api/auth/login
// ===============================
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

    // Email verification is optional.
    // Do not block student or administrator login here.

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

// ===============================
// FORGOT PASSWORD
// POST /api/auth/forgot-password
// ===============================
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

    // Verification is optional, so unverified students
    // can also request a password reset.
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

    const resetLink = createFrontendLink(
      "/reset-password",
      resetToken,
      user.email
    );

    await sendPasswordResetEmail(
      user.email,
      user.name,
      resetLink
    );

    return res.json({
      success: true,
      message: "If an account exists, a password reset email will be sent."
    });

  } catch (error) {
    next(error);
  }
});

// ===============================
// RESET PASSWORD
// POST /api/auth/reset-password
// ===============================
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
    }).select("+passwordResetTokenHash +passwordResetExpires");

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
