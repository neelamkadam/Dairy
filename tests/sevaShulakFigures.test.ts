import { describe, it, expect } from "vitest";
import { overrideEntries, overridesByFarmer } from "@/pages/Master/sevaShulakFigures";

describe("Seva Shulak own amounts", () => {
  const rows = [
    { id: 1, farmer_id: "0001", amount: "30.00", effective_from: "2026-10-01" },
    { id: 5, farmer_id: "0001", amount: "40.00", effective_from: "2026-11-01" },
    { id: 3, farmer_id: "0001", amount: "35.00", effective_from: "2026-11-15" }, // older save, earlier id
    { id: 7, farmer_id: "0001", amount: "50.00", effective_from: "2026-12-01" },
    { id: 2, farmer_id: "0002", amount: "0", effective_from: "2026-09-01" },
  ];

  it("in effect today: the newest saved (highest id) dated today or earlier", () => {
    const by = overridesByFarmer(rows, "2026-11-29");
    expect(by.of("0001").current?.id).toBe(5);
    expect(by.of("0001").upcoming?.id).toBe(7);
    expect(by.of("0002").current?.amount).toBe("0");
    expect(by.of("0002").upcoming).toBeNull();
  });

  it("treats '1' and '0001' as the same farmer", () => {
    const by = overridesByFarmer(rows, "2026-11-29");
    expect(by.of("1").current?.id).toBe(5);
    expect(by.of(2).current?.id).toBe(2);
  });

  it("a farmer with none pays the VLC amount", () => {
    const by = overridesByFarmer(rows, "2026-11-29");
    expect(by.of("0003")).toEqual({ current: null, upcoming: null });
  });
});

describe("Seva Shulak entries to save", () => {
  it("skips blanks, keeps 0, pads the farmer id, rounds to paise", () => {
    expect(overrideEntries({ "1": "25", "0002": "", "0003": "0", "A7": " 12.345 " })).toEqual({
      entries: [
        { farmer_id: "0001", amount: 25 },
        { farmer_id: "0003", amount: 0 },
        { farmer_id: "A7", amount: 12.35 },
      ],
      error: null,
    });
  });

  it("refuses a negative, too large or non-number amount", () => {
    for (const bad of ["-1", "1000001", "abc"]) {
      const out = overrideEntries({ "0001": bad });
      expect(out.entries).toEqual([]);
      expect(out.error).toMatch(/farmer 0001/);
    }
  });
});
