import { describe, expect, it } from "vitest";
import { generateTemplateDetailedHorizontal } from "@/templates/FarmerBillInvoiceTemplate";

/**
 * Since December 2026 each pour is its own collection row, so a farmer can
 * have two rows in one shift. The detailed format keeps one line per shift:
 * it must add them up, not show only the last one.
 */
describe("detailed horizontal bill: two pours in one shift", () => {
  const pour = (liters: number, fat: number, snf: number, rate: number) => ({
    date: "2026-12-19T01:12:10.000Z",
    shift: "Morning",
    type: "Cow",
    liters,
    fat,
    snf,
    clr: 28,
    rate,
    amount: liters * rate,
  });

  const render = (data: any[]) =>
    generateTemplateDetailedHorizontal({
      dairyName: "Dairy",
      farmerCode: "0012",
      farmerName: "Ram",
      fromDate: "19-12-2026",
      toDate: "19-12-2026",
      milkType: "Cow",
      data,
      payments: [],
    } as any, "en");

  /** The cells of the day's line (not the totals): date, then the morning's litres, FAT, SNF, rate, amount. */
  const dayLine = (html: string) => {
    const row = html.split("<tr").find((tr) => tr.includes(">19/12</td>"));
    expect(row).toBeDefined();
    return [...row!.matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map((m) => m[1].trim()).slice(0, 6);
  };

  it("shows the shift's litres and amount added, and FAT/SNF/rate averaged by litres", () => {
    const html = render([pour(5, 4.0, 8.5, 40), pour(2, 6.0, 9.0, 50)]);

    // 5 + 2 litres; (5 x 4.0 + 2 x 6.0) / 7; (5 x 8.5 + 2 x 9.0) / 7; (5 x 40 + 2 x 50) / 7; 200 + 100
    expect(dayLine(html)).toEqual(["19/12", "7.0", "4.6", "8.6", "42.86", "300.00"]);
  });

  it("reads a shift of one row exactly as before", () => {
    const html = render([pour(5, 4.0, 8.5, 40)]);

    expect(dayLine(html)).toEqual(["19/12", "5.0", "4.0", "8.5", "40.00", "200.00"]);
  });
});
