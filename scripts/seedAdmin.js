

// import dns from "node:dns";

// // Fix MongoDB Atlas DNS resolution
// dns.setServers(["8.8.8.8", "8.8.4.4"]);

// import dotenv from "dotenv";
// dotenv.config();

// import mongoose from "mongoose";
// import bcrypt from "bcryptjs";
// import User from "../src/models/User.js";

// if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) {
//   throw new Error("Set ADMIN_EMAIL and ADMIN_PASSWORD in .env");
// }

// await mongoose.connect(process.env.MONGODB_URI);

// const email = process.env.ADMIN_EMAIL.toLowerCase();

// const hash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 12);

// await User.findOneAndUpdate(
//   { email },
//   {
//     name: "Platform Admin",
//     email,
//     passwordHash: hash,
//     role: "admin"
//   },
//   { upsert: true, new: true }
// );

// console.log("Admin account created/updated:", email);

// await mongoose.disconnect();




import dns from "node:dns";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import User from "../src/models/User.js";

// ========================================
// LOAD ENVIRONMENT VARIABLES
// ========================================

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({
  path: path.resolve(__dirname, "../.env")
});

// ========================================
// CONFIGURE DNS
// ========================================

dns.setServers(["8.8.8.8", "8.8.4.4"]);

// ========================================
// CHECK ENVIRONMENT VARIABLES
// ========================================

const { MONGODB_URI, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;

if (!MONGODB_URI) {
  throw new Error("MONGODB_URI is missing from .env");
}

if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD are required.");
}

if (ADMIN_PASSWORD.length < 12) {
  throw new Error("Use an admin password of at least 12 characters.");
}

// ========================================
// CREATE OR UPDATE ADMIN
// ========================================

async function seedAdmin() {
  try {
    await mongoose.connect(MONGODB_URI);

    console.log("MongoDB connected.");

    const email = ADMIN_EMAIL.trim().toLowerCase();
    const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 12);

    await User.findOneAndUpdate(
      { email },
      {
        $set: {
          name: "Platform Admin",
          email,
          passwordHash,
          role: "admin"
        }
      },
      {
        upsert: true,
        new: true,
        runValidators: true,
        setDefaultsOnInsert: true
      }
    );

    console.log("Administrator account created or updated.");

  } catch (error) {
    console.error("Admin setup failed:", error.message);
    process.exitCode = 1;

  } finally {
    await mongoose.disconnect();
  }
}

seedAdmin();
