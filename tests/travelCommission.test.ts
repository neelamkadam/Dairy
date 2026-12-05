import { describe, expect, it } from "vitest";
import { buildCommissionLookup, computeTravelCommission } from "@/utils/travelCommission";

describe("travel commission effective dates", () => {
  it("uses the earlier rate for an ungenerated cycle before a newer rate starts", () => {
    const lookup = buildCommissionLookup([
      { type: "Commission", amount: "3", effective_from: "2026-11-21" },
      { type: "Commission", amount: "2", effective_from: "2026-11-11" },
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

  it("falls back to the VLC rate until a farmer-specific rate takes effect", () => {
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

    expect(beforeChange.total).toBe(200);
  });
});
