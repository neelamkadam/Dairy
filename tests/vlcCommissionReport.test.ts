import { describe, expect, it, vi } from "vitest";

vi.mock("@/services/reportsApi", () => ({ reportsApi: {} }));
vi.mock("@/services/createDairyApi", () => ({ createDairyApi: {} }));

import { latestVlcCommission } from "@/utils/vlcCommissionNeft";

describe("the one VLC rate used by the VLC Commission Report and NEFT", () => {
  const vlc = {
    total_quantity: "1000.00",
    commissions: [
      { type: "Commission", amount: "3.00", effective_from: "2026-12-21" },
      { type: "Commission", amount: "2.00", effective_from: "2026-12-11" },
      { type: "Fixed", amount: "500.00", effective_from: "2026-11-01" },
    ],
  };

  it("is the latest one in effect by the end date", () => {
    expect(latestVlcCommission(vlc, "2026-12-31").amount).toBe("3.00");
    expect(latestVlcCommission(vlc, "2026-12-21").amount).toBe("3.00");
    expect(latestVlcCommission(vlc, "2026-12-20").amount).toBe("2.00");
    expect(latestVlcCommission(vlc, "2026-12-10").type).toBe("Fixed");
  });

  it("a rate starting on the 11th, as the server sends it, does not apply to a period ending on the 10th", () => {
    const sent = { commissions: [
      { type: "Commission", amount: "3.00", effective_from: "2026-12-10T18:30:00.000Z" },
      { type: "Commission", amount: "2.00", effective_from: "2026-11-30T18:30:00.000Z" },
    ] };
    expect(latestVlcCommission(sent, "2026-12-10").amount).toBe("2.00");
    expect(latestVlcCommission(sent, "2026-12-11").amount).toBe("3.00");
  });

  it("is none before the first entry starts, or without entries", () => {
    expect(latestVlcCommission(vlc, "2026-10-31")).toBeNull();
    expect(latestVlcCommission({ commissions: [] }, "2026-12-31")).toBeNull();
  });
});
