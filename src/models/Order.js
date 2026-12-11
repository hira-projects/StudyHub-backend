import mongoose from "mongoose";
const orderSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  paper: { type: mongoose.Schema.Types.ObjectId, ref: "Paper", required: true },
  amount: { type: Number, required: true },
  currency: { type: String, default: "PKR" },
  method: { type: String, enum: ["Easypaisa"], required: true },
  transactionReference: { type: String, trim: true, maxlength: 120 },
  proofFile: { type: String, required: true, select: false },
  status: { type: String, enum: ["pending", "paid", "rejected"], default: "pending" },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  reviewedAt: Date,
  adminNote: String
}, { timestamps: true });
orderSchema.index({ student: 1, paper: 1, status: 1 });
export default mongoose.model("Order", orderSchema);
