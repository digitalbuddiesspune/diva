// src/db/models/Bet.js
import { mongoose } from "../connection.js";

const BetSchema = new mongoose.Schema(
  {
    game: { type: String, index: true },
    roundId: { type: String, index: true },
    socketId: { type: String, index: true },
    userId: { type: String, index: true },
    userName: { type: String },
    transactionId: { type: String, index: true, unique: true },
    aggregatedTransactionId: { type: String, index: true },
    settlementTransactionId: { type: String, index: true },
    type: { type: String, required: true },
    selection: { type: mongoose.Schema.Types.Mixed, default: null },
    stake: { type: Number, required: true },

    // settlement
    win: { type: Boolean },
    payout: { type: Number },
    net: { type: Number },
    outcomeTop: { type: String },
    outcomeBottom: { type: String },
    outcomeNumber: { type: Number },
  },
  { timestamps: true }
);

BetSchema.index({ roundId: 1, socketId: 1 });
// Optimize recency queries for bets
BetSchema.index({ createdAt: -1 });

export const Bet = mongoose.models.Bet || mongoose.model("Bet", BetSchema);
