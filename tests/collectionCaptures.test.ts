import { describe, expect, it } from "vitest";
import {
  captureSummary,
  captureTimeLabel,
  capturesOfType,
  editedLabel,
  parseCaptureTime,
  weighingIsTested,
} from "@/utils/collectionCaptures";

describe("collection captures", () => {
  it("shows a server DATETIME sent as UTC on the IST clock", () => {
    // 01:12 UTC is 06:42 IST
    expect(captureTimeLabel({ created_at: "2026-12-19T01:12:10.000Z" })).toBe("06:42 AM");
  });

  it("reads an IST wall clock as IST, not as browser time", () => {
    expect(captureTimeLabel({ created_at: "2026-12-19 18:05:00" })).toBe("06:05 PM");
    expect(parseCaptureTime("2026-12-19 06:42:10")).toBe(Date.parse("2026-12-19T01:12:10Z"));
    expect(captureTimeLabel({})).toBe("");
  });

  it("tags a capture edited by hand, with the day when it was another day", () => {
    expect(editedLabel({ created_at: "2026-12-19T01:12:10.000Z", edited_at: null })).toBeNull();
    expect(editedLabel({ created_at: "2026-12-19T01:12:10.000Z", edited_at: "2026-12-19T03:42:30.000Z" }))
      .toBe("Edited 09:12 AM");
    expect(editedLabel({ created_at: "2026-12-19 06:42:10", edited_at: "2026-12-20 10:05:00" }))
      .toBe("Edited 20-12 10:05 AM");
  });

  it("keeps one milk type, in the order the pours were taken", () => {
    const rows = [
      { id: 3, type: "Cow", created_at: "2026-12-19 07:05:00" },
      { id: 1, type: "cow", created_at: "2026-12-19 06:42:10" },
      { id: 2, type: "Buffalo", created_at: "2026-12-19 06:50:00" },
    ];
    expect(capturesOfType(rows, "Cow").map((r) => r.id)).toEqual([1, 3]);
    expect(capturesOfType(null, "Cow")).toEqual([]);
  });

  it("summarises a capture for the pick list", () => {
    expect(captureSummary({ created_at: "2026-12-19 06:42:10", quantity: "5.00", fat: "4.05", snf: "8.5", amount: 200 }))
      .toBe("06:42 AM • 5L • FAT 4.0 • SNF 8.5 • ₹200.00");
    expect(captureSummary({ qty: 1.5, fat: 6, snf: 9, rate: 50 })).toBe("1.5L • FAT 6.0 • SNF 9.0 • ₹75.00");
  });
});

describe("a CC weighing already tested", () => {
  const weighing = (overrides: Record<string, unknown> = {}) => ({
    id: 1, farmer_id: "0012", quantity: "5.00", type: "cow", collection_id: null, ...overrides,
  });
  const collection = (id: number, overrides: Record<string, unknown> = {}) => ({
    id, farmer_id: "0012", quantity: "5.00", type: "Cow", ...overrides,
  });

  it("is tested when linked to its collection", () => {
    expect(weighingIsTested(weighing({ collection_id: 40 }), [], new Set())).toBe(true);
  });

  it("counts an older, unlinked test by farmer, milk and quantity, as before", () => {
    expect(weighingIsTested(weighing(), [collection(40)], new Set())).toBe(true);
    expect(weighingIsTested(weighing(), [collection(40, { quantity: "2.00" })], new Set())).toBe(false);
    expect(weighingIsTested(weighing(), [collection(40, { farmer_id: "0013" })], new Set())).toBe(false);
  });

  it("does not count a collection another weighing was tested into", () => {
    expect(weighingIsTested(weighing({ id: 2 }), [collection(40)], new Set(["40"]))).toBe(false);
  });
});
