// src/scripts/seedConfig.js
import dotenv from "dotenv";
dotenv.config();

import { connectDB } from "../db/connection.js";
import { GameConfig } from "../db/models/GameConfig.js";

async function main() {
  await connectDB();
  let cfg = await GameConfig.findOne();
  if (!cfg) {
    cfg = await GameConfig.create({});
    console.log("Seeded default GameConfig");
  } else {
    console.log("GameConfig already exists");
  }
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

