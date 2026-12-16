

import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    // Student or admin name
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80
    },

    // Unique registered email
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254
    },

    // Required mobile number for students (no SMS verification)
    phone: {
      type: String,
      required: function () {
        return this.role === "student";
      },
      trim: true,
      maxlength: 20,
      sparse: true,
      unique: true
    },

    // Hashed password
    passwordHash: {
      type: String,
      required: true
    },

    // Account role
    role: {
      type: String,
      enum: ["student", "admin"],
      default: "student"
    },

    // Email verification
    isEmailVerified: {
      type: Boolean,
      default: function () {
        return this.role === "admin";
      }
    },

    emailVerificationTokenHash: {
      type: String,
      default: null,
      select: false
    },

    emailVerificationExpires: {
      type: Date,
      default: null,
      select: false
    },

    // Password reset
    passwordResetTokenHash: {
      type: String,
      default: null,
      select: false
    },

    passwordResetExpires: {
      type: Date,
      default: null,
      select: false
    }
  },
  {
    timestamps: true
  }
);

// Normalize email before saving
userSchema.pre("save", function (next) {
  if (this.isModified("email")) {
    this.email = this.email.trim().toLowerCase();
  }

  if (this.isModified("phone") && this.phone) {
    this.phone = this.phone.trim();
  }

  next();
});

export default mongoose.model("User", userSchema);
