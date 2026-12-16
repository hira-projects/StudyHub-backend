

import mongoose from "mongoose";

const resourceRequestSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true
    },

    requestType: {
      type: String,
      enum: ["Bachelor", "Research"],
      required: true
    },

    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200
    },

    university: {
      type: String,
      required: true,
      trim: true
    },

    program: {
      type: String,
      required: true,
      trim: true
    },

    semester: {
      type: String,
      default: "",
      trim: true
    },

    subject: {
      type: String,
      required: true,
      trim: true
    },

    topic: {
      type: String,
      required: true,
      trim: true
    },

    requirements: {
      type: String,
      required: true,
      trim: true,
      maxlength: 10000
    },

    courseOutline: {
      type: String,
      default: "",
      trim: true
    },

    status: {
      type: String,
      enum: ["pending", "in-progress", "completed", "rejected"],
      default: "pending",
      index: true
    },

    publishedPaper: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Paper",
      default: null
    },

    // Delete request separately for each participant.
    deletedFor: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User"
      }
    ]
  },
  {
    timestamps: true
  }
);

resourceRequestSchema.index({
  student: 1,
  createdAt: -1
});

const ResourceRequest = mongoose.model(
  "ResourceRequest",
  resourceRequestSchema
);

export default ResourceRequest;
