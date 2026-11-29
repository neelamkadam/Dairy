// Same file as the Doodh Setu app (playStore-DoodhSetu/src/utils/billHeads.ts) so the app and
// the web work bills out the same way. Keep the two in step.
//
// Bill heads on the app side: the same rules as the server (bk/utils/billHeads.js).
//
// Debts -- given on the Payment screen, repaid with "received", deducted in the
// VLC's priority order, the unpaid balance carried to the next bill:
//   advance, cattlefeed, other1, other2      always on
//   other3, awshad, pashu_vima               new; per VLC, off until switched on
// Charges -- worked out on the bill and taken before any debt:
//   bonus (rate x litres), fixed, seva_shulak (a fixed amount per bill)
// No milk in the cycle: no charges. Charges above milk + travel commission are not
// lost: the shortfall goes into advance remaining. Switching a head off only stops
// new amounts being given; balances already owed keep going through the bills.
//
// The VLC's switches, names and deduction order come with the bill summary
// (GET /payments/getdairybillsummary -> bill_heads) or GET /bill-heads.

export type DebtHead = 'advance' | 'cattlefeed' | 'other1' | 'other2' | 'other3' | 'awshad' | 'pashu_vima';
export type NewDebtHead = 'other3' | 'awshad' | 'pashu_vima';
export type SwitchableHead = NewDebtHead | 'seva_shulak';

export const NEW_DEBT_HEADS: NewDebtHead[] = ['other3', 'awshad', 'pashu_vima'];
export const DEBT_HEADS: DebtHead[] = ['advance', 'cattlefeed', 'other1', 'other2', 'other3', 'awshad', 'pashu_vima'];
export const DEFAULT_PRIORITY: DebtHead[] = ['cattlefeed', 'advance', 'other1', 'other2', 'other3', 'awshad', 'pashu_vima'];

// Sent with every bill save: tells the server this app works out the new heads.
export const BILL_HEADS_VERSION = 1;

type Labels = { en: string; mr: string; hi: string };

export const DEFAULT_LABELS: Record<SwitchableHead, Labels> = {
  other3: { en: 'Other3', mr: 'इतर3', hi: 'अन्य3' },
  awshad: { en: 'Awshad', mr: 'औषध', hi: 'औषधि' },
  pashu_vima: { en: 'Pashu Vima', mr: 'पशु विमा', hi: 'पशु बीमा' },
  seva_shulak: { en: 'Seva Shulak', mr: 'सेवा शुल्क', hi: 'सेवा शुल्क' },
};

// The `type` of each new head in a farmer's deductions list ('Advance', 'Cattle Feed', 'Other1', ...).
export const DEDUCTION_TYPE_OF: Record<NewDebtHead, string> = {
  other3: 'Other3',
  awshad: 'Awshad',
  pashu_vima: 'Pashu Vima',
};

// What Payment screen records are typed as for each new head (stored canonical on the server).
export const PAYMENT_TYPE_OF: Record<NewDebtHead, string> = {
  other3: 'other3',
  awshad: 'awshad',
  pashu_vima: 'pashu_vima',
};

export interface BillHeadSettings {
  enabled: boolean;
  labels: Labels;
  default_amount?: number;
}

