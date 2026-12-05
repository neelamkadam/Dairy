import { describe, it, expect } from "vitest";
import { bagsText, canAllot, ddmmyyyy, fmtKg, parseBags, parsePositive, splitBags, vlcTone } from "@/pages/Master/BansiCattleFeed/bansiFigures";

describe("Bansi stock display", () => {
  it("splits kg into whole bags and loose kg", () => {
    expect(splitBags(107, 50)).toEqual({ bags: 2, looseKg: 7 });
    expect(splitBags(75, 25)).toEqual({ bags: 3, looseKg: 0 });
    expect(splitBags(49.999, 50)).toEqual({ bags: 0, looseKg: 49.999 });
  });

  it("reads as bags plus loose kg", () => {
    expect(bagsText(107, 50)).toBe("2 bags + 7 kg");
    expect(bagsText(50, 50)).toBe("1 bag");
    expect(bagsText(7.5, 50)).toBe("7.5 kg");
    expect(bagsText(0, 50)).toBe("0 kg");
  });

  it("formats kg without trailing zeros and dates day first", () => {
    expect(fmtKg(10)).toBe("10 kg");
    expect(fmtKg(0.25)).toBe("0.25 kg");
    expect(ddmmyyyy("2026-11-21")).toBe("21-11-2026");
  });
});

describe("Bansi VLC state", () => {
  const vlc = { frozen: false, carry_over: null, balance_kg: 0 };
  const carry = { outstanding_kg: 7, cycle_start: "2026-11-11", cycle_end: "2026-11-20" };

  it("a frozen cycle outranks carry-over, which outranks stock", () => {
    expect(vlcTone({ ...vlc, frozen: true, carry_over: carry, balance_kg: 7 })).toBe("frozen");
    expect(vlcTone({ ...vlc, carry_over: carry, balance_kg: 7 })).toBe("carry");
    expect(vlcTone({ ...vlc, balance_kg: 20 })).toBe("stock");
    expect(vlcTone(vlc)).toBe("empty");
  });

  it("new bags only go where nothing is frozen or carried over", () => {
    expect(canAllot(vlc)).toBe(true);
    expect(canAllot({ ...vlc, balance_kg: 40 })).toBe(true); // a top-up inside the cycle is fine
    expect(canAllot({ ...vlc, frozen: true })).toBe(false);
    expect(canAllot({ ...vlc, carry_over: carry })).toBe(false);
  });
});

describe("Bansi inputs", () => {
  it("bags are whole numbers from 1", () => {
    expect(parseBags("3")).toBe(3);
    expect(parseBags("0")).toBeNull();
    expect(parseBags("2.5")).toBeNull();
    expect(parseBags("")).toBeNull();
  });

  it("rates and weights must be above 0", () => {
    expect(parsePositive("32.5")).toBe(32.5);
    expect(parsePositive("0")).toBeNull();
    expect(parsePositive("abc")).toBeNull();
    expect(parsePositive("60", 50)).toBeNull();
  });
});
