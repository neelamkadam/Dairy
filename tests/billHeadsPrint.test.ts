import { describe, it, expect } from "vitest";
import {
  printedBonusRate,
  printedCharges,
  printedNetPayable,
  printedNewHeadRows,
  sevaShulakLabel,
} from "@/templates/billHeadsPrint";
import { generateTemplate2, generateTemplateDetailedHorizontal, generateTemplate3Farmers } from "@/templates/FarmerBillInvoiceTemplate";
import { generateFarmer2PerPage } from "@/templates/FarmerBill2PerPageTemplate";

const billHeads = {
  heads: {
    other3: { enabled: false, labels: { en: "Other3", mr: "इतर3", hi: "अन्य3" } },
    awshad: { enabled: true, labels: { en: "Medicine", mr: "औषध", hi: "औषधि" } },
    pashu_vima: { enabled: true, labels: { en: "Pashu Vima", mr: "पशु विमा", hi: "पशु बीमा" } },
    seva_shulak: { enabled: true, labels: { en: "Service Fee", mr: "सेवा शुल्क", hi: "सेवा शुल्क" }, default_amount: 25 },
  },
  priority: ["cattlefeed", "advance", "other1", "other2", "other3", "awshad", "pashu_vima"],
  priority_saved: false,
} as any;

// A farmer entry of GET /bill/farmer-report with the new heads in use
const entry = (over: Record<string, any> = {}) => ({
  payments: [
    { payment_type: "awshad", amount_taken: "100", received: "20" },
    { payment_type: "Advance", amount_taken: "200", received: "0" },
  ],
  previous_bill: { advance_remaining: "0", cattlefeed_remaining: "0", other1_remaining: "0", other2_remaining: "0", awshad_remaining: "50", pashu_vima_remaining: "0" },
  current_bill: {
    milk_total: "1000", advance_total: "200", cattlefeed_total: "0", other1_total: "0", other2_total: "0",
    awshad_total: "60", pashu_vima_total: "0", other3_total: "0",
    received_total: "0", net_payable: "585.00", travel_commission: "0",
    advance_remaining: "0", cattlefeed_remaining: "0", other1_remaining: "0", other2_remaining: "0",
    bonus_amount: "100.00", fixed_amount: "30.00", seva_shulak_amount: "25.00",
  },
  bonus_deduction_info: { bonus_amount: 1, fixed_amount: 30 },
  seva_shulak_info: { amount: 25 },
  bill_heads: billHeads,
  ...over,
});

describe("printed new heads", () => {
  it("previous + taken (less repaid) - deducted, for heads on or with money", () => {
    const rows = printedNewHeadRows(entry(), "en");
    expect(rows.map((r) => r.head)).toEqual(["awshad", "pashu_vima"]); // other3 off and empty
    expect(rows[0]).toMatchObject({ label: "Medicine", previous: 50, taken: 80, deducted: 60, remaining: 70 });
    expect(rows[1]).toMatchObject({ label: "Pashu Vima", previous: 0, taken: 0, deducted: 0, remaining: 0 });
  });

  it("uses the VLC's name in the bill's language", () => {
    expect(printedNewHeadRows(entry(), "mr")[0].label).toBe("औषध");
    expect(sevaShulakLabel(entry(), "en")).toBe("Service Fee");
    expect(sevaShulakLabel({}, "en")).toBe("Seva Shulak");
  });
});

describe("printed charges", () => {
  it("prints the saved bill's own charges", () => {
    // The bonus rate changed to 2 after the bill: the saved 100 still prints
    const c = printedCharges(entry({ bonus_deduction_info: { bonus_amount: 2, fixed_amount: 0 } }), 1000, 100);
    expect(c).toMatchObject({ bonus: 100, fixed: 30, seva_shulak: 25, total: 155, fromBill: true });
    expect(printedBonusRate(c, 2, 100)).toBe(1);
  });

  it("works them out for a bill saved before the charges were stored", () => {
    const old = entry();
    old.current_bill = { ...old.current_bill, bonus_amount: null, fixed_amount: null, seva_shulak_amount: null } as any;
    const c = printedCharges(old, 1000, 100);
    expect(c).toMatchObject({ bonus: 100, fixed: 30, seva_shulak: 25, total: 155, fromBill: false });
    expect(printedBonusRate(c, 1, 100)).toBe(1);
  });

  it("charges nothing without milk", () => {
    const c = printedCharges(entry({ current_bill: null }), 0, 0);
    expect(c.total).toBe(0);
  });
});

