/**
 * Other3 / Awshad / Pashu Vima and Seva Shulak on the Dynamic Bill Cycle and Shubham
 * Milk Product pages. Each of those pages keeps its own way of working out a bill;
 * these helpers add the new heads to it the way the page already handles Other 2,
 * and Seva Shulak as a charge (none without milk; what the milk cannot cover goes into
 * advance remaining, as everywhere else).
 */
import { BILL_HEADS_VERSION, NEW_DEBT_HEADS, round2, type BillHeadConfig, type NewDebtHead } from "./billHeads";

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** The fields a page keeps per new head (same names as the other web bill pages). */
export const NEW_HEAD_PAGE_FIELDS: Record<NewDebtHead, { amount: string; deduction: string; remaining: string; payment: string }> = {
  other3: { amount: "other3Amount", deduction: "other3Deduction", remaining: "other3_remaining", payment: "paymentOther3" },
  awshad: { amount: "awshadAmount", deduction: "awshadDeduction", remaining: "awshad_remaining", payment: "paymentAwshad" },
  pashu_vima: { amount: "pashuVimaAmount", deduction: "pashuVimaDeduction", remaining: "pashu_vima_remaining", payment: "paymentPashuVima" },
};

type Row = Record<string, unknown> | null | undefined;

export interface PageCharges {
  bonus: number;
  fixed: number;
  seva_shulak: number;
  /** bonus + fixed + Seva Shulak */
  total: number;
  /** what the milk cannot cover: goes into advance remaining */
  overflow: number;
  /** what comes off the milk: total - overflow */
  applied: number;
}

/**
 * The charges a page takes: the bonus and fixed amounts it already works out (if any)
 * and Seva Shulak. No milk in the cycle: no charges.
 */
export const pageCharges = ({
  milkTotal,
  bonus = 0,
  fixed = 0,
  sevaShulak = 0,
}: {
  milkTotal: unknown;
  bonus?: unknown;
  fixed?: unknown;
  sevaShulak?: unknown;
}): PageCharges => {
  const milk = num(milkTotal);
  if (milk <= 0) return { bonus: 0, fixed: 0, seva_shulak: 0, total: 0, overflow: 0, applied: 0 };
  const b = round2(Math.max(0, num(bonus)));
  const f = round2(Math.max(0, num(fixed)));
  const s = round2(Math.max(0, num(sevaShulak)));
  const total = round2(b + f + s);
  const overflow = round2(Math.max(0, total - milk));
  return { bonus: b, fixed: f, seva_shulak: s, total, overflow, applied: round2(total - overflow) };
};

/** What the three new heads deduct on a farmer row. */
export const newHeadsDeducted = (farmer: Row) =>
  round2(NEW_DEBT_HEADS.reduce((sum, head) => sum + num(farmer?.[NEW_HEAD_PAGE_FIELDS[head].deduction]), 0));

/** The new heads' bill columns: deducted, and what is still owed (never below 0). */
export const newHeadBillFields = (farmer: Row, owedOf: (head: NewDebtHead) => number) =>
  Object.fromEntries(
    NEW_DEBT_HEADS.flatMap((head) => {
      const deducted = round2(num(farmer?.[NEW_HEAD_PAGE_FIELDS[head].deduction]));
      return [
        [`${head}_total`, deducted],
        [`${head}_remaining`, round2(Math.max(0, num(owedOf(head)) - deducted))],
      ];
    })
  ) as Record<string, number>;

/** The charges as billed and the marker telling the server this page knows the new heads. */
export const chargeBillFields = (charges: PageCharges) => ({
  bonus_amount: charges.bonus,
  fixed_amount: charges.fixed,
  seva_shulak_amount: charges.seva_shulak,
  bill_heads_version: BILL_HEADS_VERSION,
});

/** New heads to show for a farmer: switched on for the VLC, or with money on them. */
export const visiblePageHeads = (config: BillHeadConfig | null, farmer: Row, owedOf: (head: NewDebtHead) => number) =>
  NEW_DEBT_HEADS.filter(
    (head) =>
      !!config?.heads?.[head]?.enabled ||
      Math.abs(num(owedOf(head))) > 0.004 ||
      Math.abs(num(farmer?.[NEW_HEAD_PAGE_FIELDS[head].deduction])) > 0.004
  );

/** Whether a saved bill holds anything on the new heads. */
export const newHeadsOnBill = (bill: Row) =>
  NEW_DEBT_HEADS.some((head) => num(bill?.[`${head}_total`]) !== 0);

/** The farmer's Seva Shulak from the bill summary's day entries (the first one that has it). */
export const sevaInfoOf = (entries: Row[]): { amount?: unknown } | null => {
  for (const entry of entries || []) {
    const info = entry?.seva_shulak_info as { amount?: unknown } | null | undefined;
    if (info) return info;
  }
  return null;
};

/**
 * Dynamic Bill Cycle: previous / taken / available per new head, worked out the way
 * the page does Other 2. With a saved bill: what it deducted and what it left;
 * without: the previous bill's remaining and the cycle's takings.
 */
export const dynamicNewHeadStats = (bill: Row, previousBill: Row, records: Row[], hasSavedBill: boolean) => {
  const out: Record<string, number> = {};
  for (const head of NEW_DEBT_HEADS) {
    const prev = hasSavedBill ? num(bill?.[`${head}_total`]) : num(previousBill?.[`${head}_remaining`]);
    const pay = hasSavedBill
      ? num(bill?.[`${head}_remaining`])
      : (records || []).reduce((sum, r) => sum + num((r?.deductions as Row)?.[head]), 0);
    out[`${head}_prev`] = round2(prev);
    out[`${head}_pay`] = round2(pay);
    out[`${head}_total_avail`] = round2(prev + pay);
  }
  return out;
};
