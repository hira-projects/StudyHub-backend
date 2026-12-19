import dns from "node:dns";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";

dotenv.config({ path: path.join(path.dirname(fileURLToPath(import.meta.url)), ".env") });
dns.setServers(["8.8.8.8", "8.8.4.4"]);
// const [
//   { default: authRoutes }, { default: paperRoutes },
//   { default: orderRoutes }, { default: adminRoutes }
// ] = await Promise.all([
//   import("./src/routes/auth.js"), import("./src/routes/papers.js"),
//   import("./src/routes/orders.js"), import("./src/routes/admin.js")
// ]);
// const [
//   { default: authRoutes },
//   { default: paperRoutes },
//   { default: orderRoutes },
//   { default: adminRoutes },
//   { default: resourceRequestRoutes }
// ] = await Promise.all([
//   import("./src/routes/auth.js"),
//   import("./src/routes/papers.js"),
//   import("./src/routes/orders.js"),
//   import("./src/routes/admin.js"),
//   import("./src/routes/resourceRequests.js")
// ]);
const [
  { default: authRoutes },
  { default: paperRoutes },
  { default: orderRoutes },
  { default: adminRoutes },
  { default: resourceRequestRoutes },
  { default: messageRoutes }
] = await Promise.all([
  import("./src/routes/auth.js"),
  import("./src/routes/papers.js"),
  import("./src/routes/orders.js"),
  import("./src/routes/admin.js"),
  import("./src/routes/resourceRequests.js"),
  import("./src/routes/messages.js")
]);
const app = express();
const origins = (process.env.FRONTEND_URL || "")
  .split(",").map(v => v.trim().replace(/\/$/, "")).filter(Boolean);
const allowed = new Set(["http://localhost:5173", "http://127.0.0.1:5173", ...origins]);
app.use(cors({
  origin(origin, cb) { if (!origin || allowed.has(origin)) return cb(null, true); return cb(new Error("Not allowed by CORS")); },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "Range"],
  exposedHeaders: ["Content-Length", "Content-Range", "Accept-Ranges", "Content-Disposition", "X-Paper-Preview"],
  credentials: true, optionsSuccessStatus: 204
}));
app.options(/.*/, cors());
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use("/api", rateLimit({ windowMs: 15 * 60 * 1000, limit: 250, standardHeaders: "draft-8", legacyHeaders: false }));

// Additional protection for authentication endpoints

app.use(
  "/api/auth/register",
  rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 30,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      success: false,
      message: "Too many registration attempts. Please try again later."
    }
  })
);

app.use(
  "/api/auth/verify-code",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      success: false,
      message: "Too many verification attempts. Please try again later."
    }
  })
);

app.use(
  "/api/auth/resend-verification",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 3,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      success: false,
      message: "Too many verification code requests. Please try again later."
    }
  })
);

app.use(
  "/api/auth/login",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      success: false,
      message: "Too many login attempts. Please try again later."
    }
  })
);


let connectionPromise;
async function connectDatabase(_req, res, next) {
  try {
    if (mongoose.connection.readyState === 1) return next();
    if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is missing.");
    if (!connectionPromise) {
      connectionPromise = mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 })
        .catch(error => { connectionPromise = null; throw error; });
    }
    await connectionPromise;
    next();
  } catch (error) {
    console.error("Database connection error:", error.message);
    res.status(503).json({ message: "Database is temporarily unavailable." });
  }
}
app.get("/", (_req, res) => res.status(200).send("StudyHub API is running."));
app.get("/api/health", connectDatabase, async (_req, res) => res.json({ status: "ok", database: mongoose.connection.readyState === 1 ? "connected" : "disconnected" }));
app.use("/api", connectDatabase);
// app.use("/api/auth", authRoutes);
// app.use("/api/papers", paperRoutes);
// app.use("/api/orders", orderRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/papers", paperRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/resource-requests", resourceRequestRoutes);
app.use("/api/messages", messageRoutes);
// app.use("/api/admin", adminRoutes);
app.use("/api", (_req, res) => res.status(404).json({ message: "API endpoint not found" }));
app.use((err, _req, res, _next) => {
  console.error("API error:", err.message);
  if (!res.headersSent) res.status(err.status || 500).json({ message: err.message || "Internal server error" });
});

export default app;

if (process.env.NODE_ENV !== "production" && process.env.VERCEL !== "1") {
  const port = Number(process.env.PORT) || 5000;
  app.listen(port, () => console.log(`StudyHub API listening on ${port}`));
}
