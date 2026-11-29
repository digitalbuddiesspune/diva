import { mongoose } from "../connection.js";

const PlaySessionSchema = new mongoose.Schema(
  {
    launchSessionTokenHash: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
    },
    playToken: { type: String, required: true, unique: true, index: true },
    mode: { type: String, default: "managed" },
    username: { type: String, required: true, trim: true },
    externalUserId: { type: String, default: null, index: true, trim: true },
    currency: { type: String, default: null, trim: true },
    locale: { type: String, default: "en" },
    returnUrl: { type: String, default: "" },
    tenant: { type: mongoose.Schema.Types.Mixed, default: null },
    game: { type: mongoose.Schema.Types.Mixed, default: null },
    integration: { type: mongoose.Schema.Types.Mixed, default: null },
    integrationId: { type: String, default: null, index: true, trim: true },
    walletAdapter: { type: mongoose.Schema.Types.Mixed, default: null },
    launchSessionId: { type: String, default: null, trim: true },
  },
  { timestamps: true, versionKey: false }
);

export const PlaySession =
  mongoose.models.ColorPlaySession ||
  mongoose.model("ColorPlaySession", PlaySessionSchema);
