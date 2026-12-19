

import { Router } from "express";
import crypto from "node:crypto";

import Order from "../models/Order.js";
import Paper from "../models/Paper.js";
import PaperVersion from "../models/PaperVersion.js";
import User from "../models/User.js";

import { protect } from "../middleware/auth.js";
import supabase from "../utils/supabase.js";

const router = Router();
const BUCKET = "studyhub-pdfs";

// ========================================
// HELPERS
// ========================================

function isValidDateString(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

function isFutureDate(value) {
  const today = new Date().toISOString().slice(0, 10);
  return value > today;
}

// ========================================
// PAYMENT PROOF UPLOAD URL
// ========================================

router.post("/proof-upload-url", protect, async (req, res, next) => {
  try {
    const { fileName, fileSize, contentType } = req.body || {};

    if (
      !fileName ||
      !/^image\/(png|jpeg|webp)$/.test(contentType || "")
    ) {
      return res.status(400).json({
        message: "Upload a JPG, PNG or WEBP payment screenshot.",
      });
    }

    if (
      !Number.isFinite(Number(fileSize)) ||
      Number(fileSize) <= 0 ||
      Number(fileSize) > 5 * 1024 * 1024
    ) {
      return res.status(400).json({
        message: "Payment screenshot must be 5 MB or smaller.",
      });
    }

    const proofPath =
      `payment-proofs/${req.user._id}/${crypto.randomUUID()}`;

    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUploadUrl(proofPath);

    if (error || !data?.token) {
      throw new Error("Could not prepare secure screenshot upload.");
    }

    return res.json({
      proofPath,
      token: data.token,
    });
  } catch (error) {
    next(error);
  }
});

// ========================================
// CREATE ORDER
// SAVE STUDENT + PAPER + VERSION SNAPSHOTS
// ========================================

router.post("/", protect, async (req, res, next) => {
  try {
    const {
      paperId,
      method = "Easypaisa",
      proofFile,
      transactionReference = "",
      paymentDate,
    } = req.body || {};

    if (!paperId || !/^[a-f\d]{24}$/i.test(String(paperId))) {
      return res.status(400).json({
        message: "Invalid paper ID.",
      });
    }

    if (method !== "Easypaisa") {
      return res.status(400).json({
        message: "Choose Easypaisa.",
      });
    }

    const cleanReference = String(transactionReference).trim();

    if (!cleanReference || cleanReference.length > 120) {
      return res.status(400).json({
        message: "A valid Easypaisa Transaction ID is required.",
      });
    }

    if (!isValidDateString(paymentDate)) {
      return res.status(400).json({
        message: "Please provide a valid payment date.",
      });
    }

    if (isFutureDate(paymentDate)) {
      return res.status(400).json({
        message: "Payment date cannot be in the future.",
      });
    }

    const parsedPaymentDate = new Date(
      `${paymentDate}T00:00:00.000Z`
    );

    if (
      typeof proofFile !== "string" ||
      !proofFile.startsWith(`payment-proofs/${req.user._id}/`) ||
      proofFile.includes("..")
    ) {
      return res.status(400).json({
        message: "Payment screenshot is required.",
      });
    }

    // Get current student details from database
    const student = await User.findOne({
      _id: req.user._id,
      role: "student",
    }).select("name email phone");

    if (!student) {
      return res.status(404).json({
        message: "Student account not found.",
      });
    }

    // Find publicly available paper
    const paper = await Paper.findOne({
      _id: paperId,
      isPublished: true,
      isDeleted: { $ne: true },
    });

    if (!paper) {
      return res.status(404).json({
        message: "Paper not found or unavailable.",
      });
    }

    if (!paper.currentVersion) {
      return res.status(409).json({
        message: "This paper is not ready for purchase yet. Please contact the administrator.",
      });
    }

    const version = await PaperVersion.findOne({
      _id: paper.currentVersion,
      paper: paper._id,
    });

    if (!version) {
      return res.status(409).json({
        message: "Current PDF version is unavailable. Please contact the administrator.",
      });
    }

    // Prevent duplicate paid purchase
    const existingPaidOrder = await Order.findOne({
      student: student._id,
      paper: paper._id,
      paperVersion: version._id,
      status: "paid",
    });

    if (existingPaidOrder) {
      return res.status(409).json({
        message: "You already own this PDF version.",
      });
    }

    // Prevent duplicate pending purchase
    const existingPendingOrder = await Order.findOne({
      student: student._id,
      paper: paper._id,
      paperVersion: version._id,
      status: "pending",
    });

    if (existingPendingOrder) {
      return res.status(409).json({
        message: "You already have a payment awaiting review for this PDF version.",
      });
    }

    // Create order with permanent student and paper snapshots
    const order = await Order.create({
      student: student._id,

      studentSnapshot: {
        name: student.name || "",
        email: student.email || "",
        phone: student.phone || "",
      },

      paper: paper._id,
      paperVersion: version._id,

      amount: version.price,
      currency: version.currency || paper.currency || "PKR",

      method,
      transactionReference: cleanReference,
      paymentDate: parsedPaymentDate,
      proofFile,

      paperSnapshot: {
        title: paper.title,
        subject: paper.subject,
        category: paper.category,
        educationLevel: paper.educationLevel,
        className: paper.className,
        program: paper.program,
        semester: paper.semester,
        paperType: paper.paperType,
        year: paper.year,
        price: version.price,
        fileName: version.fileName,
      },
    });

    return res.status(201).json({
      success: true,
      message: "Payment order submitted successfully.",
      order,
    });
  } catch (error) {
    next(error);
  }
});

// ========================================
// STUDENT ORDERS
// ========================================

router.get("/mine", protect, async (req, res, next) => {
  try {
    const orders = await Order.find({
      student: req.user._id,
    })
      .populate(
        "paper",
        "title category price slug isDeleted"
      )
      .populate(
        "paperVersion",
        "versionNumber fileName fileSize price currency"
      )
      .sort({ createdAt: -1 });

    const result = orders.map(order => {
      const item = order.toObject();

      if (!item.paper) {
        item.paper = {
          title:
            item.paperSnapshot?.title ||
            "Previously purchased paper",
          category: item.paperSnapshot?.category || "",
          price:
            item.paperSnapshot?.price ??
            item.amount,
          slug: null,
          isDeleted: true,
        };
      }

      if (!item.paperVersion) {
        item.paperVersion = {
          versionNumber: null,
          fileName:
            item.paperSnapshot?.fileName || "",
          legacy: true,
        };
      }

      return item;
    });

    return res.json(result);
  } catch (error) {
    next(error);
  }
});

export default router;
