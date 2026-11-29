/**
 * A farmer's remaining balances as the Remaining Balance report shows them
 * (GET /webreports/farmer-balances): the four original heads plus Other3 / Awshad /
 * Pashu Vima, whose columns appear when the VLC has them on or a farmer owes on them.
 */
import { NEW_DEBT_HEADS, headLabel, type BillHeadConfig, type NewDebtHead } from "./billHeads";

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export interface RemainingColumn {
  head: NewDebtHead;
  /** the field in a balances row, e.g. awshad_remaining */
  field: string;
  label: string;
}

type BalanceRow = Record<string, unknown> | null | undefined;

/** Everything the farmer still owes, all seven heads. */
export const totalRemaining = (farmer: BalanceRow) =>
  num(farmer?.advance_remaining) +
  num(farmer?.other1_remaining) +
  num(farmer?.other2_remaining) +
  num(farmer?.cattlefeed_remaining) +
  NEW_DEBT_HEADS.reduce((sum, head) => sum + num(farmer?.[`${head}_remaining`]), 0);

/** The new-head columns to show for these rows. */
export const newRemainingColumns = (
  config: BillHeadConfig | null,
  farmers: BalanceRow[],
  language = "en"
): RemainingColumn[] =>
  NEW_DEBT_HEADS.filter(
    (head) => !!config?.heads?.[head]?.enabled || (farmers || []).some((f) => Math.abs(num(f?.[`${head}_remaining`])) > 0.004)
  ).map((head) => ({ head, field: `${head}_remaining`, label: headLabel(config, head, language) }));

/** A balance as printed: 2 decimals, 0.00 when missing. */
export const money2 = (v: unknown) => num(v).toFixed(2);
