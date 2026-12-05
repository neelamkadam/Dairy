import { describe, it, expect } from "vitest";
import {
  NEW_HEAD_PAGE_FIELDS,
  chargeBillFields,
  dynamicNewHeadStats,
  newHeadBillFields,
  newHeadsDeducted,
  newHeadsOnBill,
  pageCharges,
  sevaInfoOf,
  visiblePageHeads,
} from "@/utils/billPageHeads";
import { parseBillHeadConfig } from "@/utils/billHeads";
import { generateTemplate4 } from "@/templates/ShiftCollectionTemplate";

describe("page charges (Dynamic Bill Cycle / Shubham Milk Product)", () => {
  it("takes Seva Shulak off a bill with milk", () => {
    expect(pageCharges({ milkTotal: 1000, sevaShulak: 25 })).toEqual({
      bonus: 0, fixed: 0, seva_shulak: 25, total: 25, overflow: 0, applied: 25,
    });
  });

  it("charges nothing without milk", () => {
    expect(pageCharges({ milkTotal: 0, sevaShulak: 25, bonus: 10, fixed: 5 }).total).toBe(0);
  });

  it("what the milk cannot cover goes to advance remaining, the rest comes off the milk", () => {
    const c = pageCharges({ milkTotal: 20, sevaShulak: 25, fixed: 10 });
    expect(c.total).toBe(35);
    expect(c.applied).toBe(20);
    expect(c.overflow).toBe(15);
  });

  it("keeps a page's own bonus / fixed (Dynamic Bill Cycle)", () => {
    const c = pageCharges({ milkTotal: 1000, bonus: 50, fixed: 20, sevaShulak: 25 });
    expect(c).toMatchObject({ bonus: 50, fixed: 20, seva_shulak: 25, total: 95, applied: 95 });
    expect(chargeBillFields(c)).toEqual({ bonus_amount: 50, fixed_amount: 20, seva_shulak_amount: 25, bill_heads_version: 1 });
  });
});

describe("new heads on a farmer row", () => {
  const farmer = {
    [NEW_HEAD_PAGE_FIELDS.other3.deduction]: 30,
    [NEW_HEAD_PAGE_FIELDS.awshad.deduction]: 40,
    [NEW_HEAD_PAGE_FIELDS.pashu_vima.deduction]: 0,
  };

  it("sums what the three heads deduct", () => {
    expect(newHeadsDeducted(farmer)).toBe(70);
    expect(newHeadsDeducted(null)).toBe(0);
  });

  it("bill columns: deducted, and what is still owed (never below 0)", () => {
    const owed = { other3: 50, awshad: 40, pashu_vima: 0 } as const;
    expect(newHeadBillFields(farmer, (h) => owed[h])).toEqual({
      other3_total: 30, other3_remaining: 20,
      awshad_total: 40, awshad_remaining: 0,
      pashu_vima_total: 0, pashu_vima_remaining: 0,
    });
    // deducted more than owed: nothing negative is left
    expect(newHeadBillFields({ awshadDeduction: 60 }, (h) => (h === "awshad" ? 40 : 0)).awshad_remaining).toBe(0);
  });

  it("shows heads switched on, or with money on them", () => {
    const config = parseBillHeadConfig({ heads: { pashu_vima: { enabled: true } } });
    const owed = { other3: 0, awshad: 12, pashu_vima: 0 } as const;
    expect(visiblePageHeads(config, {}, (h) => owed[h])).toEqual(["awshad", "pashu_vima"]);
    expect(visiblePageHeads(null, { other3Deduction: 5 }, () => 0)).toEqual(["other3"]);
    expect(visiblePageHeads(null, {}, () => 0)).toEqual([]);
  });

  it("knows a saved bill with new-head figures", () => {
    expect(newHeadsOnBill({ other3_total: 0, awshad_total: "15.00" })).toBe(true);
    expect(newHeadsOnBill({ other3_total: 0 })).toBe(false);
    expect(newHeadsOnBill(null)).toBe(false);
  });

  it("finds the farmer's Seva Shulak in the day entries", () => {
    expect(sevaInfoOf([{ seva_shulak_info: null }, { seva_shulak_info: { amount: 25 } }])).toEqual({ amount: 25 });
    expect(sevaInfoOf([])).toBeNull();
  });
});

