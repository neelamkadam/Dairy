import { describe, expect, it } from "vitest";
import { parsePurchaseEntries, purchasesBetween } from "@/utils/cattleFeedPurchases";

const groupStock = {
  stock: 40,
  purchase_rate: 900,
  date: [
    { purchase_date: "2026-10-28", qty: 10, purchase_rate: 880 },
    { purchase_date: "2026-11-01", qty: 20, purchase_rate: 900 },
    { purchase_date: "2026-11-15", qty: 5, purchase_rate: 910 },
    { purchase_date: "2026-11-30", qty: 15, purchase_rate: 920 },
    { purchase_date: "2026-12-01", qty: 8, purchase_rate: 930 },
  ],
};

const days = (entries: { purchase_date: string }[]) => entries.map((e) => e.purchase_date);

describe("purchasesBetween", () => {
  it("keeps the purchases from the From date to the To date, both included", () => {
    const entries = purchasesBetween(parsePurchaseEntries(groupStock), "2026-11-01", "2026-11-30");
    expect(days(entries)).toEqual(["2026-11-01", "2026-11-15", "2026-11-30"]);
    expect(entries.reduce((sum, e) => sum + e.qty, 0)).toBe(40);
  });

  it("a single day returns only that day's purchases", () => {
    expect(days(purchasesBetween(parsePurchaseEntries(groupStock), "2026-11-15", "2026-11-15"))).toEqual(["2026-11-15"]);
  });

  it("returns nothing when no purchase falls in the period", () => {
    expect(purchasesBetween(parsePurchaseEntries(groupStock), "2026-09-01", "2026-09-30")).toEqual([]);
  });

  it("keeps a legacy entry stored with a time of day on its date", () => {
    const legacy = { stock: 12, purchase_rate: 850, date: ["2026-11-30 10:15:00"] };
    const entries = purchasesBetween(parsePurchaseEntries(legacy), "2026-11-01", "2026-11-30");
    expect(entries).toHaveLength(1);
    expect(entries[0].qty).toBe(12);
  });
});
