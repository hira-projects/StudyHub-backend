import { Router } from "express";
import crypto from "node:crypto";
import Order from "../models/Order.js";
import Paper from "../models/Paper.js";
import { protect } from "../middleware/auth.js";
import supabase from "../utils/supabase.js";
const router = Router();
const BUCKET = "studyhub-pdfs";

router.post("/proof-upload-url", protect, async (req, res, next) => {
  try {
    const { fileName, fileSize, contentType } = req.body || {};
    if (!fileName || !/^image\/(png|jpeg|webp)$/.test(contentType || ""))
      return res.status(400).json({ message: "Upload a JPG, PNG or WEBP payment screenshot." });
    if (!Number.isFinite(Number(fileSize)) || Number(fileSize) <= 0 || Number(fileSize) > 5 * 1024 * 1024)
      return res.status(400).json({ message: "Payment screenshot must be 5 MB or smaller." });
    const proofPath = `payment-proofs/${req.user._id}/${crypto.randomUUID()}`;
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(proofPath);
    if (error) throw new Error("Could not prepare secure screenshot upload.");
    res.json({ proofPath, token: data.token });
  } catch (error) { next(error); }
});

router.post("/", protect, async (req, res, next) => {
  try {
    const { paperId, method = "Easypaisa", proofFile, transactionReference = "" } = req.body || {};
    if (method !== "Easypaisa") return res.status(400).json({ message: "Choose Easypaisa." });
    if (typeof proofFile !== "string" || !proofFile.startsWith(`payment-proofs/${req.user._id}/`) || proofFile.includes(".."))
      return res.status(400).json({ message: "Payment screenshot is required." });
    const paper = await Paper.findOne({ _id: paperId, isPublished: true });
    if (!paper) return res.status(404).json({ message: "Paper not found." });
    if (await Order.exists({ student: req.user._id, paper: paper._id, status: "paid" }))
      return res.status(409).json({ message: "You already own this paper." });
    if (await Order.exists({ student: req.user._id, paper: paper._id, status: "pending" }))
      return res.status(409).json({ message: "You already have a payment awaiting review." });
    const order = await Order.create({ student: req.user._id, paper: paper._id, amount: paper.price,
      method, transactionReference: String(transactionReference).trim().slice(0, 120), proofFile });
    res.status(201).json(order);
  } catch (error) { next(error); }
});
router.get("/mine", protect, async (req, res, next) => {
  try { res.json(await Order.find({ student: req.user._id }).populate("paper", "title category price slug").sort({ createdAt: -1 })); }
  catch (error) { next(error); }
});
export default router;
