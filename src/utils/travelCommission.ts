// Travel commission for a farmer's bill — the one rule shared by Generate Bill,
// Farmer Deduction and the bill PDFs, so the amount put into a bill's net payable,
// the amount printed on it and its per-day breakdown always agree.
//
// Entries come from GET /web/billing/vlc-commission?vlcc=, which returns two kinds:
//   - farmer_id set (Farmer Commission Entry): paid to that farmer, on their bill
//   - no farmer_id (VLC Commission Entry): paid to the VLC, through the VLC Commission
//     Report and NEFT. It never goes on a farmer's bill.
// Keep the history so a bill for an earlier period can use the rate that was
// effective then, even when a newer rate starts after that period.
//   - When the farmer has a Cow- or Buffalo-specific entry, each milk type is paid on
//     its own: farmer + type → farmer general.
//   - Otherwise the farmer's general entry applies to all the farmer's milk.
// An entry counts only if it took effect on or before the bill's end date.
// 'Commission' pays rate × litres; any other type (Fixed) pays its amount once.

export interface CommissionEntry {
  farmer_id?: string | null;
  milk_type?: string | null;
  type: string;
  amount: string | number;
  effective_from?: string | null;
}

export type CommissionLookup = Map<string, CommissionEntry[]>;

export interface TravelCommission {
  total: number;
  /** rate × litres parts, per milk type */
  cow: number;
  buffalo: number;
  /** flat (Fixed) amounts, paid once per bill — not tied to any day */
  fixed: number;
  /** The entry each milk type is paid on, or null when none applies */
  cowEntry: CommissionEntry | null;
  buffaloEntry: CommissionEntry | null;
}

export const buildCommissionLookup = (records: CommissionEntry[]): CommissionLookup => {
  const lookup: CommissionLookup = new Map();
  records.forEach((r) => {
    const key = `${r.farmer_id || ""}_${r.milk_type || "null"}`;
    const history = lookup.get(key) ?? [];
    history.push(r);
    lookup.set(key, history);
  });
  return lookup;
};

const isPerLiter = (entry: CommissionEntry) => entry.type === "Commission";
const rateOf = (entry: CommissionEntry) => parseFloat(String(entry.amount || "0")) || 0;

const calendarDate = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * The day (yyyy-MM-dd) an entry starts, or "". The server sends midnight Indian time as
 * a UTC timestamp: 11 Dec arrives as 2026-12-10T18:30:00.000Z, so its first 10 characters
 * are the day before.
 */
