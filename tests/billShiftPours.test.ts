import { describe, expect, it } from "vitest";
import { generateTemplate3Farmers } from "@/templates/FarmerBillInvoiceTemplate";
import { generateFarmer2PerPage } from "@/templates/FarmerBill2PerPageTemplate";
import { addShiftPoursTogether } from "@/utils/collectionCaptures";

/**
 * Since December 2026 each pour is its own collection row. Bills still print
 * one line per shift (decided 2026-12-20): a shift's pours added together.
 * 19/12 morning: 5 L @ FAT 4.0, rate 40 and 2 L @ FAT 6.0, rate 50
 * -> 7 L, FAT (20 + 12) / 7 = 4.57, rate 300 / 7 = 42.86, amount 300.
 */
const row = (id: number, created_at: string, quantity: string, fat: string, rate: string, extra: Record<string, unknown> = {}) => ({
  id, farmer_id: "0012", dairy_id: 1, type: "Cow", quantity, fat, snf: "8.5", clr: "28", rate,
  amount: String(Number(quantity) * Number(rate)), shift: "Morning", water: "0", created_at, ...extra,
});
const firstPour = row(1, "2026-12-19T01:12:10.000Z", "5", "4.0", "40");
const secondPour = row(2, "2026-12-19T01:35:00.000Z", "2", "6.0", "50");

const farmer = (collections: any[]) => ({
  farmer_id: "0012", collections, collections_summary: { total_quantity: 7, total_amount: 300 },
  farmer_details: { fullName: "Ram", accountNumber: "", ifscCode: "", bankName: "" },
  payments: [], current_bill: null, previous_bill: null,
}) as any;

/** Text of the cells after a cell holding `day`. */
const cellsAfter = (html: string, day: string, count: number) => {
  const flat = html.replace(/\s+/g, " ");
  const at = flat.indexOf(`>${day}</td>`);
  expect(at).toBeGreaterThan(-1);
  return [...flat.slice(at).matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map((m) => m[1].trim()).slice(0, count);
};

describe("bills add a shift's pours together", () => {
  it("3 farmers per page: one morning line with the pours added", () => {
    const html = generateTemplate3Farmers({ dairyName: "D", farmers: [farmer([firstPour, secondPour])], fromDate: "19-12-2026", toDate: "19-12-2026" } as any, "en");
    // shift, milk, litres, FAT, SNF, rate, amount
    expect(cellsAfter(html, "19/12/2026", 7).slice(1)).toEqual(["C", "7.0", "4.6", "8.5", "42.9", "300"]);
  });

  it("3 farmers per page: a shift of one pour reads as before", () => {
    const html = generateTemplate3Farmers({ dairyName: "D", farmers: [farmer([firstPour])], fromDate: "19-12-2026", toDate: "19-12-2026" } as any, "en");
    expect(cellsAfter(html, "19/12/2026", 7).slice(1)).toEqual(["C", "5.0", "4.0", "8.5", "40.0", "200"]);
  });

  it("3 farmers per page: cow and buffalo poured in one shift each get a line", () => {
    const buffalo = row(5, "2026-12-19T01:20:00.000Z", "3", "6.5", "55", { type: "Buffalo" });
    const html = generateTemplate3Farmers({ dairyName: "D", farmers: [farmer([firstPour, buffalo, secondPour])], fromDate: "19-12-2026", toDate: "19-12-2026" } as any, "en");
    // [date,] shift, milk, litres, FAT, SNF, rate, amount -- the date only on the first line
    const cells = cellsAfter(html, "19/12/2026", 18);
    const morning = cells[0];
    expect(cells.slice(0, 15)).toEqual([
      morning, "B", "3.0", "6.5", "8.5", "55.0", "165",
      "", morning, "C", "7.0", "4.6", "8.5", "42.9", "300",
    ]);
    // the evening, with no milk, keeps its one empty line
    expect(cells[15]).toBe("");
    expect(cells[16]).not.toBe(morning);
    expect(cells[17]).toBe("");
  });

  it("2 farmers per page: one morning line with the pours added", () => {
    const html = generateFarmer2PerPage({ dairyName: "D", farmers: [farmer([firstPour, secondPour])], fromDate: "19/12/2026", toDate: "19/12/2026", language: "en" } as any);
    expect(cellsAfter(html, "19/12", 5)).toEqual(["7.0", "4.6", "8.5", "42.86", "300.00"]);
  });

  it("2 farmers per page: a shift of one pour reads as before", () => {
    const html = generateFarmer2PerPage({ dairyName: "D", farmers: [farmer([firstPour])], fromDate: "19/12/2026", toDate: "19/12/2026", language: "en" } as any);
    expect(cellsAfter(html, "19/12", 5)).toEqual(["5.0", "4.0", "8.5", "40.00", "200.00"]);
  });
});

describe("addShiftPoursTogether", () => {
  const day = (r: any) => String(r.created_at).slice(0, 10);

  it("adds quantity and amount, and averages FAT, SNF, CLR, water and rate by litres", () => {
    const [line] = addShiftPoursTogether([firstPour, row(2, "2026-12-19T01:35:00.000Z", "2", "6.0", "50", { water: "3.5" })], day);
    expect(line.quantity).toBe(7);
    expect(line.amount).toBe(300);
    expect(Number(line.fat)).toBeCloseTo(32 / 7);
    expect(Number(line.rate)).toBeCloseTo(300 / 7);
    expect(Number(line.water)).toBeCloseTo(1);
  });

  it("keeps other shifts, days, milk and farmers apart, and returns single pours untouched", () => {
    const rows = [
      firstPour,
      row(3, "2026-12-19T12:40:00.000Z", "4", "4.2", "41", { shift: "Evening" }),
      row(4, "2026-12-20T01:10:00.000Z", "6", "4.0", "40"),
      row(5, "2026-12-19T01:20:00.000Z", "3", "6.5", "55", { type: "Buffalo" }),
      row(6, "2026-12-19T01:25:00.000Z", "1", "4.0", "40", { farmer_id: "0013" }),
    ];
    const lines = addShiftPoursTogether(rows, day);
    expect(lines).toHaveLength(5);
    lines.forEach((line) => expect(rows).toContain(line));
  });

  it("puts a shift's line where its last pour was", () => {
    const buffalo = row(5, "2026-12-19T01:20:00.000Z", "3", "6.5", "55", { type: "Buffalo" });
    const lines = addShiftPoursTogether([firstPour, buffalo, secondPour], day);
    expect(lines.map((l) => [l.type, Number(l.quantity)])).toEqual([["Buffalo", 3], ["Cow", 7]]);
  });
});
