import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/services/deductionApi", () => ({
  deductionApi: { getAllFarmersBalance: vi.fn(), getBillDetailsByFarmers: vi.fn(), getFinalizedBills: vi.fn() },
}));
vi.mock("@/services/bonusApi", () => ({
  bonusApi: { getBonusDeductions: vi.fn(), createBonusDeductionLog: vi.fn() },
}));
vi.mock("@/services/vlcCommissionApi", () => ({
  vlcCommissionApi: { getByVlcc: vi.fn() },
}));
vi.mock("@/services/billApi", () => ({
  billApi: { generateBills: vi.fn() },
}));

import { deductionApi } from "@/services/deductionApi";
import { bonusApi } from "@/services/bonusApi";
import { vlcCommissionApi } from "@/services/vlcCommissionApi";
import { billApi } from "@/services/billApi";
import { loadVlcBill, generateVlcBill, HEAD_FIELDS } from "@/pages/Billing/vlcBill";

const START = new Date(2026, 10, 1);
const END = new Date(2026, 10, 10);

const ZERO_HEADS = { advance: 0, cattle_feed: 0, other1: 0, other2: 0, other3: 0, awshad: 0, pashu_vima: 0 };

/** One farmer's bill-summary entry (one day). */
const entry = (o: any = {}) => ({
  farmer_id: "0001",
  farmer_name: "Test",
  milk_total: 0,
  quantity: 0,
  qty_breakup: { cow: 0, buffalo: 0 },
  total_received: 0,
  net_payable: 0,
  ...o,
  deductions: { ...ZERO_HEADS, total: 0, ...(o.deductions || {}) },
  received: { ...ZERO_HEADS, ...(o.received || {}) },
  from_bills: o.from_bills ?? null,
  previous_bill: o.previous_bill ?? null,
});

function setUp({
  entries,
  billHeads = {},
  bonus = [],
  billDetails = [],
  commission = [],
}: { entries: any[]; billHeads?: any; bonus?: any[]; billDetails?: any[]; commission?: any[] }) {
  vi.mocked(deductionApi.getAllFarmersBalance).mockResolvedValue({
    data: { success: true, data: [{ date: "2026-11-01", farmers: entries }], bill_heads: billHeads },
  } as any);
  vi.mocked(deductionApi.getBillDetailsByFarmers).mockResolvedValue({ data: { data: billDetails } } as any);
  vi.mocked(bonusApi.getBonusDeductions).mockResolvedValue({ data: { data: bonus } } as any);
  vi.mocked(vlcCommissionApi.getByVlcc).mockResolvedValue({ data: { data: commission } } as any);
}

const deductionsOf = (f: any) =>
  Object.fromEntries(Object.entries(HEAD_FIELDS).map(([head, fields]) => [head, f[fields.deduction]]));
const remainingOf = (f: any) =>
  Object.fromEntries(Object.entries(HEAD_FIELDS).map(([head, fields]) => [head, f[fields.display]]));

beforeEach(() => vi.clearAllMocks());

