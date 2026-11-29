import { describe, it, expect, vi } from "vitest";

// vlcBill (for HEAD_FIELDS) pulls in the API services; none are called here
vi.mock("@/services/deductionApi", () => ({ deductionApi: {} }));
vi.mock("@/services/bonusApi", () => ({ bonusApi: {} }));
vi.mock("@/services/vlcCommissionApi", () => ({ vlcCommissionApi: {} }));
vi.mock("@/services/billApi", () => ({ billApi: {} }));

import {
  allocatedDeductions,
  billSaveFigures,
  chargesOf,
  finalAmountOf,
  maxDeductionFor,
  remainingAfterBill,
  storedChargesOf,
} from "@/pages/Billing/farmerDeductionFigures";
import { DEFAULT_PRIORITY } from "@/utils/billHeads";

// A Farmer Deduction row as fetchDeductions builds it (owed amounts already net of repayments)
const row = (over: Record<string, unknown> = {}) => ({
  farmer_id: "0002",
  billAmount: 1000,
  quantity: 100,
  travelCommissionAmount: 50,
  bonusRate: 1,
  bonusFixedRate: 20,
  sevaShulakInfo: { amount: 30 },
  receivedAmount: 0,
  advance: 400,
  cattleFeedAmount: 300,
  other1Amount: 100,
  other2Amount: 50,
  other3Amount: 60,
  awshadAmount: 40,
  pashuVimaAmount: 30,
  advanceDeduction: 0,
  cattleFeedDeduction: 0,
  other1Deduction: 0,
  other2Deduction: 0,
  other3Deduction: 0,
  awshadDeduction: 0,
  pashuVimaDeduction: 0,
  ...over,
});

describe("Farmer Deduction charges", () => {
  it("bonus is litres x rate, then fixed and Seva Shulak, before any debt", () => {
    const charges = chargesOf(row());
    expect(charges).toEqual({ bonus: 100, fixed: 20, seva_shulak: 30, total: 150, overflow: 0, availableForDebts: 900 });
  });

  it("charges nothing without milk, Seva Shulak included", () => {
    const charges = chargesOf(row({ billAmount: 0, quantity: 0, travelCommissionAmount: 0 }));
    expect(charges.total).toBe(0);
    expect(charges.seva_shulak).toBe(0);
    expect(charges.overflow).toBe(0);
  });

  it("a finalized bill keeps the charges it was saved with", () => {
    // The bonus rate changed after the bill was saved: the saved figures still count
    const charges = chargesOf(row({ bonusRate: 5, savedCharges: { bonus: 100, fixed: 20, seva_shulak: 30 } }));
    expect(charges.bonus).toBe(100);
    expect(charges.total).toBe(150);
    expect(charges.availableForDebts).toBe(900);
  });

  it("reads the stored charges of a saved bill, and none from an older bill", () => {
    expect(storedChargesOf({ bonus_amount: "100.00", fixed_amount: "20", seva_shulak_amount: null }))
      .toEqual({ bonus: 100, fixed: 20, seva_shulak: 0 });
    expect(storedChargesOf({ advance_total: 10 })).toBeNull();
    expect(storedChargesOf({ bonus_amount: null, fixed_amount: "", seva_shulak_amount: undefined })).toBeNull();
    expect(storedChargesOf(undefined)).toBeNull();
  });
});

