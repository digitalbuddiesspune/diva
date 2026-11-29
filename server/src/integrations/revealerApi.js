// src/integrations/revealerApi.js
import fetch from "node-fetch";

const BASE =
  process.env.REVEALER_API_BASE || "https://admin999hanuman.com/api/revealer";
const TOKEN = process.env.REVEALER_API_TOKEN || "";

function authHeaders() {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${TOKEN}`,
  };
}

async function postJson(path, body) {
  const url = `${BASE.replace(/\/+$/, "")}/${String(path).replace(/^\/+/, "")}`;
  const res = await fetch(url, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(body),
  });

  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
    console.log("REVEALER API response:", path, json);
  } catch (e) {
    const err = new Error(`Invalid JSON response from ${url}: ${text}`);
    err.status = res.status;
    err.raw = text;
    throw err;
  }

  if (!res.ok) {
    const msg = json?.message || json?.error || `HTTP ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    err.body = json;
    throw err;
  }

  return json;
}

/**
 * getBalance
 * Returns the API response object (expected shape: { success: true, balance: number })
 */
export async function getBalance(userId) {
  if (!userId) throw new Error("userId required");
  return await postJson("/getBalance", { userId });
}

/**
 * placeBet
 * Returns the API response object (expected shape: { success: true, balance: <number> })
 */
export async function placeBet({
  userId,
  transactionId,
  amount,
  gameName,
  roundId,
  rate = 1.94,
}) {
  console.log("Rate in placebet api body", rate);
  if (!userId || !transactionId || typeof amount !== "number" || amount <= 0) {
    throw new Error("placeBet: missing/invalid args");
  }
  const body = { userId, transactionId, amount, gameName, roundId, rate };
  return await postJson("/placeBet", body);
}

/**
 * settlement
 * Takes { roundId, settlements: [ { userId, transactionId, winningAmt } ] }
 * Returns API response object (expected: { success: true, message: '...' })
 */
export async function settlement({ roundId, settlements }) {
  console.log("Calling settlement API", { roundId, settlements });
  if (!roundId || !Array.isArray(settlements) || settlements.length === 0) {
    throw new Error("settlement: missing/invalid args");
  }
  return await postJson("/settlement", { roundId, settlements });
}
