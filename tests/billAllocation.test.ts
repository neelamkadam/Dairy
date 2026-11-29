import { describe, it, expect } from "vitest";
import { allocateByPriority } from "@/utils/billAllocation";
import { DEFAULT_PRIORITY } from "@/utils/billHeads";

const ALL = ["cattlefeed", "advance", "other1", "other2", "other3", "awshad", "pashu_vima"] as const;

describe("allocateByPriority", () => {
  it("everything fits: every head as owed", () => {
    expect(allocateByPriority({ advance: 100, other3: 50 }, 500, DEFAULT_PRIORITY)).toEqual({ advance: 100, other3: 50 });
  });

  it("not enough: in the given order, a lower head only after the higher ones are paid", () => {
    expect(allocateByPriority({ advance: 300, cattlefeed: 300, pashu_vima: 300 }, 450, ["pashu_vima", "cattlefeed"]))
      .toEqual({ pashu_vima: 300, cattlefeed: 150, advance: 0 });
  });

  it("an order saved before the new heads still covers them, after the old ones", () => {
    expect(allocateByPriority({ advance: 100, awshad: 100 }, 150, ["advance", "cattlefeed", "other1", "other2"]))
      .toEqual({ advance: 100, awshad: 50 });
  });

  it("nothing available: every head 0", () => {
    expect(allocateByPriority({ advance: 100, other1: 5 }, -10, DEFAULT_PRIORITY)).toEqual({ advance: 0, other1: 0 });
  });

  it("random amounts: never more than owed or available, priority respected", () => {
    let seed = 9;
    const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    for (let i = 0; i < 1000; i++) {
      const owed: any = {};
      for (const h of ALL) owed[h] = Math.round(rand() * 300000) / 100;
      const available = Math.round(rand() * 1200000) / 100 - 500;
      const got: any = allocateByPriority(owed, available, DEFAULT_PRIORITY);
      const total = ALL.reduce((s, h) => s + owed[h], 0);
      const given = ALL.reduce((s, h) => s + got[h], 0);
      for (const h of ALL) {
        expect(got[h]).toBeGreaterThanOrEqual(0);
        expect(got[h]).toBeLessThanOrEqual(owed[h] + 1e-9);
      }
      expect(given).toBeLessThanOrEqual(Math.max(0, Math.max(available, total)) + 0.01);
      if (total > available) expect(Math.abs(given - Math.max(0, available))).toBeLessThan(0.011);
      let short = false;
      for (const h of DEFAULT_PRIORITY) {
        if (short) expect(got[h]).toBe(0);
        if (got[h] < owed[h] - 1e-9) short = true;
      }
    }
  });
});
