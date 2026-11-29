// Colors & hex
export const ALL_COLORS = ["red", "yellow", "blue", "green", "white", "black"];
export const BASE_COLORS = ["red", "yellow", "blue"];
export const DERIVED_COLORS = ["green", "black", "white"];

export const COLORS = ["red", "yellow", "blue", "green", "white", "black"];

export const HEX = {
  red: "#ef4444",
  yellow: "#f59e0b",
  blue: "#3b82f6",
  green: "#22c55e",
  white: "#ffffff",
  black: "#111827",
};

// Alias to match places where COLOR_HEX is referenced
export const COLOR_HEX = HEX;

// Chip images/defs
export const CHIP_DEFS = [
  { value: 1, file: "1" },
  { value: 2, file: "2" },
  { value: 5, file: "5" },
  { value: 10, file: "10" },
  { value: 25, file: "25" },
  { value: 50, file: "50" },
  { value: 100, file: "100" },
  { value: 200, file: "200" },
  { value: 500, file: "500" },
  { value: 1000, file: "1K" },
  { value: 2000, file: "2K" },
  { value: 5000, file: "5K" },
  { value: 10000, file: "10K" },
  { value: 20000, file: "20K" },
  { value: 50000, file: "50K" },
  { value: 100000, file: "100K" },
  { value: 200000, file: "200K" },
  { value: 500000, file: "500K" },
  { value: 1000000, file: "1M" },
  { value: 2000000, file: "2M" },
  { value: 5000000, file: "5M" },
  { value: 10000000, file: "10M" },
  { value: 20000000, file: "20M" },
  { value: 50000000, file: "50M" },
  { value: 100000000, file: "100M" },
];

export const chipSrc = (file) => `/assets/chips/${file}.webp`;
