
import mongoose from "mongoose";

const paperVersionSchema = new mongoose.Schema(
  {
    paper: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Paper",
      required: true,
      index: true,
    },

    storageName: {
      type: String,
      required: true,
      select: false,
    },

    fileName: {
      type: String,
      required: true,
    },

    fileSize: {
      type: Number,
      default: 0,
    },

    // SHA-256 hash of the actual PDF file
    checksum: {
      type: String,
      required: true,
    },

    versionNumber: {
      type: Number,
      required: true,
      min: 1,
    },

    price: {
      type: Number,
      required: true,
      min: 0,
    },

    currency: {
      type: String,
      default: "PKR",
    },

    previewStartPage: {
      type: Number,
      default: 1,
    },

    previewEndPage: {
      type: Number,
      default: 1,
    },

    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

paperVersionSchema.index(
  { paper: 1, versionNumber: 1 },
  { unique: true }
);

paperVersionSchema.index({ paper: 1, checksum: 1 });

export default mongoose.model("PaperVersion", paperVersionSchema);
