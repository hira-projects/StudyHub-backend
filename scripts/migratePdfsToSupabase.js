
import dns from "node:dns";
import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";
import { fileURLToPath } from "node:url";

// Load environment variables before importing Supabase.
dotenv.config();
dns.setServers(["8.8.8.8", "8.8.4.4"]);
const { default: supabase } = await import("../src/utils/supabase.js");
const { default: Paper } = await import("../src/models/Paper.js");

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const privateDir = path.resolve(__dirname, "../private_uploads");
const bucket = "studyhub-pdfs";

async function migrate() {
  let mongoConnected = false;

  try {
    if (!process.env.MONGODB_URI) {
      throw new Error("MONGODB_URI is missing from .env");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    mongoConnected = true;

    console.log("MongoDB connected.");

    if (!fs.existsSync(privateDir)) {
      throw new Error("private_uploads folder not found.");
    }

    const files = fs.readdirSync(privateDir).filter((file) =>
      file.toLowerCase().endsWith(".pdf")
    );

    if (files.length !== 1) {
      throw new Error(`Expected exactly 1 PDF, found ${files.length}.`);
    }

    const localFile = files[0];
    const filePath = path.join(privateDir, localFile);
    const buffer = fs.readFileSync(filePath);

    if (buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
      throw new Error("The existing file is not a valid PDF.");
    }

    const paper = await Paper.findOne({ storageName: localFile })
      .select("+storageName");

    if (!paper) {
      throw new Error("No Paper record matches this PDF filename.");
    }

    const storagePath = `papers/${localFile}`;

    const { error: uploadError } = await supabase.storage
      .from(bucket)
      .upload(storagePath, buffer, {
        contentType: "application/pdf",
        upsert: false,
      });

    if (uploadError) {
      throw uploadError;
    }

    console.log("PDF uploaded to Supabase.");

    // Verify that the uploaded PDF can be downloaded.
    const { data, error: downloadError } = await supabase.storage
      .from(bucket)
      .download(storagePath);

    if (downloadError) {
      throw downloadError;
    }

    if (!data || data.size !== buffer.length) {
      throw new Error("Verification failed: file sizes do not match.");
    }

    // Update MongoDB only after successful upload and verification.
    paper.storageName = storagePath;
    await paper.save();

    console.log("MongoDB record updated successfully.");
    console.log("Migration completed successfully.");
    console.log("Original local PDF is preserved.");
  } catch (error) {
    console.error("Migration failed:", error.message);
    process.exitCode = 1;
  } finally {
    if (mongoConnected) {
      await mongoose.disconnect();
      console.log("MongoDB disconnected.");
    }
  }
}

migrate();