describe("loadVlcBill: the design example", () => {
  // Milk 120 L / ₹4,800. Bonus 0.50/L + Fixed 20 + Seva Shulak 30 = ₹110, leaving ₹4,690
  // for ₹5,050 of debts, shared out in the default order.
  const example = (billHeads: any = {
    heads: { other3: { enabled: true }, awshad: { enabled: true }, pashu_vima: { enabled: true }, seva_shulak: { enabled: true, default_amount: 25 } },
  }) =>
    setUp({
      entries: [
        entry({
          milk_total: 4800,
          quantity: 120,
          qty_breakup: { cow: 120, buffalo: 0 },
          deductions: { advance: 500, cattle_feed: 1000, awshad: 450 },
          received: { advance: 300 },
          previous_bill: {
            advance_remaining: 1800, cattlefeed_remaining: 500, other1_remaining: 300, other2_remaining: 0,
            other3_remaining: 200, awshad_remaining: 0, pashu_vima_remaining: 600,
          },
          seva_shulak_info: { amount: 30 },
        }),
      ],
      billHeads,
      bonus: [{ id: 5, farmer_id: "0001", effective_from: "2026-10-01", bonus_deduction: "0.50", fixed_deduction: "20.00" }],
    });

  it("charges first, then the debts in priority order; the unpaid Pashu Vima carries forward", async () => {
    example();
    const { farmers } = await loadVlcBill(12, START, END);
    const [f] = farmers;
    expect({ bonus: f.bonusAmount, fixed: f.fixedAmount, seva: f.sevaShulakAmount }).toEqual({ bonus: 60, fixed: 20, seva: 30 });
    expect(deductionsOf(f)).toEqual({
      cattlefeed: 1500, advance: 2000, other1: 300, other2: 0, other3: 200, awshad: 450, pashu_vima: 240,
    });
    expect(remainingOf(f)).toEqual({
      cattlefeed: 0, advance: 0, other1: 0, other2: 0, other3: 0, awshad: 0, pashu_vima: 360,
    });
    expect(f.finalAmount).toBe(0);
    expect(f.totalRemaining).toBe(360);
  });

  it("follows the VLC's saved order", async () => {
    example({ heads: { seva_shulak: { enabled: true } }, priority: ["pashu_vima", "awshad", "advance"], priority_saved: true });
    const { farmers } = await loadVlcBill(12, START, END);
    const [f] = farmers;
    // Pashu Vima 600, Awshad 450, Advance 2000 first; cattle feed gets what is left of 4,690
    expect(deductionsOf(f)).toMatchObject({ pashu_vima: 600, awshad: 450, advance: 2000, cattlefeed: 1500, other1: 140, other3: 0 });
    expect(f.finalAmount).toBe(0);
  });
});

