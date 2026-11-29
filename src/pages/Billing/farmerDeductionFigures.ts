/**
 * The figures on a Farmer Deduction row: the charges (bonus per litre, fixed, Seva
 * Shulak), the debts deducted in the VLC's order, the net payable and what each debt
 * still owes after the bill. Kept apart from the page so it can be tested.
 *
 * A row holds the owed / deduction / received fields named in HEAD_FIELDS, plus
 * billAmount (milk), quantity (litres), travelCommissionAmount, bonusRate (per litre),
 * bonusFixedRate (fixed per bill), sevaShulakInfo ({ amount }) and, for a finalized
 * bill, savedCharges (what it was saved with).
 */
import { HEAD_FIELDS } from "./vlcBill";
import {
  BILL_HEADS_VERSION,
  DEBT_HEADS,
  NEW_DEBT_HEADS,
  billCharges,
  netPayableOf,
  round2,
  type DebtHead,
} from "@/utils/billHeads";
import { allocateByPriority, type DebtAmounts } from "@/utils/billAllocation";

export const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export interface RowCharges {
  bonus: number;
  fixed: number;
  seva_shulak: number;
  total: number;
  overflow: number;
  availableForDebts: number;
}

/**
 * The charges on a row (none without milk), and what milk + travel commission leaves
 * for the debts. A finalized bill keeps the charges it was saved with.
 */
export const chargesOf = (farmer: any): RowCharges => {
  const milk = num(farmer.billAmount);
  const travel = num(farmer.travelCommissionAmount);
  const saved = farmer.savedCharges;
  if (saved) {
    const total = round2(num(saved.bonus) + num(saved.fixed) + num(saved.seva_shulak));
    return {
      bonus: num(saved.bonus),
      fixed: num(saved.fixed),
      seva_shulak: num(saved.seva_shulak),
      total,
      overflow: round2(Math.max(0, total - (milk + travel))),
      availableForDebts: round2(Math.max(0, milk + travel - total)),
    };
  }
  return billCharges({
    milkTotal: milk,
    litres: num(farmer.quantity),
    bonusRate: farmer.bonusRate,
    fixedAmount: farmer.bonusFixedRate,
    sevaShulak: farmer.sevaShulakInfo?.amount,
    travelCommission: travel,
  });
};

/** The charges a saved bill recorded, or null for bills saved before they were stored. */
export const storedChargesOf = (bill: any) => {
  const has = (c: string) => bill?.[c] !== undefined && bill?.[c] !== null && bill?.[c] !== "";
  if (!has("bonus_amount") && !has("fixed_amount") && !has("seva_shulak_amount")) return null;
  return { bonus: num(bill.bonus_amount), fixed: num(bill.fixed_amount), seva_shulak: num(bill.seva_shulak_amount) };
};

/** Debts deducted on a row, all seven heads; `except` leaves one deduction field out. */
export const debtsDeducted = (farmer: any, except?: string) =>
  DEBT_HEADS.reduce((sum, head) => {
    const field = HEAD_FIELDS[head].deduction;
    return field === except ? sum : sum + num(farmer[field]);
  }, 0);

/** Net payable: milk + travel commission - charges - debts, never below 0. */
export const finalAmountOf = (farmer: any) =>
  netPayableOf(num(farmer.billAmount), num(farmer.travelCommissionAmount), chargesOf(farmer).total, debtsDeducted(farmer));

/** The most a deduction field may hold, given the charges and the other deductions. */
export const maxDeductionFor = (farmer: any, field: string) =>
  Math.max(0, round2(chargesOf(farmer).availableForDebts - debtsDeducted(farmer, field)));

/** The deduction fields for a row with no saved bill: what is owed, in the VLC's order. */
export const allocatedDeductions = (farmer: any, priority: readonly string[]) => {
  const owed: DebtAmounts = {};
  for (const head of DEBT_HEADS) owed[head] = num(farmer[HEAD_FIELDS[head].owed]);
  const deducted = allocateByPriority(owed, chargesOf(farmer).availableForDebts, priority as string[]);
  const out: Record<string, number> = {};
  for (const head of DEBT_HEADS) out[HEAD_FIELDS[head].deduction] = num(deducted[head]);
  return out;
};

/** What a debt still owes after this bill; charges the milk could not cover go to advance. */
export const remainingAfterBill = (farmer: any, head: DebtHead) => {
  const f = HEAD_FIELDS[head];
  const left = num(farmer[f.owed]) - num(farmer[f.deduction]);
  return round2(left + (head === "advance" ? chargesOf(farmer).overflow : 0));
};

/**
 * The figures a bill save sends for a row (everything but the ids and the period).
 * The bonus is litres x rate -- the page used to send the per-litre rate as the amount.
 */
export const billSaveFigures = (farmer: any) => {
  const charges = chargesOf(farmer);
  return {
    milk_total: num(farmer.billAmount),
    advance_total: num(farmer.advanceDeduction),
    cattlefeed_total: num(farmer.cattleFeedDeduction),
    other1_total: num(farmer.other1Deduction),
    other2_total: num(farmer.other2Deduction),
    received_total: num(farmer.receivedAmount),
    net_payable: finalAmountOf(farmer),
    // Already inside net_payable -- stored so the bill PDF prints it without adding it again
    travel_commission: num(farmer.travelCommissionAmount),
    advance_remaining: remainingAfterBill(farmer, "advance"),
    cattlefeed_remaining: remainingAfterBill(farmer, "cattlefeed"),
    other1_remaining: remainingAfterBill(farmer, "other1"),
    other2_remaining: remainingAfterBill(farmer, "other2"),
    // Other3 / Awshad / Pashu Vima
    ...Object.fromEntries(NEW_DEBT_HEADS.flatMap((head) => [
      [`${head}_total`, num(farmer[HEAD_FIELDS[head].deduction])],
      [`${head}_remaining`, remainingAfterBill(farmer, head)],
    ])),
    // The charges as billed, so a reprint shows what was charged
    bonus_amount: charges.bonus,
    fixed_amount: charges.fixed,
    seva_shulak_amount: charges.seva_shulak,
    bill_heads_version: BILL_HEADS_VERSION,
  };
};