describe("Dynamic Bill Cycle new-head figures", () => {
  const previousBill = { other3_remaining: "10", awshad_remaining: "5", pashu_vima_remaining: "0" };
  const records = [
    { deductions: { other3: 20, awshad: 0, pashu_vima: 7 } },
    { deductions: { other3: 5, awshad: 3 } },
  ];

  it("without a saved bill: previous remaining + taken in the cycle", () => {
    expect(dynamicNewHeadStats({}, previousBill, records, false)).toEqual({
      other3_prev: 10, other3_pay: 25, other3_total_avail: 35,
      awshad_prev: 5, awshad_pay: 3, awshad_total_avail: 8,
      pashu_vima_prev: 0, pashu_vima_pay: 7, pashu_vima_total_avail: 7,
    });
  });

  it("with a saved bill: what it deducted + what it left (as the page does for Other 2)", () => {
    const bill = { other3_total: "30", other3_remaining: "5", awshad_total: 0, awshad_remaining: "8", pashu_vima_total: 0, pashu_vima_remaining: 0 };
    const stats = dynamicNewHeadStats(bill, previousBill, records, true);
    expect(stats.other3_total_avail).toBe(35);
    expect(stats.awshad_total_avail).toBe(8);
    expect(stats.pashu_vima_total_avail).toBe(0);
  });
});

describe("Shubham Milk Product bill PDF", () => {
  const base = {
    dairyName: "Test Dairy",
    branchName: "Branch",
    farmerCode: "0002",
    farmerName: "Farmer",
    fromDate: "2026-11-01",
    toDate: "2026-11-10",
    milkType: "All",
    data: [
      { date: "2026-11-01T06:00:00", shift: "Morning", type: "Cow", liters: 50, fat: 4, snf: 8.5, clr: 28, rate: 10, amount: 500 },
      { date: "2026-11-01T18:00:00", shift: "Evening", type: "Cow", liters: 50, fat: 4, snf: 8.5, clr: 28, rate: 10, amount: 500 },
    ],
  } as any;

  it("lists the new heads and takes Seva Shulak off the net payable", () => {
    const html = generateTemplate4({
      ...base,
      billHeads: parseBillHeadConfig({ heads: { awshad: { enabled: true, labels: { en: "Medicine" } } } }),
      paymentSummary: { farmer_payments: [{ payment_type: "awshad", amount_taken: "80" }, { payment_type: "Advance", amount_taken: "100" }] },
      farmerBill: {
        farmerwise_bills: [{
          farmer_id: "0002",
          deductions: { advance: 100, cattle_feed: 0, other1: 0, other2: 0, other3: 0, awshad: 60, pashu_vima: 0 },
          remaining: { advance_remaining: 0, cattlefeed_remaining: 0, other1_remaining: 0, other2_remaining: 0, other3_remaining: 0, awshad_remaining: 20, pashu_vima_remaining: 0 },
          seva_shulak: 25,
        }],
      },
    });
    const flat = html.replace(/\s+/g, " ");
    expect(flat).toContain("<tr><td>Medicine</td><td>0.00</td><td>80.00</td><td>60.00</td><td>20.00</td></tr>");
    expect(flat).not.toContain("<td>Other3</td>");
    expect(flat).toContain("<strong>Seva Shulak:</strong> 25.00");
    // 1000 milk - (100 advance + 60 Medicine) - 25 Seva Shulak = 815
    expect(flat).toContain("<strong>Net Payable:</strong> 815.00");
    expect(flat).toContain("<strong>Total Deduction:</strong> 160.00");
  });

  it("prints as before for a bill without the new heads", () => {
    const html = generateTemplate4({
      ...base,
      farmerBill: {
        farmerwise_bills: [{
          farmer_id: "0002",
          deductions: { advance: 100, cattle_feed: 0, other1: 0, other2: 0 },
          remaining: { advance_remaining: 0, cattlefeed_remaining: 0, other1_remaining: 0, other2_remaining: 0 },
        }],
      },
    });
    const flat = html.replace(/\s+/g, " ");
    expect(flat).not.toContain("Seva Shulak");
    expect(flat).not.toContain("Medicine");
    expect(flat).toContain("<strong>Net Payable:</strong> 900.00");
  });
});
