/**
 * The Bill Heads card in General Settings: what changed, what differs between the
 * selected VLCs, and whether the entries are acceptable. Pure, so it can be tested.
 *
 * Keys name one setting each:
 *   "<head>.enabled"            other3 / awshad / pashu_vima / seva_shulak switched on
 *   "<head>.labels.<lang>"      the head's name in en / mr / hi
 *   "seva_shulak.default_amount"
 *   "priority"                  the deduction order
 * Saving sends only the touched settings, so with several VLCs selected the rest stay
 * as each VLC has them (the same rule as the other General Settings).
 */
import {
  DEFAULT_LABELS,
  normalizePriority,
  type BillHeadConfig,
  type DebtHead,
  type SwitchableHead,
} from "@/utils/billHeads";
import type { HeadChange } from "@/services/billHeadsApi";

export const SWITCHABLE_HEADS: SwitchableHead[] = ["other3", "awshad", "pashu_vima", "seva_shulak"];
export const LABEL_LANGUAGES = ["en", "mr", "hi"] as const;
export type LabelLanguage = (typeof LABEL_LANGUAGES)[number];

// The server's limits (bk/utils/billHeads.js)
export const LABEL_MAX = 60;
export const MAX_SEVA_AMOUNT = 1000000;

/** One editable copy of a configuration; the Seva amount is kept as typed. */
export interface BillHeadsDraft {
  heads: Record<SwitchableHead, { enabled: boolean; labels: Record<LabelLanguage, string> }>;
  sevaAmount: string;
  priority: DebtHead[];
}

export const draftOf = (config: BillHeadConfig): BillHeadsDraft => ({
  heads: Object.fromEntries(
    SWITCHABLE_HEADS.map((head) => [
      head,
      {
        enabled: !!config.heads[head]?.enabled,
        labels: {
          en: config.heads[head]?.labels?.en ?? DEFAULT_LABELS[head].en,
          mr: config.heads[head]?.labels?.mr ?? DEFAULT_LABELS[head].mr,
          hi: config.heads[head]?.labels?.hi ?? DEFAULT_LABELS[head].hi,
        },
      },
    ])
  ) as BillHeadsDraft["heads"],
  sevaAmount: String(config.heads.seva_shulak?.default_amount ?? 0),
  priority: normalizePriority(config.priority),
});

const valueOf = (draft: BillHeadsDraft, key: string): string => {
  if (key === "priority") return draft.priority.join(",");
  if (key === "seva_shulak.default_amount") return String(Number(draft.sevaAmount) || 0);
  const [head, field, lang] = key.split(".") as [SwitchableHead, string, LabelLanguage?];
  if (field === "enabled") return String(draft.heads[head].enabled);
  return (draft.heads[head].labels[lang as LabelLanguage] || "").trim();
};

export const ALL_KEYS: string[] = [
  ...SWITCHABLE_HEADS.flatMap((head) => [
    `${head}.enabled`,
    ...LABEL_LANGUAGES.map((lang) => `${head}.labels.${lang}`),
  ]),
  "seva_shulak.default_amount",
  "priority",
];

/** The settings that are not the same in every selected VLC. */
export const variesKeys = (configs: BillHeadConfig[]): Set<string> => {
  const out = new Set<string>();
  if (configs.length < 2) return out;
  const drafts = configs.map(draftOf);
  for (const key of ALL_KEYS) {
    const first = valueOf(drafts[0], key);
    if (drafts.some((d) => valueOf(d, key) !== first)) out.add(key);
  }
  return out;
};

/** What is wrong with the entries, or null. */
export const draftError = (draft: BillHeadsDraft): string | null => {
  for (const head of SWITCHABLE_HEADS) {
    for (const lang of LABEL_LANGUAGES) {
      if (draft.heads[head].labels[lang].trim().length > LABEL_MAX) {
        return `${DEFAULT_LABELS[head].en} name (${lang}) must be at most ${LABEL_MAX} characters`;
      }
    }
  }
  const raw = draft.sevaAmount.trim();
  const amount = Number(raw);
  if (raw === "" || !Number.isFinite(amount) || amount < 0 || amount > MAX_SEVA_AMOUNT) {
    return `Seva Shulak amount must be a number from 0 to ${MAX_SEVA_AMOUNT}`;
  }
  return null;
};

/**
 * The change to send for the touched settings. A name left empty goes as null: the
 * server then uses the head's own name again.
 */
export const billHeadsChange = (
  draft: BillHeadsDraft,
  touched: ReadonlySet<string>
): { heads?: Partial<Record<SwitchableHead, HeadChange>>; priority?: DebtHead[] } => {
  const heads: Partial<Record<SwitchableHead, HeadChange>> = {};
  for (const head of SWITCHABLE_HEADS) {
    const change: HeadChange = {};
    if (touched.has(`${head}.enabled`)) change.enabled = draft.heads[head].enabled;
    for (const lang of LABEL_LANGUAGES) {
      if (!touched.has(`${head}.labels.${lang}`)) continue;
      const label = draft.heads[head].labels[lang].trim();
      change.labels = { ...(change.labels || {}), [lang]: label || null };
    }
    if (head === "seva_shulak" && touched.has("seva_shulak.default_amount")) {
      change.default_amount = Math.round(Number(draft.sevaAmount) * 100) / 100;
    }
    if (Object.keys(change).length) heads[head] = change;
  }
  const out: { heads?: Partial<Record<SwitchableHead, HeadChange>>; priority?: DebtHead[] } = {};
  if (Object.keys(heads).length) out.heads = heads;
  if (touched.has("priority")) out.priority = normalizePriority(draft.priority);
  return out;
};

/** The order with one head moved a place up or down. */
export const movedPriority = (priority: DebtHead[], index: number, direction: "up" | "down"): DebtHead[] => {
  const to = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || index >= priority.length || to < 0 || to >= priority.length) return priority;
  const next = [...priority];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
};
