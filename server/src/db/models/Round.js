// src/db/models/Round.js
import { mongoose } from "../connection.js";

const OutcomeSchema = new mongoose.Schema(
  {
    top: String,
    bottom: String,
    number: Number,
  },
  { _id: false }
);

const RoundSchema = new mongoose.Schema(
  {
    game: { type: String, index: true },
    roundId: { type: String },
    phase: { type: String, index: true },
    startAt: { type: Number },
    lockAt: { type: Number },
    revealStartAt: { type: Number },
    revealDuration: { type: Number },
    outcome: { type: OutcomeSchema },
  },
  { timestamps: true }
);

// Ensure uniqueness of roundId for fast lookups and data integrity
RoundSchema.index({ roundId: 1 }, { unique: true });
// Frequently accessed by recency
RoundSchema.index({ createdAt: -1 });

export const Round = mongoose.models.Round ||
  mongoose.model("Round", RoundSchema);