describe("loadVlcBill: charges", () => {
  const oneFarmer = (o: any = {}) => entry({ milk_total: 1000, quantity: 25, qty_breakup: { cow: 25, buffalo: 0 }, ...o });

  it("bonus: the newest entry in effect by the bill end (an entry starting after it does not count yet)", async () => {
    setUp({
      entries: [oneFarmer()],
      bonus: [
        { id: 1, farmer_id: "0001", effective_from: "2026-10-01", bonus_deduction: "1.00", fixed_deduction: "5.00" },
        { id: 2, farmer_id: "0001", effective_from: "2026-11-10", bonus_deduction: "2.00", fixed_deduction: "0" },
        { id: 3, farmer_id: "0001", effective_from: "2026-11-11", bonus_deduction: "9.00", fixed_deduction: "9" },
      ],
    });
    const [f] = (await loadVlcBill(12, START, END)).farmers;
    expect(f.bonusRate).toBe(2);
    expect(f.bonusAmount).toBe(50);
    expect(f.fixedAmount).toBe(0);
    expect(f.finalAmount).toBe(950);
  });

  it("no milk in the cycle: no bonus, fixed or Seva Shulak", async () => {
    setUp({
      entries: [entry({ milk_total: 0, quantity: 0, seva_shulak_info: { amount: 30 }, deductions: { advance: 100 } })],
      bonus: [{ id: 1, farmer_id: "0001", effective_from: "2026-10-01", bonus_deduction: "1.00", fixed_deduction: "5.00" }],
    });
    const [f] = (await loadVlcBill(12, START, END)).farmers;
    expect([f.bonusAmount, f.fixedAmount, f.sevaShulakAmount]).toEqual([0, 0, 0]);
    expect(f.advanceDeduction).toBe(0);
    expect(f.advance_remaining_display).toBe(100);
    expect(f.finalAmount).toBe(0);
  });

  it("charges above milk + travel: net payable 0, the shortfall goes into advance remaining", async () => {
    setUp({
      entries: [oneFarmer({ milk_total: 100, quantity: 10, seva_shulak_info: { amount: 120 } })],
      bonus: [{ id: 1, farmer_id: "0001", effective_from: "2026-10-01", bonus_deduction: "1.00", fixed_deduction: "10" }],
    });
    const [f] = (await loadVlcBill(12, START, END)).farmers;
    // 10 + 10 + 120 = 140 charged against 100 of milk
    expect(f.finalAmount).toBe(0);
    expect(f.advance_remaining_display).toBe(40);
  });

  it("the farmer's own travel commission is paid on top", async () => {
    setUp({
      entries: [oneFarmer({ seva_shulak_info: { amount: 25 }, deductions: { other3: 100 } })],
      commission: [{ farmer_id: "0001", milk_type: null, type: "Commission", amount: "2", effective_from: "2026-01-01" }],
    });
    const [f] = (await loadVlcBill(12, START, END)).farmers;
    expect(f.travelCommissionAmount).toBe(50);
    expect(f.other3Deduction).toBe(100);
    // 1000 + 50 - 25 - 100
    expect(f.finalAmount).toBe(925);
  });

  it("uses the historical rate when a newer commission starts after the bill cycle", async () => {
    setUp({
      entries: [oneFarmer()],
      commission: [
        { farmer_id: "0001", milk_type: null, type: "Commission", amount: "3", effective_from: "2026-11-21" },
        { farmer_id: "0001", milk_type: null, type: "Commission", amount: "2", effective_from: "2026-11-11" },
      ],
    });

    const { farmers } = await loadVlcBill(12, new Date(2026, 10, 11), new Date(2026, 10, 20));

    expect(farmers[0].travelCommissionAmount).toBe(50);
  });

  it("the VLC's commission is not paid on a new or unfinalized bill, and a finalized bill keeps what it paid", async () => {
    const commission = [{ farmer_id: null, milk_type: null, type: "Commission", amount: "2", effective_from: "2026-01-01" }];
    setUp({ entries: [oneFarmer()], commission });
    let [f] = (await loadVlcBill(12, START, END)).farmers;
    expect([f.travelCommissionAmount, f.finalAmount]).toEqual([0, 1000]);

    setUp({ entries: [oneFarmer({ from_bills: { is_finalized: 0, travel_commission: 50 } })], commission });
    [f] = (await loadVlcBill(12, START, END)).farmers;
    expect([f.travelCommissionAmount, f.finalAmount]).toEqual([0, 1000]);

    setUp({ entries: [oneFarmer({ from_bills: { is_finalized: 1, travel_commission: 50 } })], commission });
    [f] = (await loadVlcBill(12, START, END)).farmers;
    expect(f.travelCommissionAmount).toBe(50);
    expect(f.finalAmount).toBe(1050);
  });

  it("a farmer with none of the new heads and no Seva Shulak: as before", async () => {
    setUp({ entries: [oneFarmer({ deductions: { advance: 300, other1: 50 } })] });
    const [f] = (await loadVlcBill(12, START, END)).farmers;
    expect(deductionsOf(f)).toEqual({ advance: 300, cattlefeed: 0, other1: 50, other2: 0, other3: 0, awshad: 0, pashu_vima: 0 });
    expect(f.finalAmount).toBe(650);
    expect(f.totalRemaining).toBe(0);
  });
});

describe("loadVlcBill: repayments and saved bills", () => {
  it("a repayment on a new head lowers what is owed on it", async () => {
    setUp({
      entries: [entry({
        milk_total: 1000, quantity: 25,
        deductions: { awshad: 300 }, received: { awshad: 100 },
        previous_bill: { advance_remaining: 0, cattlefeed_remaining: 0, other1_remaining: 0, other2_remaining: 0, awshad_remaining: 50 },
      })],
    });
    const [f] = (await loadVlcBill(12, START, END)).farmers;
    expect(f.awshadDeduction).toBe(250);
    expect(f.finalAmount).toBe(750);
  });

  it("a finalized bill shows what it was saved with, charges included", async () => {
    setUp({
      entries: [entry({ milk_total: 1000, quantity: 25, from_bills: { is_finalized: 1 }, seva_shulak_info: { amount: 99 } })],
      bonus: [{ id: 1, farmer_id: "0001", effective_from: "2026-10-01", bonus_deduction: "9.00", fixed_deduction: "9" }],
      billDetails: [{
        farmer_id: "0001", is_finalized: 1,
        advance_total: "0", advance_remaining: "0", cattlefeed_total: "0", cattlefeed_remaining: "0",
        other1_total: "0", other1_remaining: "0", other2_total: "0", other2_remaining: "0",
        other3_total: "0", other3_remaining: "0", awshad_total: "300", awshad_remaining: "150",
        pashu_vima_total: "0", pashu_vima_remaining: "0",
        bonus_amount: "25.00", fixed_amount: "5.00", seva_shulak_amount: "30.00",
      }],
    });
    const { farmers, isBillFinalized } = await loadVlcBill(12, START, END);
    const [f] = farmers;
    expect(isBillFinalized).toBe(true);
    expect([f.bonusAmount, f.fixedAmount, f.sevaShulakAmount]).toEqual([25, 5, 30]);
    expect(f.awshadDeduction).toBe(300);
    expect(f.awshad_remaining_display).toBe(150);
    expect(f.finalAmount).toBe(640);
  });
});

