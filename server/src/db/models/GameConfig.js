// src/db/models/GameConfig.js
import { mongoose } from "../connection.js";

const CurrencySchema = new mongoose.Schema(
  {
    code: { type: String, default: "INR" },
    symbol: { type: String, default: "₹" },
    name: { type: String, default: "Indian Rupee" },
  },
  { _id: false }
);

const PayoutOverridesSchema = new mongoose.Schema(
  {
    pairSpecific: { type: Number },
    topColor: { type: Number },
    bottomColor: { type: Number },
    sameAny: { type: Number },
    different: { type: Number },
    topGroup: { type: Number },
    bottomGroup: { type: Number },
    numberExact: { type: Number },
    halfEvenOdd: { type: Number },
  },
  { _id: false }
);

const GameConfigSchema = new mongoose.Schema(
  {
    // Singleton config doc
    name: { type: String, default: "default", index: true },

    colors: {
      type: [String],
      default: ["red", "yellow", "blue", "green", "white", "black"],
    },
    baseColors: { type: [String], default: ["red", "yellow", "blue"] },
    derivedColors: { type: [String], default: ["green", "black", "white"] },

    targetRTP: { type: Number, default: 0.97 },

    // Durations (ms)
    roundDurationMs: { type: Number, default: 22000 },
    revealDurationMs: { type: Number, default: 13000 },
    switchEarlyMs: { type: Number, default: 900 },
    videoDurationMs: { type: Number },

    // Currency and rigging threshold
    currency: { type: CurrencySchema, default: () => ({}) },
    rigThresholdInr: { type: Number, default: 100000 },

    // Optional explicit payout multipliers to override derived values
    payoutOverrides: { type: PayoutOverridesSchema },
  },
  { timestamps: true }
);

export const GameConfig = mongoose.models.GameConfig ||
  mongoose.model("GameConfig", GameConfigSchema);

export async function getActiveGameConfig() {
  let doc = await GameConfig.findOne().lean();
  if (!doc) {
    doc = await GameConfig.create({});
    doc = doc.toObject();
  }
  return doc;
}

