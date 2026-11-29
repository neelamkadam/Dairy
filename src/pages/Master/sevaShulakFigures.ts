/**
 * The Seva Shulak page's figures: which own amount a farmer has now, and the entries
 * to save. The server picks, for a bill, the farmer's newest saved own amount (highest
 * id) whose effective date is on or before the bill's last day; without one the VLC's
 * default applies (bk/utils/billHeads.js getSevaShulakForPeriod).
 */
import { normalizeFarmerId } from "@/utils/farmerIdUtils";
import { calendarDay } from "@/utils/billHeads";

export const MAX_SEVA_AMOUNT = 1000000;

export interface SevaOverrideRow {
  id: number;
  farmer_id: string;
  amount: string | number;
  effective_from: string;
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

// '1' and '0001' are the same farmer
const farmerKey = (id: unknown) => {
  const s = String(id ?? "").trim();
  return /^\d+$/.test(s) ? s.replace(/^0+/, "") || "0" : s;
};

/**
 * Per farmer: the own amount in effect on `day` (YYYY-MM-DD) and the newest one saved
 * for a later date, if any.
 */
export const overridesByFarmer = (rows: SevaOverrideRow[], day: string) => {
  const out = new Map<string, { current: SevaOverrideRow | null; upcoming: SevaOverrideRow | null }>();
  for (const row of rows || []) {
    const key = farmerKey(row.farmer_id);
    const entry = out.get(key) || { current: null, upcoming: null };
    const slot = calendarDay(row.effective_from) <= day ? "current" : "upcoming";
    if (!entry[slot] || num(row.id) > num(entry[slot]!.id)) entry[slot] = row;
    out.set(key, entry);
  }
  return {
    of: (farmerId: unknown) => out.get(farmerKey(farmerId)) || { current: null, upcoming: null },
  };
};

/**
 * The entries to save from the amounts typed per farmer. A blank amount leaves the
 * farmer as they are; 0 means the farmer pays no Seva Shulak.
 */
export const overrideEntries = (
  amounts: Record<string, string>
): { entries: { farmer_id: string; amount: number }[]; error: string | null } => {
  const entries: { farmer_id: string; amount: number }[] = [];
  for (const [farmerId, raw] of Object.entries(amounts)) {
    const text = String(raw ?? "").trim();
    if (text === "") continue;
    const amount = Number(text);
    if (!Number.isFinite(amount) || amount < 0 || amount > MAX_SEVA_AMOUNT) {
      return { entries: [], error: `Amount for farmer ${farmerId} must be a number from 0 to ${MAX_SEVA_AMOUNT}` };
    }
    entries.push({ farmer_id: normalizeFarmerId(farmerId), amount: Math.round(amount * 100) / 100 });
  }
  return { entries, error: null };
};
