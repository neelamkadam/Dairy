/**
 * What the web farmer bill formats print for Other3 / Awshad / Pashu Vima and the
 * charges (bonus, fixed, Seva Shulak), from a farmer entry of GET /bill/farmer-report:
 * payments in the cycle, the saved bill (current_bill), the previous bill, the bonus
 * entry, seva_shulak_info and the VLC's bill_heads. Uses the same rules as the app's
 * printed bills (utils/billPrintFigures).
 */
import { chargesForPrint, newHeadRowsFromReport, type PrintedCharges, type PrintedHeadRow } from "@/utils/billPrintFigures";
import { headLabel, netPayableOf, parseBillHeadConfig, round2, type BillHeadConfig } from "@/utils/billHeads";

export interface BillHeadsPrintInput {
  payments?: any[];
  current_bill?: any;
  previous_bill?: any;
  bonus_deduction_info?: { bonus_amount?: number | string; fixed_amount?: number | string } | null;
  seva_shulak_info?: { amount?: number | string } | null;
  bill_heads?: BillHeadConfig | null;
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const configOf = (d: BillHeadsPrintInput) => (d.bill_heads ? parseBillHeadConfig(d.bill_heads) : null);

/** Rows for the heads switched on or with money on them, in the fixed order. */
export const printedNewHeadRows = (d: BillHeadsPrintInput, language: string): PrintedHeadRow[] =>
  newHeadRowsFromReport(
    { payments: d.payments, previous_bill: d.previous_bill, current_bill: d.current_bill },
    configOf(d),
    language
  );

/**
 * The charges: the saved bill's own amounts when it has them, else the bonus entry
 * (rate x litres, fixed) and Seva Shulak. None without milk.
 */
export const printedCharges = (d: BillHeadsPrintInput, milkTotal: number, litres: number): PrintedCharges =>
  chargesForPrint({
    savedBill: d.current_bill,
    milkTotal,
    litres,
    bonusRate: d.bonus_deduction_info?.bonus_amount,
    fixedAmount: d.bonus_deduction_info?.fixed_amount,
    sevaShulak: d.seva_shulak_info?.amount,
  });

/** The rate to print next to the bonus: the entry's, unless the saved bonus says otherwise. */
export const printedBonusRate = (charges: PrintedCharges, entryRate: unknown, litres: number) => {
  const rate = num(entryRate);
  if (Math.abs(rate * litres - charges.bonus) < 0.01 || litres <= 0) return rate;
  return round2(charges.bonus / litres);
};

/** The VLC's name for Seva Shulak in the bill's language. */
export const sevaShulakLabel = (d: BillHeadsPrintInput, language: string) =>
  headLabel(configOf(d), "seva_shulak", language);

/**
 * Net payable: the saved bill's net_payable when there is one (it already holds the
 * travel commission and every deduction), else milk + travel - charges - debts,
 * never below 0.
 */
export const printedNetPayable = (
  d: BillHeadsPrintInput,
  milkTotal: number,
  travel: number,
  chargesTotal: number,
  debtsDeducted: number
) => {
  const saved = d.current_bill?.net_payable;
  if (saved !== undefined && saved !== null && saved !== "") return num(saved);
  return netPayableOf(milkTotal, travel, chargesTotal, debtsDeducted);
};
