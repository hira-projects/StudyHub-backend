

import { Router } from "express";
import mongoose from "mongoose";
import crypto from "node:crypto";
import path from "node:path";

import Paper from "../models/Paper.js";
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
  value
    .toLowerCase()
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

  if (error) {
    console.error("Supabase PDF download error:", error.message);
    throw new Error("PDF file could not be retrieved from storage.");
  }

  if (!data) {
    throw new Error("PDF file not found in storage.");
  }

  const buffer = Buffer.from(await data.arrayBuffer());

  if (!isValidPdfBuffer(buffer)) {
    throw new Error("Stored file is not a valid PDF.");
  }

  return buffer;
}

async function removeSupabasePdf(storagePath) {
  if (!storagePath || !storagePath.startsWith("papers/")) {
    return;
  }

  const { error } = await supabase.storage
    .from(BUCKET)
    .remove([storagePath]);

  if (error) {
    console.error("Supabase PDF deletion error:", error.message);
    throw new Error("Could not delete PDF from storage.");
  }
}

function parseByteRange(range, fileSize) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());

  if (!match || (!match[1] && !match[2])) {
    return null;
  }

  let start;
  let end;

  if (!match[1]) {
    const suffixLength = Number(match[2]);

    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
      return null;
    }

    start = Math.max(fileSize - suffixLength, 0);
    end = fileSize - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : fileSize - 1;
  }

  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    start >= fileSize ||
    end < start
  ) {
    return null;
  }

  return {
    start,
    end: Math.min(end, fileSize - 1),
  };
}

// ========================================
// GET PUBLISHED PAPERS
// ========================================

router.get("/", async (req, res, next) => {
  try {
    const filter = { isPublished: true };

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
    const categories = await Paper.distinct(
      "category",
      { isPublished: true }
    );

    return res.json(categories);
  } catch (error) {
    next(error);
  }
});

// ========================================
// DIRECT SUPABASE UPLOAD (Vercel request limit safe)
// ========================================
router.post("/upload-url", protect, adminOnly, async (req, res, next) => {
  try {
    const { fileName, fileSize, contentType } = req.body || {};
    if (!fileName || !String(fileName).toLowerCase().endsWith(".pdf") || contentType !== "application/pdf")
      return res.status(400).json({ message: "Choose a valid PDF file." });
    if (!Number.isFinite(Number(fileSize)) || Number(fileSize) <= 0 || Number(fileSize) > 20 * 1024 * 1024)
      return res.status(400).json({ message: "PDF must be 20 MB or smaller." });
    const storagePath = `papers/${crypto.randomUUID()}.pdf`;
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(storagePath);
    if (error) throw new Error("Could not prepare secure PDF upload.");
    res.json({ storagePath, token: data.token });
  } catch (error) { next(error); }
});

router.post("/", protect, adminOnly, async (req, res, next) => {
  let storagePath;
  try {
    const {
      title, description, category, educationLevel, className, program,
      boardUniversity, semester, paperType, examType, subject, year, price,
      language, tags, metaTitle, metaDescription, keywords,
      previewStartPage, previewEndPage, storageName, fileName, fileSize
    } = req.body || {};
    storagePath = String(storageName || "");
    if (!storagePath.startsWith("papers/") || storagePath.includes(".."))
      return res.status(400).json({ message: "Invalid uploaded PDF path." });
    if (!title?.trim() || !category?.trim() || !Number.isFinite(Number(price)) || Number(price) < 0)
      return res.status(400).json({ message: "Title, category and a valid price are required." });
    if (!Number.isFinite(Number(fileSize)) || Number(fileSize) <= 0 || Number(fileSize) > 20 * 1024 * 1024)
      return res.status(400).json({ message: "PDF must be 20 MB or smaller." });
    const pdfBuffer = await getPdfBuffer(storagePath);
    const pdf = await PDFDocument.load(pdfBuffer);
    const totalPages = pdf.getPageCount();
    const startPage = parsePageNumber(previewStartPage, 1);
    const endPage = parsePageNumber(previewEndPage, 1);
    if (!validatePreviewPages(startPage, endPage, totalPages))
      return res.status(400).json({ message: `Preview pages must be between 1 and ${totalPages}.` });
    const numericYear = year ? Number(year) : undefined;
    if (year && (!Number.isSafeInteger(numericYear) || numericYear < 0))
      return res.status(400).json({ message: "Enter a valid year." });
    const paper = await Paper.create({
      title: title.trim(), slug: `${slugify(title)}-${Date.now().toString(36)}`,
      description: description || "", category: category.trim(), educationLevel: educationLevel || "",
      className: className || "", program: program || "", boardUniversity: boardUniversity || "",
      semester: semester || "", paperType: paperType || "", examType: examType || "", subject: subject || "",
      year: numericYear, language: language || "English", tags: parseArray(tags),
      metaTitle: metaTitle || title, metaDescription: metaDescription || description || `${title} PDF`,
      keywords: parseArray(keywords), price: Number(price), previewStartPage: startPage, previewEndPage: endPage,
      fileName: sanitizeFilename(fileName || "paper.pdf"), storageName: storagePath,
      fileSize: Number(fileSize), mimeType: "application/pdf"
    });
    res.status(201).json(paper);
  } catch (error) { next(error); }
});

// ========================================
// EDIT PAPER
// ADMIN ONLY
// ========================================

