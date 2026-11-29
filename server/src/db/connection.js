// src/db/connection.js
import mongoose from "mongoose";

let connected = false;

export async function connectDB(uri) {
  const mongoUri = uri || process.env.MONGODB_URI;
  if (!mongoUri) {
    console.warn("[db] MONGODB_URI not set; skipping DB connection");
    return null;
  }
  if (connected) return mongoose.connection;
  // Safer defaults and connection controls
  mongoose.set("strictQuery", true);

  const {
    DB_MAX_POOL_SIZE = "20",
    DB_MIN_POOL_SIZE = "2",
    DB_MAX_IDLE_MS = "60000",
    DB_WAIT_QUEUE_MS = "5000",
    DB_SOCKET_TIMEOUT_MS = "45000",
    DB_SERVER_SELECT_MS = "5000",
    DB_COMPRESSORS = "zstd,snappy",
    DB_ZLIB_LEVEL = "6",
    DB_APP_NAME = "color-guess-server",
  } = process.env;

  const connectOptions = {
    // Database
    dbName: mongoose?.connections?.[0]?.name || undefined,

    // Pooling and limits
    maxPoolSize: Number(DB_MAX_POOL_SIZE), // cap concurrent sockets
    minPoolSize: Number(DB_MIN_POOL_SIZE), // keep a small warm pool
    maxIdleTimeMS: Number(DB_MAX_IDLE_MS), // recycle idle sockets
    waitQueueTimeoutMS: Number(DB_WAIT_QUEUE_MS), // bound waiter time

    // Timeouts
    serverSelectionTimeoutMS: Number(DB_SERVER_SELECT_MS),
    socketTimeoutMS: Number(DB_SOCKET_TIMEOUT_MS),

    // Compression (driver negotiates with server; falls back if unsupported)
    compressors: DB_COMPRESSORS.split(",").map((c) => c.trim()).filter(Boolean),
    zlibCompressionLevel: Number(DB_ZLIB_LEVEL),

    // Misc
    retryWrites: true,
    appName: DB_APP_NAME,
  };

  await mongoose.connect(mongoUri, connectOptions);
  connected = true;
  console.log("[db] connected");
  return mongoose.connection;
}

export function isDBConnected() {
  return mongoose.connection?.readyState === 1;
}

export async function disconnectDB() {
  try {
    if (mongoose.connection?.readyState === 1) {
      await mongoose.disconnect();
      connected = false;
      console.log("[db] disconnected");
    }
  } catch (e) {
    // swallow
  }
}

export { mongoose };