export interface BillHeadConfig {
  heads: Record<SwitchableHead, BillHeadSettings>;
  priority: DebtHead[];
  /** Whether the VLC saved its own order; until then a phone keeps the order it saved itself. */
  priority_saved: boolean;
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
export const round2 = (n: number) => Math.round(n * 100) / 100;

/** The debt head a payment_type means, or null ('Cattle Feed', 'Other1', 'Pashu Vima' ...). */
export const canonicalDebtHead = (raw: unknown): DebtHead | null => {
  const t = String(raw ?? '').trim().toLowerCase().replace(/[\s_-]+/g, '');
  switch (t) {
    case 'advance': return 'advance';
    case 'cattlefeed': return 'cattlefeed';
    case 'other1': return 'other1';
    case 'other2': return 'other2';
    case 'other3': return 'other3';
    case 'awshad': return 'awshad';
    case 'pashuvima': return 'pashu_vima';
    default: return null;
  }
};

/**
 * All seven debt heads in deduction order: the known heads of `list` in its order,
 * then any missing head in the default order. An order saved before the new heads
 * therefore still deducts them, after the ones it knew.
 */
export const normalizePriority = (list: unknown): DebtHead[] => {
  const seen = new Set<DebtHead>();
  const out: DebtHead[] = [];
  for (const item of Array.isArray(list) ? list : []) {
    const head = canonicalDebtHead(item);
    if (head && !seen.has(head)) {
      seen.add(head);
      out.push(head);
    }
  }
  for (const head of DEFAULT_PRIORITY) if (!seen.has(head)) out.push(head);
  return out;
};

export const defaultBillHeadConfig = (): BillHeadConfig => ({
  heads: {
    other3: { enabled: false, labels: { ...DEFAULT_LABELS.other3 } },
    awshad: { enabled: false, labels: { ...DEFAULT_LABELS.awshad } },
    pashu_vima: { enabled: false, labels: { ...DEFAULT_LABELS.pashu_vima } },
    seva_shulak: { enabled: false, labels: { ...DEFAULT_LABELS.seva_shulak }, default_amount: 0 },
  },
  priority: [...DEFAULT_PRIORITY],
  priority_saved: false,
});

/** A bill_heads object from the server, made safe to read (missing parts = defaults). */
export const parseBillHeadConfig = (raw: any): BillHeadConfig => {
  const config = defaultBillHeadConfig();
  if (!raw || typeof raw !== 'object') return config;
  for (const head of Object.keys(config.heads) as SwitchableHead[]) {
    const input = raw.heads?.[head];
    if (!input) continue;
    config.heads[head] = {
      enabled: input.enabled === true || input.enabled === 1,
      labels: { ...DEFAULT_LABELS[head], ...(input.labels || {}) },
      ...(head === 'seva_shulak' ? { default_amount: round2(Math.max(0, num(input.default_amount))) } : {}),
    };
  }
  config.priority = normalizePriority(raw.priority);
  config.priority_saved = raw.priority_saved === true;
  return config;
};

// The last configuration seen per VLC (the bill summary carries it), and the
// most recent one -- the VLC whose bills are being worked on.
const cache = new Map<string, BillHeadConfig>();
let latest: BillHeadConfig | null = null;

export const rememberBillHeadConfig = (dairyId: unknown, raw: any): BillHeadConfig => {
  const config = parseBillHeadConfig(raw);
  if (dairyId !== undefined && dairyId !== null && dairyId !== '') cache.set(String(dairyId), config);
  latest = config;
  return config;
};

export const cachedBillHeadConfig = (dairyId?: unknown): BillHeadConfig | null =>
  dairyId === undefined || dairyId === null || dairyId === '' ? latest : cache.get(String(dairyId)) || null;

/** For tests: forget every remembered configuration. */
export const clearBillHeadCache = () => {
  cache.clear();
  latest = null;
};

/** The head's name in the report language ('en' | 'mr' | 'hi'). */
export const headLabel = (config: BillHeadConfig | null, head: SwitchableHead, language: string = 'en'): string => {
  const lang = (String(language || 'en').split('-')[0].toLowerCase() as keyof Labels);
  const labels = config?.heads?.[head]?.labels || DEFAULT_LABELS[head];
  return labels[lang] || labels.en || DEFAULT_LABELS[head].en;
};

/** Whether a new head is to be shown: switched on, or the farmer still has money on it. */
export const showHead = (config: BillHeadConfig | null, head: SwitchableHead, ...amounts: unknown[]): boolean =>
  !!config?.heads?.[head]?.enabled || amounts.some((a) => Math.abs(num(a)) > 0.004);

// --- charges -------------------------------------------------------------------

export interface BonusEntry {
  id?: number | string;
  farmer_id?: string;
  effective_from?: string | null;
  bonus_deduction?: number | string | null;
  fixed_deduction?: number | string | null;
  remark?: string | null;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** A DATE value as YYYY-MM-DD on this phone's calendar ("2026-11-01" or an ISO timestamp). */
export const calendarDay = (value: unknown): string => {
  const text = String(value ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const date = new Date(text);
  if (isNaN(date.getTime())) return text.slice(0, 10);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
};

const sameFarmer = (a: unknown, b: unknown) => {
  const x = String(a ?? '').trim();
  const y = String(b ?? '').trim();
  if (x === y) return true;
  return /^\d+$/.test(x) && /^\d+$/.test(y) && Number(x) === Number(y);
};

/**
 * The bonus entry a bill uses: the farmer's newest entry (highest id) whose
 * effective_from is on or before the bill's last day (YYYY-MM-DD).
 */
export const bonusEntryForBill = (entries: BonusEntry[], farmerId: string, periodEnd: string): BonusEntry | null => {
  let picked: BonusEntry | null = null;
  for (const entry of entries || []) {
    if (!sameFarmer(entry.farmer_id, farmerId)) continue;
    const effective = calendarDay(entry.effective_from);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effective) || effective > periodEnd) continue;
    if (!picked || num(entry.id) > num(picked.id)) picked = entry;
  }
  return picked;
};

export interface BillCharges {
  bonus: number;
  fixed: number;
  seva_shulak: number;
  /** bonus + fixed + seva_shulak */
  total: number;
  /** what milk + travel commission could not cover -- goes into advance remaining */
  overflow: number;
  /** milk + travel commission left for the debts once the charges are taken */
  availableForDebts: number;
}

/**
 * Charges on a bill, taken before any debt. No milk in the cycle means no charges.
 *   sevaShulak: the farmer's Seva Shulak for the bill (seva_shulak_info.amount), or 0
 */
export const billCharges = ({
  milkTotal,
  litres,
  bonusRate,
  fixedAmount,
  sevaShulak,
  travelCommission = 0,
}: {
  milkTotal: number;
  litres: number;
  bonusRate?: unknown;
  fixedAmount?: unknown;
  sevaShulak?: unknown;
  travelCommission?: number;
}): BillCharges => {
  const milk = num(milkTotal);
  const travel = num(travelCommission);
  if (milk <= 0) {
    return { bonus: 0, fixed: 0, seva_shulak: 0, total: 0, overflow: 0, availableForDebts: Math.max(0, round2(milk + travel)) };
  }
  const bonus = round2(num(litres) * num(bonusRate));
  const fixed = round2(num(fixedAmount));
  const seva = round2(num(sevaShulak));
  const total = round2(bonus + fixed + seva);
  const overflow = round2(Math.max(0, total - (milk + travel)));
  const availableForDebts = round2(Math.max(0, milk + travel - total));
  return { bonus, fixed, seva_shulak: seva, total, overflow, availableForDebts };
};

/** Net payable: milk + travel commission - charges - debts deducted, never below 0. */
export const netPayableOf = (milkTotal: number, travelCommission: number, charges: number, deducted: number) =>
  round2(Math.max(0, num(milkTotal) + num(travelCommission) - num(charges) - num(deducted)));