describe("loadVlcBill: random farmers", () => {
  it("never deducts more than owed or than milk + travel leaves; money in = money out", async () => {
    let seed = 3;
    const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    const money = (max: number) => Math.round(rand() * max * 100) / 100;
    for (let i = 0; i < 150; i++) {
      const prev: any = {};
      for (const h of ["advance", "cattlefeed", "other1", "other2", "other3", "awshad", "pashu_vima"]) prev[`${h}_remaining`] = money(1500);
      const milk = money(5000);
      setUp({
        entries: [entry({
          milk_total: milk, quantity: Math.round(rand() * 200),
          deductions: { advance: money(800), cattle_feed: money(800), other1: money(300), other3: money(300), awshad: money(300), pashu_vima: money(300) },
          previous_bill: prev,
          seva_shulak_info: { amount: money(50) },
        })],
        bonus: [{ id: 1, farmer_id: "0001", effective_from: "2026-01-01", bonus_deduction: String(money(2)), fixed_deduction: String(money(30)) }],
      });
      const [f] = (await loadVlcBill(12, START, END)).farmers;
      const charges = f.bonusAmount + f.fixedAmount + f.sevaShulakAmount;
      let deducted = 0;
      for (const [head, fields] of Object.entries(HEAD_FIELDS)) {
        const d = f[fields.deduction];
        expect(d).toBeGreaterThanOrEqual(0);
        expect(d).toBeLessThanOrEqual(f[fields.owed] + 0.001);
        // remaining = owed - deducted (advance also carries the charge overflow)
        const expected = f[fields.owed] - d + (head === "advance" ? f.chargeOverflow : 0);
        expect(Math.abs(f[fields.display] - expected)).toBeLessThan(0.011);
        deducted += d;
      }
      expect(f.finalAmount).toBeGreaterThanOrEqual(0);
      if (milk > 0) {
        expect(Math.abs(milk + f.chargeOverflow - charges - deducted - f.finalAmount)).toBeLessThan(0.011);
      }
    }
  });
});

describe("generateVlcBill", () => {
  it("saves the new heads, the charges and the travel commission", async () => {
    vi.mocked(billApi.generateBills).mockResolvedValue({ data: { billIds: [] } } as any);
    await generateVlcBill(12, START, END, [{
      farmer_id: "1", milk_total: 1000,
      advanceDeduction: 0, cattleFeedDeduction: 0, other1Deduction: 0, other2Deduction: 0,
      other3Deduction: 10, awshadDeduction: 20, pashuVimaDeduction: 30,
      other3_remaining_display: 1, awshad_remaining_display: 2, pashu_vima_remaining_display: 3,
      bonusAmount: 25, fixedAmount: 5, sevaShulakAmount: 30, travelCommissionAmount: 12, finalAmount: 880,
    }]);
    const [{ records }] = vi.mocked(billApi.generateBills).mock.calls[0] as any;
    expect(records[0]).toMatchObject({
      farmer_id: "0001",
      other3_total: 10, awshad_total: 20, pashu_vima_total: 30,
      other3_remaining: 1, awshad_remaining: 2, pashu_vima_remaining: 3,
      bonus_amount: 25, fixed_amount: 5, seva_shulak_amount: 30, travel_commission: 12, net_payable: 880,
    });
  });
});