router.patch(
  "/:id",
  protect,
  adminOnly,
  async (req, res, next) => {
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
        "previewStartPage",
        "previewEndPage",
        "isPublished",
      ];

      const update = Object.fromEntries(
        Object.entries(req.body).filter(([key]) => allowed.includes(key))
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

      if (
        update.previewStartPage !== undefined ||
        update.previewEndPage !== undefined
      ) {
        const currentPaper = await Paper.findById(req.params.id)
          .select("+storageName");

        if (!currentPaper) {
          return res.status(404).json({
            message: "Paper not found.",
          });
        }

        const buffer = await getPdfBuffer(currentPaper.storageName);
        const pdf = await PDFDocument.load(buffer);
        const totalPages = pdf.getPageCount();

        const startPage = parsePageNumber(
          update.previewStartPage,
          currentPaper.previewStartPage ?? 1
        );

        const endPage = parsePageNumber(
          update.previewEndPage,
          currentPaper.previewEndPage ?? 1
        );

        if (!validatePreviewPages(startPage, endPage, totalPages)) {
          return res.status(400).json({
            message: `Invalid preview page settings. PDF contains ${totalPages} pages.`,
          });
        }

        update.previewStartPage = startPage;
        update.previewEndPage = endPage;
      }

      if (Object.keys(update).length === 0) {
        return res.status(400).json({
          message: "No valid fields supplied for update.",
        });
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
  }
);

// ========================================
// DELETE PAPER
// ADMIN ONLY
// ========================================

router.delete(
  "/:id",
  protect,
  adminOnly,
  async (req, res, next) => {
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

      const hasPaidOrders = await Order.exists({
        paper: paper._id,
        status: "paid",
      });

      if (hasPaidOrders) {
        return res.status(409).json({
          message: "This paper has completed purchases. Unpublish it instead of deleting it.",
        });
      }

      await removeSupabasePdf(paper.storageName);
      await paper.deleteOne();

      return res.json({
        message: "Paper deleted successfully.",
      });
    } catch (error) {
      next(error);
    }
  }
);

// ========================================
// PREVIEW PAPER
// UNPAID: SELECTED CHAPTER ONLY
// PAID / ADMIN: COMPLETE PDF
// ========================================

router.get(
  "/:id/preview",
  protect,
  async (req, res, next) => {
    try {
      if (!validObjectId(req.params.id)) {
        return res.status(400).json({
          message: "Invalid paper ID.",
        });
      }

      const paper = await Paper.findById(req.params.id)
        .select("+storageName");

      if (!paper || !paper.isPublished) {
        return res.status(404).json({
          message: "Paper not found or unavailable.",
        });
      }

      const isAdmin = req.user.role === "admin";

      const hasPaid = isAdmin || Boolean(
        await Order.exists({
          student: req.user._id,
          paper: paper._id,
          status: "paid",
        })
      );

      res.setHeader("Cache-Control", "private, no-store, no-cache, must-revalidate");

      // UNPAID: ONLY SELECTED PREVIEW PAGES

      if (!hasPaid) {
        const originalBuffer = await getPdfBuffer(paper.storageName);
        const originalPdf = await PDFDocument.load(originalBuffer);
        const totalPages = originalPdf.getPageCount();

        const startPage = Number(paper.previewStartPage ?? 1);
        const endPage = Number(paper.previewEndPage ?? 1);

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

        // Store the small, user-specific preview privately and return a short-lived URL.
        // This keeps even large scanned previews outside Vercel's response-size limit.
        const previewPath = `previews/${paper._id}/${req.user._id}.pdf`;
        const { error: previewUploadError } = await supabase.storage.from(BUCKET).upload(previewPath, previewBuffer, {
          contentType: "application/pdf", upsert: true
        });
        if (previewUploadError) throw new Error("Could not prepare the private preview PDF.");
        const { data: previewSigned, error: previewSignedError } = await supabase.storage.from(BUCKET).createSignedUrl(previewPath, 60);
        if (previewSignedError || !previewSigned?.signedUrl) throw new Error("Could not create the secure preview link.");
        return res.json({ previewMode: "chapter-only", url: previewSigned.signedUrl });
      }

      // Paid/admin: redirect to a short-lived private Supabase URL.
      const { data: signed, error: signedError } = await supabase.storage
        .from(BUCKET).createSignedUrl(paper.storageName, 60, { download: false });
      if (signedError || !signed?.signedUrl) throw new Error("Could not create secure PDF link.");
      res.setHeader("Cache-Control", "private, no-store");
      return res.json({ previewMode: "full", url: signed.signedUrl });
    } catch (error) {
      next(error);
    }
  }
);

// ========================================
// DOWNLOAD PAPER
// PAID STUDENTS OR ADMIN ONLY
// ========================================

router.get(
  "/:id/download",
  protect,
  async (req, res, next) => {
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

      const hasPaid = isAdmin || Boolean(
        await Order.exists({
          student: req.user._id,
          paper: paper._id,
          status: "paid",
        })
      );

      if (!hasPaid) {
        return res.status(403).json({
          message: "Purchase this paper before downloading.",
        });
      }

      const { data: signed, error: signedError } = await supabase.storage
        .from(BUCKET).createSignedUrl(paper.storageName, 60, { download: sanitizeFilename(paper.fileName) });
      if (signedError || !signed?.signedUrl) throw new Error("Could not create secure download link.");
      return res.redirect(302, signed.signedUrl);
    } catch (error) {
      next(error);
    }
  }
);

export default router;
