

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
// ========================================

router.use(protect, adminOnly);

// ========================================
// HELPER: VALIDATE MONGODB OBJECT ID
// ========================================

const isValidId = (id) => mongoose.isValidObjectId(id);

// ========================================
// ADMIN STATISTICS
// GET /api/admin/stats
// ========================================

router.get("/stats", async (_req, res, next) => {
  try {
    const [papers, students, orders, paid] = await Promise.all([
      Paper.countDocuments({
        isDeleted: { $ne: true }
      }),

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
            total: { $sum: "$amount" }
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
//
// Includes archived papers and current version info.
// ========================================

router.get("/papers", async (_req, res, next) => {
  try {
    const papers = await Paper.find()
      .select("-storageName")
      .populate(
        "currentVersion",
        "versionNumber fileName fileSize price currency createdAt"
      )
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
//
// Includes the exact purchased PDF version.
// ========================================

router.get("/orders", async (_req, res, next) => {
  try {
    const orders = await Order.find()
      .select("+proofFile")
      .populate("student", "name email phone")
      .populate("paper", "title isDeleted")
      .populate(
        "paperVersion",
        "versionNumber fileName fileSize price currency"
      )
      .sort({
        createdAt: -1
      });

    const withProofLinks = await Promise.all(
      orders.map(async (order) => {
        const item = order.toObject();
         // Restore student details from saved purchase snapshot.
if (!item.student) {
  item.student = {
    name: item.studentSnapshot?.name || "Deleted Student",
    email: item.studentSnapshot?.email || "Not available",
    phone: item.studentSnapshot?.phone || "Not available"
  };
} else {
  item.student.name =
    item.student.name || item.studentSnapshot?.name || "";

  item.student.email =
    item.student.email || item.studentSnapshot?.email || "";

  item.student.phone =
    item.student.phone || item.studentSnapshot?.phone || "";
}
        // Preserve the historical paper title.
        if (!item.paper) {
          item.paper = {
            title: item.paperSnapshot?.title || "Deleted paper"
          };
        }

        // Show historical version details if available.
       if (!item.paperVersion && item.paperSnapshot) {
  item.paperVersion = {
    versionNumber: null,
    fileName: item.paperSnapshot.fileName || "Previous PDF",
    price: item.paperSnapshot.price ?? item.amount,
    legacy: true
  };
}
        if (item.proofFile) {
          const { data, error } = await supabase.storage
            .from("studyhub-pdfs")
            .createSignedUrl(item.proofFile, 300);

          item.proofUrl = error ? null : data?.signedUrl || null;
        }

        delete item.proofFile;

        return item;
      })
    );

    res.json(withProofLinks);
  } catch (error) {
    next(error);
  }
});

// ========================================
// APPROVE OR REJECT PAYMENT
// PATCH /api/admin/orders/:id
//
// Approval does not change the purchased version.
// ========================================

router.patch("/orders/:id", async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status, adminNote } = req.body;

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID."
      });
    }

    if (!["paid", "rejected"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid review status."
      });
    }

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
      .populate("student", "name email phone")
      .populate("paper", "title")
      .populate(
        "paperVersion",
        "versionNumber fileName fileSize price currency"
      );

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
// Existing orders are preserved.
// ========================================

router.delete("/students/:id", async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid student ID."
      });
    }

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