export const effectiveDateOf = (entry: { effective_from?: string | null }) => {
  const raw = String(entry.effective_from ?? "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const time = raw ? new Date(raw).getTime() : NaN;
  return Number.isNaN(time) ? "" : new Date(time + IST_OFFSET_MS).toISOString().slice(0, 10);
};

const latestEffectiveEntry = (
  entries: CommissionEntry[] | undefined,
  periodEnd: string | null
): CommissionEntry | null => {
  let latest: CommissionEntry | null = null;
  let latestDate = "";
  for (const entry of entries ?? []) {
    const effectiveDate = effectiveDateOf(entry);
    if (periodEnd && effectiveDate && effectiveDate > periodEnd) continue;
    if (!latest || effectiveDate > latestDate) {
      latest = entry;
      latestDate = effectiveDate;
    }
  }
  return latest;
};

export const computeTravelCommission = (
  lookup: CommissionLookup,
  farmerId: string,
  quantity: { cow: number; buffalo: number; total?: number },
  endDate: Date | null | undefined,
  // Only for recognising bills made while farmers were still paid the VLC's rate
  { vlcFallback = false }: { vlcFallback?: boolean } = {}
): TravelCommission => {
  const result: TravelCommission = { total: 0, cow: 0, buffalo: 0, fixed: 0, cowEntry: null, buffaloEntry: null };
  const periodEnd = endDate ? calendarDate(endDate) : null;
  const usable = (entry: CommissionEntry | null, qty: number) => entry && qty !== 0 ? entry : null;

  const entryFor = (milkType: string) =>
    (farmerId ? latestEffectiveEntry(lookup.get(`${farmerId}_${milkType}`), periodEnd) : null) ??
    (vlcFallback ? latestEffectiveEntry(lookup.get(`_${milkType}`), periodEnd) : null);
  const generic = entryFor("null");
  const cowTyped = entryFor("Cow");
  const buffaloTyped = entryFor("Buffalo");

  if (cowTyped || buffaloTyped) {
    result.cowEntry = usable(cowTyped ?? generic, quantity.cow);
    result.buffaloEntry = usable(buffaloTyped ?? generic, quantity.buffalo);
    ([["cow", result.cowEntry, quantity.cow], ["buffalo", result.buffaloEntry, quantity.buffalo]] as const)
      .forEach(([side, entry, qty]) => {
        if (!entry) return;
        if (isPerLiter(entry)) result[side] += qty * rateOf(entry);
        else result.fixed += rateOf(entry);
      });
  } else {
    // One general entry on all of the farmer's milk
    const totalQty = quantity.total ?? quantity.cow + quantity.buffalo;
    const entry = usable(generic, totalQty);
    if (entry) {
      result.cowEntry = quantity.cow ? entry : null;
      result.buffaloEntry = quantity.buffalo ? entry : null;
      if (isPerLiter(entry)) {
        result.cow = quantity.cow * rateOf(entry);
        result.buffalo = quantity.buffalo * rateOf(entry);
        // Any litres not split by milk type still earn the rate
        const unsplit = totalQty - quantity.cow - quantity.buffalo;
        if (Math.abs(unsplit) > 1e-9) result.fixed += unsplit * rateOf(entry);
      } else {
        result.fixed = rateOf(entry);
      }
    }
  }

  result.total = result.cow + result.buffalo + result.fixed;
  return result;
};

/** The saved bill's columns this needs (current_bill / from_bills). */
export type SavedBill = Record<string, any> | null | undefined;

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const DEDUCTED_COLUMNS = [
  "advance_total", "cattlefeed_total", "other1_total", "other2_total",
  "other3_total", "awshad_total", "pashu_vima_total",
  "bonus_amount", "fixed_amount", "seva_shulak_amount",
];

/**
 * The commission on a bill that may already be saved.
 *   - The saved bill recorded its commission: that amount, whatever the entries say
 *     now, because it is already inside the saved net payable.
 *   - A finalized bill that recorded none (made before the column existed, or by an app
 *     that does not send it): the VLC's rate only if the net payable proves it was paid.
 *   - Anything else: the farmer's own entries.
 * `commission` is the breakdown that matches the amount, when there is one.
 */
export const travelCommissionOnBill = (
  lookup: CommissionLookup,
  farmerId: string,
  quantity: { cow: number; buffalo: number; total?: number },
  endDate: Date | null | undefined,
  savedBill?: SavedBill
): { amount: number; commission: TravelCommission; matchesBill: boolean } => {
  const own = computeTravelCommission(lookup, farmerId, quantity, endDate);
  const result = (amount: number, commission: TravelCommission) =>
    ({ amount, commission, matchesBill: Math.abs(commission.total - amount) < 0.01 });
  if (!savedBill) return result(own.total, own);

  const withVlc = computeTravelCommission(lookup, farmerId, quantity, endDate, { vlcFallback: true });
  const stored = savedBill.travel_commission;
  if (stored !== undefined && stored !== null && stored !== "") {
    const fromOwn = result(num(stored), own);
    const fromVlc = result(num(stored), withVlc);
    return !fromOwn.matchesBill && fromVlc.matchesBill ? fromVlc : fromOwn;
  }
  if (Number(savedBill.is_finalized) === 1 && withVlc.total > 0) {
    const deducted = DEDUCTED_COLUMNS.reduce((sum, column) => sum + num(savedBill[column]), 0);
    const paidOnTop = num(savedBill.net_payable) - (num(savedBill.milk_total) - deducted);
    if (Math.abs(paidOnTop - withVlc.total) < 1) return result(withVlc.total, withVlc);
  }
  return result(own.total, own);
};

/** The per-litre rate a milk type is paid at in this bill, or 0 (none, or a Fixed entry). */
export const perLiterRate = (commission: TravelCommission, milkType: "Cow" | "Buffalo") => {
  const entry = milkType === "Cow" ? commission.cowEntry : commission.buffaloEntry;
  return entry && isPerLiter(entry) ? rateOf(entry) : 0;
};
