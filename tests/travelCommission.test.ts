import { describe, expect, it } from "vitest";
import { buildCommissionLookup, computeTravelCommission, travelCommissionOnBill } from "@/utils/travelCommission";

describe("travel commission effective dates", () => {
  it("uses the earlier rate for an ungenerated cycle before a newer rate starts", () => {
    const lookup = buildCommissionLookup([
      { farmer_id: "0001", type: "Commission", amount: "3", effective_from: "2026-11-21" },
      { farmer_id: "0001", type: "Commission", amount: "2", effective_from: "2026-11-11" },
    ]);

    const beforeChange = computeTravelCommission(
      lookup,
      "0001",
      { cow: 100, buffalo: 0 },
      new Date(2026, 10, 20)
    );
    const onChangeDate = computeTravelCommission(
      lookup,
      "0001",
      { cow: 100, buffalo: 0 },
      new Date(2026, 10, 21)
    );

    expect(beforeChange.total).toBe(200);
    expect(onChangeDate.total).toBe(300);
  });

  it("does not pay the VLC rate before a farmer-specific rate takes effect", () => {
    const lookup = buildCommissionLookup([
      { farmer_id: "0001", milk_type: "Cow", type: "Commission", amount: "3", effective_from: "2026-11-21" },
      { type: "Commission", amount: "2", effective_from: "2026-11-11" },
    ]);

    const beforeChange = computeTravelCommission(
      lookup,
      "0001",
      { cow: 100, buffalo: 0 },
      new Date(2026, 10, 20)
    );

    expect(beforeChange.total).toBe(0);
  });
});

describe("a rate starting on the 11th, as the server sends it", () => {
  it("does not apply to the bill ending on the 10th", () => {
    const lookup = buildCommissionLookup([
      { farmer_id: "0001", type: "Commission", amount: "3", effective_from: "2026-12-10T18:30:00.000Z" },
      { farmer_id: "0001", type: "Commission", amount: "2", effective_from: "2026-11-30T18:30:00.000Z" },
    ]);
    const on = (day: number) => computeTravelCommission(lookup, "0001", { cow: 100, buffalo: 0 }, new Date(2026, 11, day)).total;
    expect([on(10), on(11)]).toEqual([200, 300]);
  });
});

describe("VLC commission stays off the farmer's bill", () => {
  const END = new Date(2026, 10, 20);
  const vlcOnly = buildCommissionLookup([
    { farmer_id: null, type: "Commission", amount: "2", effective_from: "2026-11-01" },
    { farmer_id: "", milk_type: "Cow", type: "Commission", amount: "1", effective_from: "2026-11-01" },
  ]);
  const qty = { cow: 100, buffalo: 0 };
  // 4000 milk - 500 advance - 50 charges
  const bill = { is_finalized: 1, milk_total: 4000, advance_total: 500, bonus_amount: 50, net_payable: 3450 };

  it("pays a farmer nothing from VLC entries", () => {
    expect(computeTravelCommission(vlcOnly, "0001", qty, END).total).toBe(0);
    expect(computeTravelCommission(vlcOnly, "", qty, END).total).toBe(0);
    expect(travelCommissionOnBill(vlcOnly, "0001", qty, END).amount).toBe(0);
  });

  it("pays only the farmer's own rate when both exist, and only on the milk type it is for", () => {
    const both = buildCommissionLookup([
      { farmer_id: null, type: "Commission", amount: "2", effective_from: "2026-11-01" },
      { farmer_id: "0001", milk_type: "Cow", type: "Commission", amount: "0.5", effective_from: "2026-11-01" },
    ]);
    expect(computeTravelCommission(both, "0001", { cow: 100, buffalo: 40 }, END).total).toBe(50);
    expect(computeTravelCommission(both, "0002", { cow: 100, buffalo: 40 }, END).total).toBe(0);
  });

  it("a bill that recorded its commission keeps it, with the matching breakdown", () => {
    const r = travelCommissionOnBill(vlcOnly, "0001", qty, END, { ...bill, travel_commission: "100.00", net_payable: 3550 });
    expect([r.amount, r.commission.cow, r.matchesBill]).toEqual([100, 100, true]);
    expect(travelCommissionOnBill(vlcOnly, "0001", qty, END, { ...bill, travel_commission: 0 }).amount).toBe(0);
  });

  it("a finalized bill with none recorded shows the VLC rate only if its net payable includes it", () => {
    expect(travelCommissionOnBill(vlcOnly, "0001", qty, END, { ...bill, net_payable: 3550 }).amount).toBe(100);
    expect(travelCommissionOnBill(vlcOnly, "0001", qty, END, bill).amount).toBe(0);
    expect(travelCommissionOnBill(vlcOnly, "0001", qty, END, { ...bill, is_finalized: 0, net_payable: 3550 }).amount).toBe(0);
  });
});
