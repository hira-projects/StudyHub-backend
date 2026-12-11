

import multer from "multer";
import path from "node:path";

// ========================================
// FILE SIZE CONFIGURATION
// ========================================

const maxFileSizeMB = Number(
  process.env.MAX_FILE_SIZE_MB || 20
);

const max =
  Number.isFinite(maxFileSizeMB) && maxFileSizeMB > 0
    ? maxFileSizeMB * 1024 * 1024
    : 20 * 1024 * 1024;

// ========================================
// PDF FILE VALIDATION
// ========================================

const fileFilter = (_req, file, callback) => {
  const extension = path
    .extname(file.originalname)
    .toLowerCase();

  if (
    extension !== ".pdf" ||
    file.mimetype !== "application/pdf"
  ) {
    return callback(
      new Error("Only PDF files are allowed.")
    );
  }

  callback(null, true);
};

// ========================================
// MEMORY STORAGE FOR SUPABASE
// ========================================

export const paperUpload = multer({
  storage: multer.memoryStorage(),

  limits: {
    fileSize: max,
    files: 1,
    fields: 30,
    parts: 31
  },

  fileFilter
});

console.log("PDF upload configured for Supabase.");

console.log(
  "Maximum PDF upload size:",
  `${Math.round(max / (1024 * 1024))} MB`
);