describe("printed net payable", () => {
  it("is the saved bill's net payable", () => {
    expect(printedNetPayable(entry(), 1000, 0, 155, 260)).toBe(585);
  });

  it("without a saved bill: milk + travel - charges - debts, never below 0", () => {
    expect(printedNetPayable({ current_bill: null }, 1000, 50, 155, 260)).toBe(635);
    expect(printedNetPayable({ current_bill: null }, 100, 0, 155, 0)).toBe(0);
  });
});

// --- the formats ---------------------------------------------------------------

const milkRows = [
  { date: "2026-11-01T06:00:00", shift: "Morning", type: "Cow", liters: 50, fat: 4, snf: 8.5, clr: 28, rate: 10, amount: 500 },
  { date: "2026-11-01T18:00:00", shift: "Evening", type: "Cow", liters: 50, fat: 4, snf: 8.5, clr: 28, rate: 10, amount: 500 },
];

const template2Data = (over: Record<string, any> = {}) => ({
  dairyName: "Test Dairy",
  branchName: "Branch",
  farmerCode: "0002",
  farmerName: "Farmer",
  fromDate: "01/11/2026",
  toDate: "10/11/2026",
  milkType: "Cow",
  data: milkRows,
  ...entry(),
  ...over,
}) as any;

describe("Format 1 (and 6 / 7 / 8, the same summary)", () => {
  it("lists the new heads and Seva Shulak and prints the saved net payable", () => {
    const html = generateTemplate2(template2Data(), "en");
    expect(html).toContain("Medicine");
    expect(html).toContain("Pashu Vima");
    expect(html).not.toContain(">Other3<");
    expect(html).toContain("Service Fee");
    expect(html).toContain("₹25.00");
    expect(html).toContain("₹585.00");
    // the Medicine row: previous 50, taken 80, deducted 60, balance 70
    expect(html.replace(/\s+/g, " ")).toMatch(/<td>Medicine<\/td> <td>50\.00<\/td> <td>80\.00<\/td> <td>60\.00<\/td> <td>70\.00<\/td>/);
  });

  it("without a saved bill takes the charges off and never goes below 0", () => {
    const html = generateTemplate2(template2Data({ current_bill: null, payments: [], previous_bill: null }), "en");
    // 1000 milk - (bonus 100 + fixed 30 + seva 25) = 845
    expect(html).toContain("₹845.00");
    const poor = generateTemplate2(template2Data({
      current_bill: null, payments: [], previous_bill: null,
      data: [{ ...milkRows[0], liters: 10, amount: 100 }],
      bonus_deduction_info: { bonus_amount: 1, fixed_amount: 200 },
    }), "en");
    expect(poor).toContain("₹0.00");
    expect(poor).not.toContain("₹-");
  });
});

describe("Format 3 (detailed horizontal)", () => {
  it("adds the new-head rows and Seva Shulak, and the amount paid", () => {
    const html = generateTemplateDetailedHorizontal(template2Data(), "en");
    expect(html).toContain("Medicine");
    expect(html).toContain("Service Fee");
    // paid: 1000 - charges 155 - debts (advance 200 + Medicine 60) = 585
    expect(html).toContain("585.00");
  });
});

describe("3 per page", () => {
  it("lists the new heads in the deductions and Seva Shulak in the charges", () => {
    const farmer = {
      farmer_id: "0002",
      collections: [],
      collections_summary: { total_quantity: 100, total_amount: 1000, weighted_avg_fat: 4, weighted_avg_snf: 8.5, weighted_avg_clr: 28, weighted_avg_water: 0, avg_rate: 10 },
      farmer_details: null,
      ...entry(),
    } as any;
    const html = generateTemplate3Farmers({ dairyName: "Test Dairy", farmers: [farmer], fromDate: "01/11/2026", toDate: "10/11/2026" } as any, "en");
    expect(html).toContain("Medicine:60");
    expect(html).toContain("Service Fee");
  });
});

describe("2 per page", () => {
  it("prints every deduction row even when the cycle has fewer days", () => {
    const farmer = {
      farmer_id: "0002",
      collections: [],
      collections_summary: { total_quantity: 100, total_amount: 1000, weighted_avg_fat: 4, weighted_avg_snf: 8.5, weighted_avg_clr: 28, weighted_avg_water: 0, avg_rate: 10 },
      farmer_details: null,
      ...entry({ bill_heads: { ...billHeads, heads: { ...billHeads.heads, other3: { ...billHeads.heads.other3, enabled: true } } } }),
    } as any;
    // a 2-day period: far fewer days than deduction rows
    const html = generateFarmer2PerPage({ dairyName: "Test Dairy", farmers: [farmer], fromDate: "01-11-2026", toDate: "02-11-2026", language: "en" });
    for (const label of ["Other3", "Medicine", "Pashu Vima", "Service Fee", "Total Bonus Till Date"]) {
      expect(html).toContain(label);
    }
  });
});
