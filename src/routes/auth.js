
import { Router } from "express";
import bcrypt from "bcryptjs";
import User from "../models/User.js";
import { makeToken } from "../utils/token.js";

const router = Router();

// Return safe user information
// Never expose passwordHash
const safe = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  role: user.role
});

// ===============================
// STUDENT REGISTRATION
// POST /api/auth/register
// ===============================
router.post("/register", async (req, res, next) => {
  try {
    const { name, email, password } = req.body;

    if (
      typeof name !== "string" ||
      !name.trim() ||
      typeof email !== "string" ||
      typeof password !== "string" ||
      !/^\S+@\S+\.\S+$/.test(email.trim()) ||
      password.length < 8
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Enter a valid name, email and password of at least 8 characters."
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const existingUser = await User.findOne({
      email: normalizedEmail
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "Email already registered."
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      role: "student"
    });

    console.log("REGISTRATION: New student created.");

    return res.status(201).json({
      success: true,
      message: "Registration successful.",
      token: makeToken(user._id),
      user: safe(user)
    });

  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Email already registered."
      });
    }

    next(error);
  }
});

// ===============================
// USER / ADMIN LOGIN
// POST /api/auth/login
// ===============================
router.post("/login", async (req, res, next) => {
  try {
    const { email, password } = req.body;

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

    const normalizedEmail = email.trim().toLowerCase();

    // Find account
    const user = await User.findOne({
      email: normalizedEmail
    });

    // Diagnostic: never log passwords or password hashes
    console.log("LOGIN CHECK: Email:", normalizedEmail);
    console.log("LOGIN CHECK: User found:", !!user);

    if (!user) {
      console.log("LOGIN CHECK: Account not found.");

      return res.status(401).json({
        success: false,
        message: "Incorrect email or password."
      });
    }

    // Verify stored password hash
    const passwordMatches = await bcrypt.compare(
      password,
      user.passwordHash
    );

    console.log(
      "LOGIN CHECK: Password matches:",
      passwordMatches
    );

    if (!passwordMatches) {
      return res.status(401).json({
        success: false,
        message: "Incorrect email or password."
      });
    }

    // Successful login
    console.log("LOGIN CHECK: Authentication successful.");
    console.log("LOGIN CHECK: User role:", user.role);

    return res.status(200).json({
      success: true,
      message: "Login successful.",
      token: makeToken(user._id),
      user: safe(user)
    });

  } catch (error) {
    console.error("LOGIN ERROR:", error.message);
    next(error);
  }
});

export default router;
