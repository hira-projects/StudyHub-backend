
import { Router } from "express";
import mongoose from "mongoose";
import crypto from "node:crypto";

import Paper from "../models/Paper.js";
import PaperVersion from "../models/PaperVersion.js";
import Order from "../models/Order.js";

import { protect, adminOnly } from "../middleware/auth.js";

import { PDFDocument } from "pdf-lib";
import supabase from "../utils/supabase.js";

const router = Router();
const BUCKET = "studyhub-pdfs";

// ========================================
// HELPERS
// ========================================

const slugify = (value = "") =>
  value.toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 100);

function parseArray(value) {
  if (Array.isArray(value)) {
    return value.map(item => String(item).trim()).filter(Boolean);
  }

  if (typeof value === "string") {
    return value.split(",").map(item => item.trim()).filter(Boolean);
  }

  return [];
}

function parsePageNumber(value, defaultValue) {
  if (value === undefined || value === null || value === "") {
    return defaultValue;
  }

  const number = Number(value);
  return Number.isSafeInteger(number) ? number : NaN;
}

function validObjectId(id) {
  return mongoose.Types.ObjectId.isValid(id);
}

function sanitizeFilename(filename) {
  return (filename || "paper.pdf").replace(/[\\/"\r\n]/g, "_");
}

function validatePreviewPages(startPage, endPage, totalPages) {
  return (
    Number.isSafeInteger(startPage) &&
    Number.isSafeInteger(endPage) &&
    startPage >= 1 &&
    endPage >= startPage &&
    endPage <= totalPages
  );
}

function isValidPdfBuffer(buffer) {
  return (
    Buffer.isBuffer(buffer) &&
    buffer.length >= 5 &&
    buffer.subarray(0, 5).toString("ascii") === "%PDF-"
  );
}

function getChecksum(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

async function getPdfBuffer(storagePath) {
  if (
    !storagePath ||
    typeof storagePath !== "string" ||
    !storagePath.startsWith("papers/") ||
    storagePath.includes("..")
  ) {
    throw new Error("Invalid PDF storage path.");
  }

  const { data, error } = await supabase.storage
    .from(BUCKET)
    .download(storagePath);

  if (error || !data) {
    console.error("Supabase PDF error:", error?.message);
    throw new Error("PDF file could not be retrieved from storage.");
  }

  const buffer = Buffer.from(await data.arrayBuffer());

  if (!isValidPdfBuffer(buffer)) {
    throw new Error("Stored file is not a valid PDF.");
  }

  return buffer;
}

async function createSignedPdf(storagePath, options = {}) {
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(storagePath, 60, options);

  if (error || !data?.signedUrl) {
    throw new Error("Could not create secure PDF link.");
  }

  return data.signedUrl;
}

async function getVersion(paper, versionId) {
  if (versionId) {
    if (!validObjectId(versionId)) return null;

    return PaperVersion.findOne({
      _id: versionId,
      paper: paper._id,
    }).select("+storageName");
  }

  if (!paper.currentVersion) return null;

  return PaperVersion.findOne({
    _id: paper.currentVersion,
    paper: paper._id,
  }).select("+storageName");
}

// ========================================
// GET PUBLISHED PAPERS
// ========================================

router.get("/", async (req, res, next) => {
  try {
    const filter = {
      isPublished: true,
      isDeleted: { $ne: true },
    };

    if (req.query.category) filter.category = req.query.category;
    if (req.query.educationLevel) filter.educationLevel = req.query.educationLevel;
    if (req.query.paperType) filter.paperType = req.query.paperType;
    if (req.query.subject) filter.subject = req.query.subject;

    if (req.query.q) {
      filter.$text = { $search: req.query.q };
    }

    const papers = await Paper.find(filter)
      .select("-storageName -fileName")
      .sort({ createdAt: -1 });

    return res.json(papers);
  } catch (error) {
    next(error);
  }
});

// ========================================
// GET CATEGORIES
// ========================================

router.get("/categories", async (_req, res, next) => {
  try {
    const categories = await Paper.distinct("category", {
      isPublished: true,
      isDeleted: { $ne: true },
    });

    return res.json(categories);
  } catch (error) {
    next(error);
  }
});

// ========================================
// UPLOAD URL
// ========================================

router.post("/upload-url", protect, adminOnly, async (req, res, next) => {
  try {
    const { fileName, fileSize, contentType } = req.body || {};

    if (
      !fileName ||
      !String(fileName).toLowerCase().endsWith(".pdf") ||
      contentType !== "application/pdf"
    ) {
      return res.status(400).json({
        message: "Choose a valid PDF file.",
      });
    }

    if (
      !Number.isFinite(Number(fileSize)) ||
      Number(fileSize) <= 0 ||
      Number(fileSize) > 20 * 1024 * 1024
    ) {
      return res.status(400).json({
        message: "PDF must be 20 MB or smaller.",
      });
    }

    const storagePath = `papers/${crypto.randomUUID()}.pdf`;

    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUploadUrl(storagePath);

    if (error || !data?.token) {
      throw new Error("Could not prepare secure PDF upload.");
    }

    return res.json({
      storagePath,
      token: data.token,
    });
  } catch (error) {
    next(error);
  }
});

// ========================================
// CREATE NEW PAPER + FIRST VERSION
// ========================================

router.post("/", protect, adminOnly, async (req, res, next) => {
  try {
    const {
      title,
      description,
      category,
      educationLevel,
      className,
      program,
      boardUniversity,
      semester,
      paperType,
      examType,
      subject,
      year,
      price,
      language,
      tags,
      metaTitle,
      metaDescription,
      keywords,
      previewStartPage,
      previewEndPage,
      storageName,
      fileName,
      fileSize,
    } = req.body || {};

    const storagePath = String(storageName || "");

    if (!storagePath.startsWith("papers/") || storagePath.includes("..")) {
      return res.status(400).json({
        message: "Invalid uploaded PDF path.",
      });
    }

    if (
      !title?.trim() ||
      !category?.trim() ||
      !Number.isFinite(Number(price)) ||
      Number(price) < 0
    ) {
      return res.status(400).json({
        message: "Title, category and a valid price are required.",
      });
    }

    if (
      !Number.isFinite(Number(fileSize)) ||
      Number(fileSize) <= 0 ||
      Number(fileSize) > 20 * 1024 * 1024
    ) {
      return res.status(400).json({
        message: "PDF must be 20 MB or smaller.",
      });
    }

    const pdfBuffer = await getPdfBuffer(storagePath);
    const checksum = getChecksum(pdfBuffer);
    const pdf = await PDFDocument.load(pdfBuffer);
    const totalPages = pdf.getPageCount();

    const startPage = parsePageNumber(previewStartPage, 1);
    const endPage = parsePageNumber(previewEndPage, 1);

    if (!validatePreviewPages(startPage, endPage, totalPages)) {
      return res.status(400).json({
        message: `Preview pages must be between 1 and ${totalPages}.`,
      });
    }

    const numericYear = year ? Number(year) : undefined;

    if (year && (!Number.isSafeInteger(numericYear) || numericYear < 0)) {
      return res.status(400).json({
        message: "Enter a valid year.",
      });
    }

    const cleanFileName = sanitizeFilename(fileName || "paper.pdf");
    let requestedPrice;

if (price !== undefined && price !== "") {
  requestedPrice = Number(price);

  if (!Number.isFinite(requestedPrice) || requestedPrice < 0) {
    return res.status(400).json({
      message: "Enter a valid price.",
    });
  }
}

    const paper = await Paper.create({
      title: title.trim(),
      slug: `${slugify(title)}-${Date.now().toString(36)}`,
      description: description || "",
      category: category.trim(),
      educationLevel: educationLevel || "",
      className: className || "",
      program: program || "",
      boardUniversity: boardUniversity || "",
      semester: semester || "",
      paperType: paperType || "",
      examType: examType || "",
      subject: subject || "",
      year: numericYear,
      language: language || "English",
      tags: parseArray(tags),
      metaTitle: metaTitle || title,
      metaDescription: metaDescription || description || `${title} PDF`,
      keywords: parseArray(keywords),
      price: Number(price),
      previewStartPage: startPage,
      previewEndPage: endPage,
      fileName: cleanFileName,
      storageName: storagePath,
      fileSize: Number(fileSize),
      mimeType: "application/pdf",
      isDeleted: false,
    });

    try {
      const version = await PaperVersion.create({
        paper: paper._id,
        storageName: storagePath,
        fileName: cleanFileName,
        fileSize: Number(fileSize),
        checksum,
        versionNumber: 1,
        price: Number(price),
        currency: paper.currency || "PKR",
        previewStartPage: startPage,
        previewEndPage: endPage,
        isActive: true,
      });

      paper.currentVersion = version._id;
      await paper.save();
    } catch (versionError) {
      await Paper.findByIdAndDelete(paper._id);
      throw versionError;
    }

    return res.status(201).json({
      success: true,
      message: "Paper and first version uploaded successfully.",
      paper: await Paper.findById(paper._id).select("-storageName"),
    });
  } catch (error) {
    next(error);
  }
});

// ========================================
// UPLOAD A VERSION TO AN EXISTING PAPER
// POST /:id/versions
// ========================================

router.post("/:id/versions", protect, adminOnly, async (req, res, next) => {
  try {
    if (!validObjectId(req.params.id)) {
      return res.status(400).json({
        message: "Invalid paper ID.",
      });
    }

    const paper = await Paper.findById(req.params.id)
      .select("+storageName");

    if (!paper) {
      return res.status(404).json({
        message: "Paper not found.",
      });
    }

    const {
      storageName,
      fileName,
      fileSize,
      price,
      previewStartPage,
      previewEndPage,
    } = req.body || {};

    const storagePath = String(storageName || "");

    if (!storagePath.startsWith("papers/") || storagePath.includes("..")) {
      return res.status(400).json({
        message: "Invalid uploaded PDF path.",
      });
    }

    if (
      !Number.isFinite(Number(fileSize)) ||
      Number(fileSize) <= 0 ||
      Number(fileSize) > 20 * 1024 * 1024
    ) {
      return res.status(400).json({
        message: "PDF must be 20 MB or smaller.",
      });
    }

    const pdfBuffer = await getPdfBuffer(storagePath);
    const checksum = getChecksum(pdfBuffer);
    const pdf = await PDFDocument.load(pdfBuffer);
    const totalPages = pdf.getPageCount();

    const startPage = parsePageNumber(
      previewStartPage,
      paper.previewStartPage || 1
    );

    const endPage = parsePageNumber(
      previewEndPage,
      paper.previewEndPage || 1
    );

    if (!validatePreviewPages(startPage, endPage, totalPages)) {
      return res.status(400).json({
        message: `Preview pages must be between 1 and ${totalPages}.`,
      });
    }

    const cleanFileName = sanitizeFilename(fileName || "paper.pdf");

    const existingVersion = await PaperVersion.findOne({
      paper: paper._id,
      checksum,
    }).select("+storageName");

    // SAME PDF: REUSE EXISTING VERSION
if (existingVersion) {
  existingVersion.isActive = true;

  if (requestedPrice !== undefined) {
    existingVersion.price = requestedPrice;
  }

  await existingVersion.save();

  await PaperVersion.updateMany(
    {
      paper: paper._id,
      _id: { $ne: existingVersion._id },
    },
    { $set: { isActive: false } }
  );

  paper.currentVersion = existingVersion._id;
  paper.storageName = existingVersion.storageName;
  paper.fileName = existingVersion.fileName;
  paper.fileSize = existingVersion.fileSize;
  paper.price = existingVersion.price;
  paper.previewStartPage = existingVersion.previewStartPage;
  paper.previewEndPage = existingVersion.previewEndPage;
  paper.isDeleted = false;

  await paper.save();

  return res.json({
    success: true,
    reused: true,
    message: "This exact PDF already exists. Previous version has been restored.",
    version: {
      _id: existingVersion._id,
      versionNumber: existingVersion.versionNumber,
      fileName: existingVersion.fileName,
    },
  });
}
    // DIFFERENT PDF: CREATE NEW VERSION
    const lastVersion = await PaperVersion.findOne({
      paper: paper._id,
    }).sort({ versionNumber: -1 });

    const nextVersionNumber = (lastVersion?.versionNumber || 0) + 1;

     const versionPrice = requestedPrice ?? paper.price;

    const version = await PaperVersion.create({
      paper: paper._id,
      storageName: storagePath,
      fileName: cleanFileName,
      fileSize: Number(fileSize),
      checksum,
      versionNumber: nextVersionNumber,
      price: versionPrice,
      currency: paper.currency || "PKR",
      previewStartPage: startPage,
      previewEndPage: endPage,
      isActive: true,
    });

    await PaperVersion.updateMany(
      {
        paper: paper._id,
        _id: { $ne: version._id },
      },
      { $set: { isActive: false } }
    );

    paper.currentVersion = version._id;
    paper.storageName = storagePath;
    paper.fileName = cleanFileName;
    paper.fileSize = Number(fileSize);
    paper.price = versionPrice;
    paper.previewStartPage = startPage;
    paper.previewEndPage = endPage;
    paper.isDeleted = false;

    await paper.save();

    return res.status(201).json({
      success: true,
      reused: false,
      message: `New PDF version ${nextVersionNumber} uploaded successfully.`,
      version: {
        _id: version._id,
        versionNumber: version.versionNumber,
        fileName: version.fileName,
      },
    });
  } catch (error) {
    next(error);
  }
});

// ========================================
// MIGRATE EXISTING PAPERS AND ORDERS
// RUN ONCE AFTER DEPLOYMENT
// ========================================

router.post(
  "/migrate-versions",
  protect,
  adminOnly,
  async (_req, res, next) => {
    try {
      const papers = await Paper.find({})
        .select("+storageName");

      let migratedPapers = 0;
      let linkedOrders = 0;
      let alreadyMigrated = 0;

      for (const paper of papers) {
        let version = null;

        if (paper.currentVersion) {
          version = await PaperVersion.findById(paper.currentVersion)
            .select("+storageName");
        }

        if (!version) {
          if (!paper.storageName) {
            continue;
          }

          const buffer = await getPdfBuffer(paper.storageName);
          const checksum = getChecksum(buffer);

          version = await PaperVersion.findOne({
            paper: paper._id,
            checksum,
          }).select("+storageName");

          if (!version) {
            const lastVersion = await PaperVersion.findOne({
              paper: paper._id,
            }).sort({ versionNumber: -1 });

            version = await PaperVersion.create({
              paper: paper._id,
              storageName: paper.storageName,
              fileName: paper.fileName || "paper.pdf",
              fileSize: paper.fileSize || buffer.length,
              checksum,
              versionNumber: (lastVersion?.versionNumber || 0) + 1,
              price: paper.price || 0,
              currency: paper.currency || "PKR",
              previewStartPage: paper.previewStartPage || 1,
              previewEndPage: paper.previewEndPage || 1,
              isActive: true,
            });
          }

          paper.currentVersion = version._id;
          await paper.save();
          migratedPapers++;
        } else {
          alreadyMigrated++;
        }

        const result = await Order.updateMany(
          {
            paper: paper._id,
            paperVersion: null,
          },
          {
            $set: {
              paperVersion: version._id,
            },
          }
        );

        linkedOrders += result.modifiedCount || 0;
      }

      return res.json({
        success: true,
        message: "Version migration completed.",
        migratedPapers,
        alreadyMigrated,
        linkedOrders,
      });
    } catch (error) {
      next(error);
    }
  }
);

// ========================================
// EDIT PAPER METADATA
// ========================================

router.patch("/:id", protect, adminOnly, async (req, res, next) => {
  try {
    if (!validObjectId(req.params.id)) {
      return res.status(400).json({
        message: "Invalid paper ID.",
      });
    }

    const allowed = [
      "title",
      "description",
      "category",
      "educationLevel",
      "className",
      "program",
      "boardUniversity",
      "semester",
      "paperType",
      "examType",
      "subject",
      "year",
      "language",
      "tags",
      "metaTitle",
      "metaDescription",
      "keywords",
      "price",
      "isPublished",
    ];

    const update = Object.fromEntries(
      Object.entries(req.body || {}).filter(([key]) => allowed.includes(key))
    );

    for (const field of ["tags", "keywords"]) {
      if (update[field] !== undefined) {
        update[field] = parseArray(update[field]);
      }
    }

    if (update.price !== undefined) {
      update.price = Number(update.price);

      if (!Number.isFinite(update.price) || update.price < 0) {
        return res.status(400).json({
          message: "Enter a valid price.",
        });
      }
    }

    if (update.year !== undefined && update.year !== "") {
      update.year = Number(update.year);

      if (!Number.isSafeInteger(update.year) || update.year < 0) {
        return res.status(400).json({
          message: "Enter a valid year.",
        });
      }
    }

    if (update.year === "") {
      update.year = null;
    }

    if (update.title !== undefined) {
      const cleanTitle = String(update.title).trim();

      if (!cleanTitle) {
        return res.status(400).json({
          message: "Title cannot be empty.",
        });
      }

      update.title = cleanTitle;
      update.slug = `${slugify(cleanTitle)}-${Date.now().toString(36)}`;
    }

    if (Object.keys(update).length === 0) {
      return res.status(400).json({
        message: "No valid fields supplied for update.",
      });
    }

    const paper = await Paper.findByIdAndUpdate(
      req.params.id,
      update,
      {
        new: true,
        runValidators: true,
      }
    ).select("-storageName");

    if (!paper) {
      return res.status(404).json({
        message: "Paper not found.",
      });
    }

    return res.json(paper);
  } catch (error) {
    next(error);
  }
});

// ========================================
// RESTORE PAPER
// ========================================

router.patch("/:id/restore", protect, adminOnly, async (req, res, next) => {
  try {
    if (!validObjectId(req.params.id)) {
      return res.status(400).json({
        message: "Invalid paper ID.",
      });
    }

    const paper = await Paper.findById(req.params.id);

    if (!paper) {
      return res.status(404).json({
        message: "Paper not found.",
      });
    }

    paper.isDeleted = false;
    paper.isPublished = true;

    await paper.save();

    return res.json({
      success: true,
      message: "Paper restored successfully.",
    });
  } catch (error) {
    next(error);
  }
});

// ========================================
// SOFT DELETE PAPER
// PDF FILES AND ORDERS ARE PRESERVED
// ========================================

router.delete("/:id", protect, adminOnly, async (req, res, next) => {
  try {
    if (!validObjectId(req.params.id)) {
      return res.status(400).json({
        message: "Invalid paper ID.",
      });
    }

    const paper = await Paper.findById(req.params.id);

    if (!paper) {
      return res.status(404).json({
        message: "Paper not found.",
      });
    }

    paper.isDeleted = true;
    paper.isPublished = false;

    await paper.save();

    return res.json({
      success: true,
      message: "Paper removed from public library. All purchase records and PDF versions have been preserved.",
    });
  } catch (error) {
    next(error);
  }
});

// ========================================
// PREVIEW PAPER
// UNPAID: SELECTED CHAPTER ONLY
// PAID: EXACT PURCHASED VERSION
// ADMIN: CURRENT VERSION
// ========================================

router.get("/:id/preview", protect, async (req, res, next) => {
  try {
    if (!validObjectId(req.params.id)) {
      return res.status(400).json({
        message: "Invalid paper ID.",
      });
    }

    const paper = await Paper.findById(req.params.id)
      .select("+storageName");

    if (!paper) {
      return res.status(404).json({
        message: "Paper not found.",
      });
    }

    const isAdmin = req.user.role === "admin";

    let version = null;

    if (isAdmin) {
      version = await getVersion(paper);
    } else {
      let paidOrderQuery = {
        student: req.user._id,
        paper: paper._id,
        status: "paid",
      };

      if (req.query.versionId) {
        if (!validObjectId(req.query.versionId)) {
          return res.status(400).json({
            message: "Invalid version ID.",
          });
        }

        paidOrderQuery.paperVersion = req.query.versionId;
      }

      const paidOrder = await Order.findOne(paidOrderQuery)
        .sort({ createdAt: -1 });

      if (paidOrder?.paperVersion) {
        version = await getVersion(paper, paidOrder.paperVersion);
      }
    }

    res.setHeader(
      "Cache-Control",
      "private, no-store, no-cache, must-revalidate"
    );

    // PAID STUDENT OR ADMIN: FULL PURCHASED/CURRENT VERSION
    if (version) {
      const url = await createSignedPdf(version.storageName);

      return res.json({
        previewMode: "full",
        versionId: version._id,
        versionNumber: version.versionNumber,
        url,
      });
    }

    // UNPAID USERS CANNOT ACCESS DELETED OR UNPUBLISHED PAPERS
    if (!paper.isPublished || paper.isDeleted) {
      return res.status(404).json({
        message: "Paper not found or unavailable.",
      });
    }

    const currentVersion = await getVersion(paper);

    if (!currentVersion) {
      return res.status(409).json({
        message: "Paper version is not available yet.",
      });
    }

    const originalBuffer = await getPdfBuffer(currentVersion.storageName);
    const originalPdf = await PDFDocument.load(originalBuffer);
    const totalPages = originalPdf.getPageCount();

    const startPage = Number(currentVersion.previewStartPage ?? 1);
    const endPage = Number(currentVersion.previewEndPage ?? 1);

    if (!validatePreviewPages(startPage, endPage, totalPages)) {
      return res.status(500).json({
        message: "Invalid preview page settings. Please contact the administrator.",
      });
    }

    const previewPdf = await PDFDocument.create();

    const pageIndexes = Array.from(
      { length: endPage - startPage + 1 },
      (_, index) => startPage - 1 + index
    );

    const copiedPages = await previewPdf.copyPages(
      originalPdf,
      pageIndexes
    );

    copiedPages.forEach(page => previewPdf.addPage(page));

    const previewBuffer = Buffer.from(await previewPdf.save());

    const previewPath = `previews/${paper._id}/${req.user._id}.pdf`;

    const { error: uploadError } = await supabase.storage
      .from(BUCKET)
      .upload(previewPath, previewBuffer, {
        contentType: "application/pdf",
        upsert: true,
      });

    if (uploadError) {
      throw new Error("Could not prepare the private preview PDF.");
    }

    const url = await createSignedPdf(previewPath);

    return res.json({
      previewMode: "chapter-only",
      url,
    });
  } catch (error) {
    next(error);
  }
});

// ========================================
// DOWNLOAD PAPER
// PAID STUDENTS: EXACT PURCHASED VERSION
// ADMIN: CURRENT VERSION
// ========================================

router.get("/:id/download", protect, async (req, res, next) => {
  try {
    if (!validObjectId(req.params.id)) {
      return res.status(400).json({
        message: "Invalid paper ID.",
      });
    }

    const paper = await Paper.findById(req.params.id)
      .select("+storageName");

    if (!paper) {
      return res.status(404).json({
        message: "Paper not found.",
      });
    }

    let version = null;

    if (req.user.role === "admin") {
      version = await getVersion(paper);
    } else {
      const query = {
        student: req.user._id,
        paper: paper._id,
        status: "paid",
      };

      if (req.query.versionId) {
        if (!validObjectId(req.query.versionId)) {
          return res.status(400).json({
            message: "Invalid version ID.",
          });
        }

        query.paperVersion = req.query.versionId;
      }

      const paidOrder = await Order.findOne(query)
        .sort({ createdAt: -1 });

      if (paidOrder?.paperVersion) {
        version = await getVersion(paper, paidOrder.paperVersion);
      }
    }

    if (!version) {
      return res.status(403).json({
        message: "You must purchase this PDF version before downloading.",
      });
    }

    const url = await createSignedPdf(version.storageName, {
      download: sanitizeFilename(version.fileName),
    });

    return res.redirect(302, url);
  } catch (error) {
    next(error);
  }
});

export default router;

