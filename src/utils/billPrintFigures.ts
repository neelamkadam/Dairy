// Same file as the Doodh Setu app (playStore-DoodhSetu/src/utils/billPrintFigures.ts) so the app and
// the web work bills out the same way. Keep the two in step.
//
// What a printed farmer bill shows for the new heads (Other3 / Awshad / Pashu Vima),
// Seva Shulak and travel commission -- shared by the PDF formats and the thermal
// print, so every format prints the same figures.
//
// Charges: the saved bill's own bonus_amount / fixed_amount / seva_shulak_amount
// when it has them (bills saved since these columns exist), so a reprint shows what
// was charged even after a rate changed. Older bills fall back to working them out.

import {
  NEW_DEBT_HEADS,
  headLabel,
  canonicalDebtHead,
  billCharges,
  round2,
  type BillHeadConfig,
  type NewDebtHead,
} from './billHeads';

export interface PrintedHeadRow {
  head: NewDebtHead;
  label: string;
  /** remaining after the previous bill */
  previous: number;
  /** taken during this cycle, less what was repaid */
  taken: number;
  /** deducted on this bill */
  deducted: number;
  /** previous + taken - deducted (what carries to the next bill) */
  remaining: number;
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const sameFarmer = (a: unknown, b: unknown) => String(a ?? '').trim() === String(b ?? '').trim();

/** Rows to print: heads switched on, or with any money on them. */
const visible = (rows: PrintedHeadRow[], config: BillHeadConfig | null) =>
  rows.filter((r) => config?.heads?.[r.head]?.enabled || [r.previous, r.taken, r.deducted, r.remaining].some((v) => Math.abs(v) > 0.004));

/**
 * New-head rows from the bill summary (GET /payments/getdairybillsummary), the
 * source Format 2 / Format 3 use for the other heads: taken = this cycle's
 * deductions[head] less received[head], deducted = the saved bill's {head}_total,
 * previous = the last finalized bill's {head}_remaining.
 */
export const newHeadRowsFromSummary = (
  summaryGroups: any[] | undefined,
  farmerCode: string,
  config: BillHeadConfig | null,
  language = 'en'
): PrintedHeadRow[] => {
  const entries = (Array.isArray(summaryGroups) ? summaryGroups : [])
    .map((g) => (g?.farmers || []).find((f: any) => sameFarmer(f.farmer_id, farmerCode)))
    .filter(Boolean);
  const billEntry: any = entries[0];
  const rows = NEW_DEBT_HEADS.map((head) => {
    const taken = round2(entries.reduce((s: number, e: any) => s + num(e?.deductions?.[head]) - num(e?.received?.[head]), 0));
    const previous = num(billEntry?.previous_bill?.[`${head}_remaining`]);
    const deducted = num(billEntry?.from_bills?.[`${head}_total`]);
    return { head, label: headLabel(config, head, language), previous, taken, deducted, remaining: round2(previous + taken - deducted) };
  });
  return visible(rows, config);
};

/**
 * New-head rows from a farmer-report entry (GET /bill/farmer-report), the source
 * Format 1 and the thermal print use: payments in the cycle, the saved bill
 * (current_bill) and the previous bill.
 */
export const newHeadRowsFromReport = (
  farmer: any,
  config: BillHeadConfig | null,
  language = 'en'
): PrintedHeadRow[] => {
  const payments: any[] = farmer?.payments || [];
  const rows = NEW_DEBT_HEADS.map((head) => {
    const mine = payments.filter((p) => canonicalDebtHead(p?.payment_type) === head);
    const taken = round2(mine.reduce((s, p) => s + num(p?.amount_taken) - num(p?.received), 0));
    const previous = num(farmer?.previous_bill?.[`${head}_remaining`]);
    const deducted = num(farmer?.current_bill?.[`${head}_total`]);
    return { head, label: headLabel(config, head, language), previous, taken, deducted, remaining: round2(previous + taken - deducted) };
  });
  return visible(rows, config);
};

export interface PrintedCharges {
  bonus: number;
  fixed: number;
  seva_shulak: number;
  travel: number;
  /** bonus + fixed + seva_shulak */
  total: number;
  /** true when the amounts are the saved bill's own */
  fromBill: boolean;
}

/**
 * The charges a printed bill shows.
 *   savedBill: the saved bill row (current_bill / from_bills); its *_amount columns win
 *   bonusRate / fixedAmount: the bonus entry used for bills saved before those columns
 *   sevaShulak: seva_shulak_info.amount for bills saved before those columns
 */
export const chargesForPrint = ({
  savedBill,
  milkTotal,
  litres,
  bonusRate,
  fixedAmount,
  sevaShulak,
}: {
  savedBill?: any;
  milkTotal: number;
  litres: number;
  bonusRate?: unknown;
  fixedAmount?: unknown;
  sevaShulak?: unknown;
}): PrintedCharges => {
  const travel = round2(num(savedBill?.travel_commission));
  const stored = (col: string) => savedBill?.[col] !== undefined && savedBill?.[col] !== null && savedBill?.[col] !== '';
  if (stored('bonus_amount') || stored('fixed_amount') || stored('seva_shulak_amount')) {
    const bonus = round2(num(savedBill.bonus_amount));
    const fixed = round2(num(savedBill.fixed_amount));
    const seva = round2(num(savedBill.seva_shulak_amount));
    return { bonus, fixed, seva_shulak: seva, travel, total: round2(bonus + fixed + seva), fromBill: true };
  }
  const c = billCharges({ milkTotal, litres, bonusRate, fixedAmount, sevaShulak, travelCommission: travel });
  return { bonus: c.bonus, fixed: c.fixed, seva_shulak: c.seva_shulak, travel, total: c.total, fromBill: false };
};
