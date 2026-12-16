

import { Router } from "express";
import mongoose from "mongoose";

import ResourceRequest from "../models/ResourceRequest.js";
import Conversation from "../models/Conversation.js";
import { protect, adminOnly } from "../middleware/auth.js";

const router = Router();

// ========================================
// STUDENT: SUBMIT RESOURCE REQUEST
// ========================================

router.post("/", protect, async (req, res) => {
  try {
    if (req.user.role !== "student") {
      return res.status(403).json({
        message: "Only students can submit resource requests."
      });
    }

    const {
      requestType,
      title,
      university,
      program,
      semester,
      subject,
      topic,
      requirements,
      courseOutline
    } = req.body;

    const requiredFields = {
      requestType,
      title,
      university,
      program,
      subject,
      topic,
      requirements
    };

    for (const [field, value] of Object.entries(requiredFields)) {
      if (typeof value !== "string" || !value.trim()) {
        return res.status(400).json({
          message: `${field} is required.`
        });
      }
    }

    if (!["Bachelor", "Research"].includes(requestType)) {
      return res.status(400).json({
        message: "Request type must be Bachelor or Research."
      });
    }

    if (requirements.trim().length > 10000) {
      return res.status(400).json({
        message: "Requirements cannot exceed 10,000 characters."
      });
    }

    const resourceRequest = await ResourceRequest.create({
      student: req.user._id,
      requestType,
      title: title.trim(),
      university: university.trim(),
      program: program.trim(),
      semester: typeof semester === "string" ? semester.trim() : "",
      subject: subject.trim(),
      topic: topic.trim(),
      requirements: requirements.trim(),
      courseOutline:
        typeof courseOutline === "string" ? courseOutline.trim() : ""
    });

    try {
      await Conversation.create({
        request: resourceRequest._id,
        student: req.user._id
      });
    } catch (error) {
      await ResourceRequest.findByIdAndDelete(resourceRequest._id);
      throw error;
    }

    res.status(201).json({
      success: true,
      message: "Your resource request has been submitted.",
      request: resourceRequest
    });
  } catch (error) {
    console.error("Submit resource request:", error.message);

    res.status(500).json({
      message: "Could not submit your resource request."
    });
  }
});

// ========================================
// STUDENT: VIEW OWN REQUESTS
// ========================================

router.get("/mine", protect, async (req, res) => {
  try {
    const requests = await ResourceRequest.find({
      student: req.user._id,
      deletedFor: { $ne: req.user._id }
    })
      .populate("publishedPaper", "title slug price")
      .sort({ createdAt: -1 });

    res.json({
      success: true,
      requests
    });
  } catch (error) {
    console.error("Fetch student requests:", error.message);

    res.status(500).json({
      message: "Could not load your resource requests."
    });
  }
});

// ========================================
// ADMIN: VIEW RESOURCE REQUESTS
// ========================================

router.get("/admin/all", protect, adminOnly, async (req, res) => {
  try {
    const requests = await ResourceRequest.find({
      deletedFor: { $ne: req.user._id }
    })
      .populate("student", "name email phone")
      .populate("publishedPaper", "title slug price")
      .sort({ createdAt: -1 });

    res.json({
      success: true,
      requests
    });
  } catch (error) {
    console.error("Fetch admin requests:", error.message);

    res.status(500).json({
      message: "Could not load resource requests."
    });
  }
});

// ========================================
// DELETE: HIDE REQUEST FROM CURRENT USER ONLY
// ========================================

router.delete("/:id", protect, async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        message: "Invalid resource request ID."
      });
    }

    const request = await ResourceRequest.findById(id);

    if (!request) {
      return res.status(404).json({
        message: "Resource request not found."
      });
    }

    // Students can delete only their own requests.
    // Admins can delete requests from their own dashboard.
    if (
      req.user.role !== "admin" &&
      request.student.toString() !== req.user._id.toString()
    ) {
      return res.status(403).json({
        message: "You cannot delete this resource request."
      });
    }

    const alreadyDeleted = (request.deletedFor || []).some(
      userId => userId.toString() === req.user._id.toString()
    );

    if (!alreadyDeleted) {
      request.deletedFor.push(req.user._id);
      await request.save();
    }

    res.json({
      success: true,
      message: "Resource request removed from your dashboard only."
    });
  } catch (error) {
    console.error("Delete resource request:", error.message);

    res.status(500).json({
      message: "Could not delete resource request."
    });
  }
});

// ========================================
// ADMIN: UPDATE REQUEST STATUS
// ========================================

router.patch(
  "/admin/:id/status",
  protect,
  adminOnly,
  async (req, res) => {
    try {
      const { id } = req.params;
      const { status } = req.body;

      if (!mongoose.isValidObjectId(id)) {
        return res.status(400).json({
          message: "Invalid resource request ID."
        });
      }

      const allowedStatuses = [
        "pending",
        "in-progress",
        "completed",
        "rejected"
      ];

      if (!allowedStatuses.includes(status)) {
        return res.status(400).json({
          message: "Invalid request status."
        });
      }

      const request = await ResourceRequest.findOneAndUpdate(
        {
          _id: id,
          deletedFor: { $ne: req.user._id }
        },
        { status },
        { new: true, runValidators: true }
      )
        .populate("student", "name email")
        .populate("publishedPaper", "title slug price");

      if (!request) {
        return res.status(404).json({
          message: "Resource request not found."
        });
      }

      res.json({
        success: true,
        message: "Request status updated.",
        request
      });
    } catch (error) {
      console.error("Update request status:", error.message);

      res.status(500).json({
        message: "Could not update request status."
      });
    }
  }
);

export default router;
