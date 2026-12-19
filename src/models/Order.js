

import mongoose from "mongoose";

const orderSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },

    // Permanent student contact details at purchase time
    studentSnapshot: {
      name: {
        type: String,
        default: ""
      },
      email: {
        type: String,
        default: ""
      },
      phone: {
        type: String,
        default: ""
      }
    },

    paper: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Paper",
      required: true
    },

    // Exact PDF version purchased by the student
    paperVersion: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PaperVersion",
      default: null
    },

    // Permanent purchase details
    paperSnapshot: {
      title: { type: String, default: "" },
      subject: { type: String, default: "" },
      category: { type: String, default: "" },
      educationLevel: { type: String, default: "" },
      className: { type: String, default: "" },
      program: { type: String, default: "" },
      semester: { type: String, default: "" },
      paperType: { type: String, default: "" },
      year: { type: Number, default: null },
      price: { type: Number, default: 0 },
      fileName: { type: String, default: "" }
    },

    amount: {
      type: Number,
      required: true
    },

    currency: {
      type: String,
      default: "PKR"
    },

    method: {
      type: String,
      enum: ["Easypaisa"],
      required: true
    },

    transactionReference: {
      type: String,
      trim: true,
      maxlength: 120
    },

    paymentDate: {
      type: Date,
      required: true
    },

    proofFile: {
      type: String,
      required: true,
      select: false
    },

    status: {
      type: String,
      enum: ["pending", "paid", "rejected"],
      default: "pending"
    },

    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User"
    },

    reviewedAt: Date,
    adminNote: String
  },
  { timestamps: true }
);

orderSchema.index({ student: 1, paper: 1, status: 1 });

orderSchema.index({ student: 1, paperVersion: 1, status: 1 });

export default mongoose.model("Order", orderSchema);
