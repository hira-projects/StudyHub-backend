

import { Router } from "express";
import mongoose from "mongoose";

import Order from "../models/Order.js";
import Paper from "../models/Paper.js";
import User from "../models/User.js";

import { protect, adminOnly } from "../middleware/auth.js";
import supabase from "../utils/supabase.js";

const router = Router();

// ========================================
// ADMIN AUTHENTICATION
// All routes require administrator access.
// ========================================

router.use(protect, adminOnly);

// ========================================
// HELPER: VALIDATE MONGODB OBJECT ID
// ========================================

const isValidId = (id) => {
  return mongoose.isValidObjectId(id);
};

// ========================================
// ADMIN STATISTICS
// GET /api/admin/stats
// ========================================

router.get("/stats", async (_req, res, next) => {
  try {
    const [papers, students, orders, paid] = await Promise.all([
      Paper.countDocuments(),

      User.countDocuments({
        role: "student"
      }),

      Order.countDocuments(),

      Order.aggregate([
        {
          $match: {
            status: "paid"
          }
        },
        {
          $group: {
            _id: null,
            total: {
              $sum: "$amount"
            }
          }
        }
      ])
    ]);

    res.json({
      success: true,
      papers,
      students,
      orders,
      revenue: paid[0]?.total || 0
    });

  } catch (error) {
    next(error);
  }
});

// ========================================
// MANAGE PAPERS
// GET /api/admin/papers
// ========================================

router.get("/papers", async (_req, res, next) => {
  try {
    const papers = await Paper.find()
      .select("-storageName")
      .sort({
        createdAt: -1
      });

    res.json(papers);

  } catch (error) {
    next(error);
  }
});

// ========================================
// MANAGE ORDERS
// GET /api/admin/orders
// ========================================

router.get("/orders", async (_req, res, next) => {
  try {
    const orders = await Order.find().select("+proofFile")
      .populate("student", "name email").populate("paper", "title")
      .sort({ createdAt: -1 });
    const withProofLinks = await Promise.all(orders.map(async order => {
      const item = order.toObject();
      if (item.proofFile) {
        const { data } = await supabase.storage.from("studyhub-pdfs").createSignedUrl(item.proofFile, 300);
        item.proofUrl = data?.signedUrl || null;
      }
      delete item.proofFile;
      return item;
    }));
    res.json(withProofLinks);

  } catch (error) {
    next(error);
  }
});

// ========================================
// APPROVE OR REJECT PAYMENT
// PATCH /api/admin/orders/:id
// ========================================

router.patch("/orders/:id", async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status, adminNote } = req.body;

    // Validate order ID.
    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID."
      });
    }

    // Only paid or rejected statuses are allowed.
    if (!["paid", "rejected"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid review status."
      });
    }

    // Validate admin note.
    if (
      adminNote !== undefined &&
      typeof adminNote !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Admin note must be text."
      });
    }

    const safeAdminNote =
      typeof adminNote === "string"
        ? adminNote.trim().slice(0, 500)
        : "";

    // Only pending orders can be reviewed.
    const order = await Order.findOneAndUpdate(
      {
        _id: id,
        status: "pending"
      },
      {
        $set: {
          status,
          reviewedBy: req.user._id,
          reviewedAt: new Date(),
          adminNote: safeAdminNote
        }
      },
      {
        new: true,
        runValidators: true
      }
    )
      .populate("student", "name email")
      .populate("paper", "title");

    if (!order) {
      return res.status(404).json({
        success: false,
        message:
          "Pending order not found. It may already have been reviewed."
      });
    }

    res.json({
      success: true,
      message:
        status === "paid"
          ? "Payment approved successfully."
          : "Payment rejected successfully.",
      order
    });

  } catch (error) {
    next(error);
  }
});

// ========================================
// GET ALL STUDENTS
// GET /api/admin/students
// ========================================

router.get("/students", async (_req, res, next) => {
  try {
    const students = await User.find({
      role: "student"
    })
    .select("name email phone createdAt")
      .sort({
        createdAt: -1
      });

    res.json(students);

  } catch (error) {
    next(error);
  }
});

// ========================================
// DELETE STUDENT ACCOUNT
// DELETE /api/admin/students/:id
//
// Existing orders are preserved.
// Administrator accounts cannot be deleted.
// ========================================

router.delete("/students/:id", async (req, res, next) => {
  try {
    const { id } = req.params;

    // Validate MongoDB ObjectId.
    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid student ID."
      });
    }

    // Delete student account only.
    const student = await User.findOneAndDelete({
      _id: id,
      role: "student"
    });

    if (!student) {
      return res.status(404).json({
        success: false,
        message: "Student not found."
      });
    }

    // Existing orders are deliberately preserved.
    res.json({
      success: true,
      message:
        "Student account deleted successfully. Existing orders and purchase records were preserved."
    });

  } catch (error) {
    next(error);
  }
});

export default router;
