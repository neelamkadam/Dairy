// When the milk amount left for debts (after the charges) cannot cover every debt,
// it is given out in the VLC's priority order, highest first -- the same rule as
// the app's adjustDeductionsForNegativeBalance (src/utils/priorityUtils.ts).

import { DEBT_HEADS, normalizePriority, round2, type DebtHead } from './billHeads';

export type DebtAmounts = Partial<Record<DebtHead, number>>;

/**
 * What each debt gets out of `available`. Only the heads present in `amounts`
 * come back. When everything fits, the amounts come back as they are.
 */
export const allocateByPriority = (amounts: DebtAmounts, available: number, priority: string[]): DebtAmounts => {
  const heads = DEBT_HEADS.filter((h) => h in amounts);
  const owedOf = (h: DebtHead) => Math.max(0, Number(amounts[h]) || 0);
  const total = heads.reduce((s, h) => s + owedOf(h), 0);
  if (total <= available + 0.0001) {
    const out: DebtAmounts = {};
    for (const h of heads) out[h] = owedOf(h);
    return out;
  }

  const out: DebtAmounts = {};
  for (const h of heads) out[h] = 0;
  let left = Math.max(0, Number(available) || 0);
  for (const head of normalizePriority(priority)) {
    if (!heads.includes(head) || left <= 0) continue;
    const take = round2(Math.min(owedOf(head), left));
    out[head] = take;
    left = round2(left - take);
  }
  return out;
};
