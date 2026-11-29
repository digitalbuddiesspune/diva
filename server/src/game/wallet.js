// src/game/wallet.js
// Temporary in-memory wallet for demo/testing
const START_BALANCE = Number(process.env.DUMMY_WALLET_START || 5000);
const balances = new Map(); // userId -> balance

export function getBalance(userId) {
  if (!balances.has(userId)) balances.set(userId, START_BALANCE);
  return balances.get(userId);
}

export function debit(userId, amount) {
  const last = getBalance(userId);
  const next = last - Number(amount || 0);
  balances.set(userId, next);
  return { lastBalance: last, balance: next };
}

export function credit(userId, amount) {
  const last = getBalance(userId);
  const next = last + Number(amount || 0);
  balances.set(userId, next);
  return { lastBalance: last, balance: next };
}

export function setBalance(userId, amount) {
  balances.set(userId, Number(amount || 0));
}

