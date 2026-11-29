// src/db/models/WalletHistory.js
import { mongoose } from "../connection.js";

const WalletHistorySchema = new mongoose.Schema(
  {
    balance: { type: Number, required: true }, // balance after transaction
    amount: { type: Number, required: true }, // transaction amount (bet debit or winning credit)
    lastBalance: { type: Number, required: true },
    userId: { type: String, index: true },
    name: { type: String },
    transactionId: { type: String, index: true },
    gameName: { type: String }, // CURRENT_GAME
    settlementId: { type: String }, // use transactionId as settlementId for linkage
    providerName: { type: String, default: "Color RTP Game" },
    transactionType: { type: String, enum: ["DR", "CR"], required: true },
    clientName: { type: String, default: "FAIRBETS" },
    action: { type: String, enum: ["Place Bet", "Settled"], required: true },
    type: { type: String, default: "game" },
    pattern: { type: String },
    description: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: { createdAt: "createdOn", updatedAt: "updatedOn" } }
);

WalletHistorySchema.index({ userId: 1, createdOn: -1 });

export const WalletHistory =
  mongoose.models.WalletHistory ||
  mongoose.model("WalletHistory", WalletHistorySchema);

