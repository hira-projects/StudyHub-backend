
import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254
    },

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

    passwordHash: {
      type: String,
      required: true
    },

    role: {
      type: String,
      enum: ["student", "admin"],
      default: "student"
    },

    // Email verification status
    isEmailVerified: {
      type: Boolean,
      default: function () {
        return this.role === "admin";
      }
    },

    // Hashed 6-digit verification code
    emailVerificationCodeHash: {
      type: String,
      default: null,
      select: false
    },

    // Verification code expiry
    emailVerificationExpires: {
      type: Date,
      default: null,
      select: false
    },

    // Maximum 5 incorrect attempts per code
    emailVerificationAttempts: {
      type: Number,
      default: 0,
      select: false
    },

    // Resend cooldown tracking
    emailVerificationLastSentAt: {
      type: Date,
      default: null,
      select: false
    },

    // Legacy verification-link fields
    emailVerificationTokenHash: {
      type: String,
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

// Normalize email and phone before saving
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

