// Display rules for Bansi Cattle Feed, kept apart from the pages so they can be tested.
// Stock is held in kg on the server; bags are only how it is shown.

export interface CarryOverLike {
  outstanding_kg: number;
  cycle_start: string;
  cycle_end: string;
}

export interface VlcLike {
  frozen: boolean;
  carry_over: CarryOverLike | null;
  balance_kg: number;
}

const round3 = (n: number) => Math.round((Number(n) || 0) * 1000) / 1000;

/** "7 kg", "7.5 kg", "0.25 kg" -- no trailing zeros. */
export const fmtKg = (kg: number) => `${round3(kg).toLocaleString("en-IN", { maximumFractionDigits: 3 })} kg`;

/** ₹ with Indian grouping and two decimals. */
export const money = (n: number) =>
  `₹${(Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** YYYY-MM-DD -> DD-MM-YYYY (anything else is shown as given). */
export const ddmmyyyy = (ymd: string | null | undefined) =>
  ymd && /^\d{4}-\d{2}-\d{2}/.test(ymd) ? ymd.slice(0, 10).split("-").reverse().join("-") : ymd ?? "";

/** Whole bags and loose kg: 107 kg of 50 kg bags -> { bags: 2, looseKg: 7 }. */
export const splitBags = (kg: number, bagWeight: number) => {
  const total = round3(kg);
  if (!(bagWeight > 0)) return { bags: 0, looseKg: total };
  const bags = Math.floor((total + 0.0005) / bagWeight);
  return { bags, looseKg: round3(Math.max(0, total - bags * bagWeight)) };
};

/** "2 bags + 7 kg", "1 bag", "7 kg", "0 kg". */
export const bagsText = (kg: number, bagWeight: number) => {
  const { bags, looseKg } = splitBags(kg, bagWeight);
  const bagPart = bags > 0 ? `${bags} ${bags === 1 ? "bag" : "bags"}` : "";
  if (bagPart && looseKg > 0) return `${bagPart} + ${fmtKg(looseKg)}`;
  return bagPart || fmtKg(looseKg);
};

export type VlcTone = "frozen" | "carry" | "stock" | "empty";

/**
 * Where a VLC stands, most important first: a frozen cycle, then unsold
 * carry-over from a frozen cycle (both stop new allotments), then stock.
 */
export const vlcTone = (vlc: VlcLike): VlcTone => {
  if (vlc.frozen) return "frozen";
  if (vlc.carry_over && vlc.carry_over.outstanding_kg > 0) return "carry";
  return vlc.balance_kg > 0 ? "stock" : "empty";
};

/** New bags can go to the VLC now. */
export const canAllot = (vlc: VlcLike) => !vlc.frozen && !(vlc.carry_over && vlc.carry_over.outstanding_kg > 0);

/** A whole number of bags from 1, or null. */
export const parseBags = (raw: string) => {
  const n = Number(raw);
  return raw.trim() !== "" && Number.isInteger(n) && n >= 1 && n <= 10000 ? n : null;
};

/** A positive money / weight amount, or null. */
export const parsePositive = (raw: string, max = 1000000) => {
  const n = Number(raw);
  return raw.trim() !== "" && Number.isFinite(n) && n > 0 && n <= max ? n : null;
};

/** First day of the month of `ymd` (YYYY-MM-DD). */
export const monthStart = (ymd: string) => `${ymd.slice(0, 8)}01`;
