
import { Router } from "express";
import mongoose from "mongoose";

import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import { protect } from "../middleware/auth.js";

const router = Router();

router.use(protect);

// ========================================
// HELPER: CHECK CONVERSATION ACCESS
// ========================================

async function getConversation(requestId, user) {
  if (!mongoose.isValidObjectId(requestId)) {
    return null;
  }

  const conversation = await Conversation.findOne({
    request: requestId
  });

  if (!conversation) return null;

  if (
    user.role !== "admin" &&
    conversation.student.toString() !== user._id.toString()
  ) {
    return null;
  }

  return conversation;
}

function isInList(list, userId) {
  return list.some(id => id.toString() === userId.toString());
}

// ========================================
// GET: LOAD CONVERSATION MESSAGES
// ========================================

router.get("/:requestId", async (req, res) => {
  try {
    const conversation = await getConversation(
      req.params.requestId,
      req.user
    );

    if (!conversation) {
      return res.status(404).json({
        message: "Conversation not found."
      });
    }

    if (isInList(conversation.chatDeletedFor || [], req.user._id)) {
      return res.json({
        success: true,
        messages: [],
        chatDeleted: true,
        hidden: false
      });
    }

    if (isInList(conversation.deletedFor || [], req.user._id)) {
      return res.json({
        success: true,
        messages: [],
        hidden: true,
        chatDeleted: false
      });
    }

    const messages = await Message.find({
      conversation: conversation._id
    })
      .populate("sender", "name role")
      .sort({ createdAt: 1 });

    await Message.updateMany(
      {
        conversation: conversation._id,
        sender: { $ne: req.user._id },
        readAt: null
      },
      {
        $set: { readAt: new Date() }
      }
    );

    res.json({
      success: true,
      messages,
      hidden: false,
      chatDeleted: false
    });
  } catch (error) {
    console.error("Load messages:", error.message);

    res.status(500).json({
      message: "Could not load conversation."
    });
  }
});

// ========================================
// POST: SEND A MESSAGE
// ========================================

router.post("/:requestId", async (req, res) => {
  try {
    const conversation = await getConversation(
      req.params.requestId,
      req.user
    );

    if (!conversation) {
      return res.status(404).json({
        message: "Conversation not found."
      });
    }

    if (isInList(conversation.chatDeletedFor || [], req.user._id)) {
      return res.status(410).json({
        message: "You deleted this chat. Restore it before sending messages."
      });
    }

    const { text } = req.body;

    if (typeof text !== "string" || !text.trim()) {
      return res.status(400).json({
        message: "Message cannot be empty."
      });
    }

    if (text.trim().length > 5000) {
      return res.status(400).json({
        message: "Message cannot exceed 5,000 characters."
      });
    }

    const message = await Message.create({
      conversation: conversation._id,
      sender: req.user._id,
      senderRole: req.user.role,
      text: text.trim()
    });

    conversation.lastMessageAt = new Date();

    // A new message restores visibility for its sender only.
    conversation.deletedFor = (conversation.deletedFor || []).filter(
      id => id.toString() !== req.user._id.toString()
    );

    await conversation.save();

    const populatedMessage = await Message.findById(message._id)
      .populate("sender", "name role");

    res.status(201).json({
      success: true,
      message: "Message sent.",
      data: populatedMessage
    });
  } catch (error) {
    console.error("Send message:", error.message);

    res.status(500).json({
      message: "Could not send message."
    });
  }
});

// ========================================
// PATCH: HIDE CHAT FOR CURRENT USER
// ========================================

router.patch("/:requestId/hide", async (req, res) => {
  try {
    const conversation = await getConversation(
      req.params.requestId,
      req.user
    );

    if (!conversation) {
      return res.status(404).json({
        message: "Conversation not found."
      });
    }

    if (isInList(conversation.chatDeletedFor || [], req.user._id)) {
      return res.status(400).json({
        message: "This chat has been deleted from your account."
      });
    }

    if (!isInList(conversation.deletedFor || [], req.user._id)) {
      conversation.deletedFor.push(req.user._id);
      await conversation.save();
    }

    res.json({
      success: true,
      message: "Chat hidden from your account."
    });
  } catch (error) {
    console.error("Hide chat:", error.message);

    res.status(500).json({
      message: "Could not hide chat."
    });
  }
});

// ========================================
// PATCH: UNHIDE CHAT FOR CURRENT USER
// ========================================

router.patch("/:requestId/unhide", async (req, res) => {
  try {
    const conversation = await getConversation(
      req.params.requestId,
      req.user
    );

    if (!conversation) {
      return res.status(404).json({
        message: "Conversation not found."
      });
    }

    if (isInList(conversation.chatDeletedFor || [], req.user._id)) {
      return res.status(400).json({
        message: "Restore the deleted chat before unhiding it."
      });
    }

    conversation.deletedFor = (conversation.deletedFor || []).filter(
      id => id.toString() !== req.user._id.toString()
    );

    await conversation.save();

    res.json({
      success: true,
      message: "Chat restored to your account."
    });
  } catch (error) {
    console.error("Unhide chat:", error.message);

    res.status(500).json({
      message: "Could not unhide chat."
    });
  }
});

// ========================================
// DELETE: DELETE CHAT FOR CURRENT USER ONLY
// ========================================

router.delete("/:requestId/chat", async (req, res) => {
  try {
    const conversation = await getConversation(
      req.params.requestId,
      req.user
    );

    if (!conversation) {
      return res.status(404).json({
        message: "Conversation not found."
      });
    }

    if (!isInList(conversation.chatDeletedFor || [], req.user._id)) {
      conversation.chatDeletedFor.push(req.user._id);

      // Remove hidden state because deleted chat has its own state.
      conversation.deletedFor = (conversation.deletedFor || []).filter(
        id => id.toString() !== req.user._id.toString()
      );

      await conversation.save();
    }

    res.json({
      success: true,
      message: "Chat deleted from your account only."
    });
  } catch (error) {
    console.error("Delete chat:", error.message);

    res.status(500).json({
      message: "Could not delete chat."
    });
  }
});

export default router;

