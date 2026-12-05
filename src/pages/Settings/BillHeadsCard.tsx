import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, Save, Wallet } from "lucide-react";
import { toast } from "react-toastify";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { billHeadsApi } from "@/services/billHeadsApi";
import { DEFAULT_LABELS, parseBillHeadConfig, type DebtHead, type SwitchableHead } from "@/utils/billHeads";
import { SectionCard, SectionHeader, VariesBadge } from "./SettingsSection";
import {
  LABEL_LANGUAGES,
  LABEL_MAX,
  MAX_SEVA_AMOUNT,
  SWITCHABLE_HEADS,
  billHeadsChange,
  draftError,
  draftOf,
  movedPriority,
  variesKeys,
  type BillHeadsDraft,
  type LabelLanguage,
} from "./billHeadsSettings";

const LANGUAGE_NAMES: Record<LabelLanguage, string> = { en: "English", mr: "मराठी", hi: "हिंदी" };

/**
 * Other3 / Awshad / Pashu Vima / Seva Shulak for the selected VLCs: switched on or
 * off, their names, the Seva Shulak amount per bill and the deduction order. Saves on
 * its own (a different API from the other settings), only the settings changed here.
 */
const BillHeadsCard = ({ vlcIds }: { vlcIds: string[] }) => {
  const { t } = useTranslation();
  const selectionKey = vlcIds.join(",");
  const [draft, setDraft] = useState<BillHeadsDraft | null>(null);
  const [varies, setVaries] = useState<Set<string>>(new Set());
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    setTouched(new Set());
    if (!vlcIds.length) {
      // No VLC yet: show the heads with their defaults, greyed out, so the options are visible
      setDraft(draftOf(parseBillHeadConfig(null)));
      setVaries(new Set());
      return;
    }
    let active = true;
    setLoading(true);
    Promise.all(vlcIds.map((id) => billHeadsApi.get(id)))
      .then((configs) => {
        if (!active) return;
        setDraft(draftOf(configs[0]));
        setVaries(variesKeys(configs));
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectionKey, reloadCount]);

  const touch = (key: string) => setTouched((prev) => new Set(prev).add(key));
  const isVaries = (key: string) => varies.has(key) && !touched.has(key);

  const setEnabled = (head: SwitchableHead, enabled: boolean) => {
    touch(`${head}.enabled`);
    setDraft((d) => d && { ...d, heads: { ...d.heads, [head]: { ...d.heads[head], enabled } } });
  };
  const setLabel = (head: SwitchableHead, lang: LabelLanguage, value: string) => {
    touch(`${head}.labels.${lang}`);
    setDraft((d) => d && {
      ...d,
      heads: { ...d.heads, [head]: { ...d.heads[head], labels: { ...d.heads[head].labels, [lang]: value } } },
    });
  };
  const setSevaAmount = (value: string) => {
    touch("seva_shulak.default_amount");
    setDraft((d) => d && { ...d, sevaAmount: value });
  };
  const move = (index: number, direction: "up" | "down") => {
    touch("priority");
    setDraft((d) => d && { ...d, priority: movedPriority(d.priority, index, direction) });
  };

  const change = draft ? billHeadsChange(draft, touched) : {};
  const hasChanges = !!(change.heads || change.priority);

  const handleSave = async () => {
    if (!draft || !hasChanges) return;
    const error = draftError(draft);
    if (error) {
      toast.error(error);
      return;
    }
    if (vlcIds.length > 1 && !window.confirm(t("apply_bill_heads_confirm", {
      count: vlcIds.length,
      defaultValue: "Apply the bill head changes to {{count}} VLCs?",
    }))) return;

    setSaving(true);
    let failed = 0;
    let message: string | undefined;
    for (const id of vlcIds) {
      try {
        await billHeadsApi.save(id, change);
      } catch (err) {
        failed += 1;
        message = message || (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      }
    }
    setSaving(false);
    if (failed === 0) {
      toast.success(vlcIds.length > 1
        ? t("bill_heads_saved_for_vlcs", { count: vlcIds.length, defaultValue: "Bill heads saved for {{count}} VLCs" })
        : t("bill_heads_saved", "Bill heads saved"));
    } else {
      toast.error(`${message || t("bill_heads_save_failed", "Could not save the bill heads")} (${failed}/${vlcIds.length})`);
    }
    setReloadCount((n) => n + 1);
  };

  const headKind = (head: SwitchableHead) =>
    head === "seva_shulak"
      ? t("seva_shulak_kind", "Charged on every bill with milk: this amount, or the farmer's own amount from the Seva Shulak page.")
      : t("new_debt_head_kind", "Given on the Payment screen, deducted on the bill like Other 1 / Other 2; the balance carries forward.");

  const priorityLabel = (head: DebtHead) => {
    if (head === "advance") return t("advance", "Advance");
    if (head === "cattlefeed") return t("cattle_feed", "Cattle Feed");
    if (head === "other1") return t("other_1", "Other 1");
    if (head === "other2") return t("other_2", "Other 2");
    const name = draft?.heads[head as SwitchableHead]?.labels.en.trim();
    return name || DEFAULT_LABELS[head as SwitchableHead].en;
  };

  const disabled = !vlcIds.length || !draft || loading || saving;

  return (
    <SectionCard>
      <SectionHeader icon={Wallet} title={t("bill_heads", "Bill Heads")}>
        <Button
          size="sm" onClick={handleSave} disabled={disabled || !hasChanges}
          className="bg-blue-600 hover:bg-blue-700 text-white h-8 px-3 text-xs gap-1.5 rounded-lg disabled:bg-gray-300 disabled:opacity-60"
        >
          <Save className="h-3.5 w-3.5" />
          {saving ? t("saving", "Saving...") : t("save", "Save")}
        </Button>
      </SectionHeader>

      {!vlcIds.length && (
        <p className="px-4 pt-3 text-xs font-medium text-amber-600">
          {t("bill_heads_select_vlc", "Select a VLC in the \"Select VLC\" card above to switch these heads on or off and save.")}
        </p>
      )}
      {(
        <div className="p-4 grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-3">
            {SWITCHABLE_HEADS.map((head) => {
              const settings = draft?.heads[head];
              const enabled = !!settings?.enabled;
              return (
                <div
                  key={head}
                  className={cn(
                    "rounded-lg border p-3 space-y-2.5 transition-all",
                    enabled ? "border-blue-200 bg-blue-50/40" : "border-gray-100"
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-800 flex items-center">
                        {DEFAULT_LABELS[head].en}
                        <VariesBadge show={isVaries(`${head}.enabled`)} />
                      </p>
                      <p className="text-xs text-gray-500">{headKind(head)}</p>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <Switch
                        checked={enabled} disabled={disabled}
                        onCheckedChange={(v) => setEnabled(head, v)}
                        className="scale-90 origin-right data-[state=checked]:bg-blue-600"
                      />
                      <span className={cn("text-xs font-bold w-7 text-right", enabled ? "text-blue-600" : "text-gray-400")}>
                        {enabled ? "ON" : "OFF"}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {LABEL_LANGUAGES.map((lang) => (
                      <div key={lang} className="space-y-1">
                        <label className="text-[11px] font-semibold text-gray-500 flex items-center">
                          {t("name_in_language", { language: LANGUAGE_NAMES[lang], defaultValue: "Name ({{language}})" })}
                          <VariesBadge show={isVaries(`${head}.labels.${lang}`)} />
                        </label>
                        <Input
                          value={settings?.labels[lang] ?? ""} maxLength={LABEL_MAX} disabled={disabled}
                          placeholder={DEFAULT_LABELS[head][lang]}
                          onChange={(e) => setLabel(head, lang, e.target.value)}
                          className="h-8 text-sm bg-white border-gray-200"
                        />
                      </div>
                    ))}
                  </div>

                  {head === "seva_shulak" && (
                    <div className="space-y-1 max-w-xs">
                      <label className="text-[11px] font-semibold text-gray-500 flex items-center">
                        {t("seva_shulak_default_amount", "Amount per bill (₹)")}
                        <VariesBadge show={isVaries("seva_shulak.default_amount")} />
                      </label>
                      <Input
                        type="number" min={0} max={MAX_SEVA_AMOUNT} step="0.01" disabled={disabled}
                        value={draft?.sevaAmount ?? ""}
                        onChange={(e) => setSevaAmount(e.target.value)}
                        className="h-8 text-sm bg-white border-gray-200"
                      />
                    </div>
                  )}
                </div>
              );
            })}
            <p className="text-xs text-gray-500">
              {t("bill_heads_off_hint", "Switching a head off only stops new entries; what farmers already owe on it is still deducted on their bills. An empty name uses the head's own name.")}
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide flex items-center">
              {t("deduction_order", "Deduction Order")}
              <VariesBadge show={isVaries("priority")} />
            </p>
            <p className="text-xs text-gray-500">
              {t("deduction_order_hint", "Bonus, fixed and Seva Shulak are always taken first; then the debts in this order.")}
            </p>
            {(draft?.priority ?? []).map((head, index, list) => (
              <div key={head} className="flex items-center justify-between px-3 py-2 rounded-lg border border-gray-100 bg-gray-50">
                <span className="text-sm text-gray-700">
                  <span className="text-gray-400 mr-2">{index + 1}.</span>
                  {priorityLabel(head)}
                </span>
                <div className="flex gap-1.5">
                  <Button size="sm" variant="outline" className="h-7 w-7 p-0" disabled={disabled || index === 0} onClick={() => move(index, "up")}>
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="sm" variant="outline" className="h-7 w-7 p-0" disabled={disabled || index === list.length - 1} onClick={() => move(index, "down")}>
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </SectionCard>
  );
};

export default BillHeadsCard;