describe("Farmer Deduction allocation", () => {
  it("deducts the debts in the default order out of what the charges leave", () => {
    const deducted = allocatedDeductions(row(), DEFAULT_PRIORITY);
    // 900 left: cattle feed 300, advance 400, other1 100, other2 50, other3 50 of 60
    expect(deducted).toEqual({
      cattleFeedDeduction: 300,
      advanceDeduction: 400,
      other1Deduction: 100,
      other2Deduction: 50,
      other3Deduction: 50,
      awshadDeduction: 0,
      pashuVimaDeduction: 0,
    });
    const farmer = { ...row(), ...deducted };
    expect(finalAmountOf(farmer)).toBe(0);
    expect(remainingAfterBill(farmer, "other3")).toBe(10);
    expect(remainingAfterBill(farmer, "awshad")).toBe(40);
    expect(remainingAfterBill(farmer, "pashu_vima")).toBe(30);
    expect(remainingAfterBill(farmer, "advance")).toBe(0);
  });

  it("follows the VLC's own order", () => {
    const priority = ["awshad", "pashu_vima", "other3", "advance", "cattlefeed", "other1", "other2"];
    const deducted = allocatedDeductions(row({ billAmount: 300, travelCommissionAmount: 0 }), priority);
    // 300 - 150 charges = 150: awshad 40, vima 30, other3 60, advance 20
    expect(deducted.awshadDeduction).toBe(40);
    expect(deducted.pashuVimaDeduction).toBe(30);
    expect(deducted.other3Deduction).toBe(60);
    expect(deducted.advanceDeduction).toBe(20);
    expect(deducted.cattleFeedDeduction).toBe(0);
    expect(deducted.other1Deduction).toBe(0);
  });

  it("charges the milk cannot cover go to advance remaining, net payable stays at 0", () => {
    // milk 100: bonus 50 x 1 + fixed 40 + seva 30 = 120, 20 short
    const farmer = row({ billAmount: 100, quantity: 50, travelCommissionAmount: 0, bonusFixedRate: 40 });
    const deducted = allocatedDeductions(farmer, DEFAULT_PRIORITY);
    expect(Object.values(deducted).every((v) => v === 0)).toBe(true);
    const billed = { ...farmer, ...deducted };
    expect(finalAmountOf(billed)).toBe(0);
    expect(remainingAfterBill(billed, "advance")).toBe(420);
    expect(remainingAfterBill(billed, "cattlefeed")).toBe(300);
  });

  it("leaves everything owed when there is no milk", () => {
    const farmer = row({ billAmount: 0, quantity: 0, travelCommissionAmount: 0 });
    const deducted = allocatedDeductions(farmer, DEFAULT_PRIORITY);
    expect(Object.values(deducted).every((v) => v === 0)).toBe(true);
    expect(remainingAfterBill({ ...farmer, ...deducted }, "advance")).toBe(400);
  });
});

describe("Farmer Deduction input cap", () => {
  it("caps a deduction at what the charges and the other deductions leave", () => {
    const farmer = row({ cattleFeedDeduction: 300, advanceDeduction: 400, awshadDeduction: 40 });
    // 900 available - 300 - 40 (advance itself left out) = 560
    expect(maxDeductionFor(farmer, "advanceDeduction")).toBe(560);
    // 900 - 300 - 400 = 200 for Awshad
    expect(maxDeductionFor(farmer, "awshadDeduction")).toBe(200);
  });

  it("never goes below 0", () => {
    const farmer = row({ billAmount: 100, quantity: 50, travelCommissionAmount: 0, cattleFeedDeduction: 0 });
    expect(maxDeductionFor(farmer, "other3Deduction")).toBe(0);
  });
});

describe("Farmer Deduction save", () => {
  it("sends the bonus amount, not the per-litre rate", () => {
    const figures = billSaveFigures(row({ bonusRate: 1.5 }));
    expect(figures.bonus_amount).toBe(150);
    expect(figures.fixed_amount).toBe(20);
    expect(figures.seva_shulak_amount).toBe(30);
  });

  it("sends every head's total and remaining, and the bill heads marker", () => {
    const farmer = { ...row(), ...allocatedDeductions(row(), DEFAULT_PRIORITY) };
    const figures = billSaveFigures(farmer);
    expect(figures).toMatchObject({
      milk_total: 1000,
      travel_commission: 50,
      advance_total: 400,
      cattlefeed_total: 300,
      other1_total: 100,
      other2_total: 50,
      other3_total: 50,
      awshad_total: 0,
      pashu_vima_total: 0,
      advance_remaining: 0,
      cattlefeed_remaining: 0,
      other1_remaining: 0,
      other2_remaining: 0,
      other3_remaining: 10,
      awshad_remaining: 40,
      pashu_vima_remaining: 30,
      net_payable: 0,
      bill_heads_version: 1,
    });
  });

  it("net payable is milk + travel - charges - debts", () => {
    const farmer = row({ advanceDeduction: 100, awshadDeduction: 40 });
    // 1000 + 50 - 150 - 140 = 760
    expect(billSaveFigures(farmer).net_payable).toBe(760);
    expect(billSaveFigures(farmer).advance_remaining).toBe(300);
    expect(billSaveFigures(farmer).awshad_remaining).toBe(0);
  });
});
