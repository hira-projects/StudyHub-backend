

import mongoose from "mongoose";

const paperSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
    },

    slug: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },

    description: {
      type: String,
      default: "",
      trim: true,
    },

    category: {
      type: String,
      required: true,
      trim: true,
    },

    educationLevel: {
      type: String,
      default: "",
      trim: true,
    },

    className: {
      type: String,
      default: "",
      trim: true,
    },

    program: {
      type: String,
      default: "",
      trim: true,
    },

    boardUniversity: {
      type: String,
      default: "",
      trim: true,
    },

    semester: {
      type: String,
      default: "",
      trim: true,
    },

    paperType: {
      type: String,
      default: "",
      trim: true,
    },

    examType: {
      type: String,
      default: "",
      trim: true,
    },

    subject: {
      type: String,
      required: true,
      trim: true,
    },

    year: {
      type: Number,
      default: null,
    },

    language: {
      type: String,
      default: "English",
      trim: true,
    },

    tags: {
      type: [String],
      default: [],
    },

    metaTitle: {
      type: String,
      default: "",
      trim: true,
    },

    metaDescription: {
      type: String,
      default: "",
      trim: true,
    },

    keywords: {
      type: [String],
      default: [],
    },

    price: {
      type: Number,
      required: true,
      min: 0,
    },

    currency: {
      type: String,
      default: "PKR",
      trim: true,
    },

    fileName: {
      type: String,
      required: true,
    },

    storageName: {
      type: String,
      required: true,
      select: false,
    },

    mimeType: {
      type: String,
      default: "application/pdf",
    },

    fileSize: {
      type: Number,
      default: 0,
    },

    // First page of the free chapter preview
    previewStartPage: {
      type: Number,
      default: 1,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "Preview start page must be a whole number.",
      },
    },

    // Last page of the free chapter preview
    previewEndPage: {
      type: Number,
      default: 1,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "Preview end page must be a whole number.",
      },
    },

    isPublished: {
      type: Boolean,
      default: false,
    },
    isDeleted: {
  type: Boolean,
  default: false,
},

currentVersion: {
  type: mongoose.Schema.Types.ObjectId,
  ref: "PaperVersion",
  default: null,
},
  },
  {
    timestamps: true,
  }
  
);


// Ensure the preview end page is not before the preview start page.
paperSchema.pre("validate", function (next) {
  if (
    this.previewStartPage != null &&
    this.previewEndPage != null &&
    this.previewEndPage < this.previewStartPage
  ) {
    this.invalidate(
      "previewEndPage",
      "Preview end page cannot be before preview start page."
    );
  }

  next();
});

// Text search index
paperSchema.index({
  title: "text",
  description: "text",
  subject: "text",
  tags: "text",
});

const Paper = mongoose.model("Paper", paperSchema);

export default Paper;
