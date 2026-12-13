import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { format } from "date-fns";
import { toast } from "react-toastify";
import { MessageSquare, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { smsWalletApi, type MySmsWallet, type SmsShop } from "@/services/smsWalletApi";
import { LOW_SMS } from "@/utils/smsWallet";
import { formatCount } from "@/utils/smsAccess";
import BuySms from "./BuySms";
import { SectionCard, SectionHeader } from "./SettingsSection";

// The account's SMS wallet: ON/OFF and SMS left. It pays for the SMS a VLC's owner
// gets after the analyser step. SMS are bought here online, or NeoDairy adds them from the
// admin panel. One wallet for the whole account, so it saves on its own rather than with
// the VLC settings.

const messageOf = (error: unknown) =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message;

const SmsWalletCard = () => {
  const { t } = useTranslation();
  const [wallet, setWallet] = useState<MySmsWallet | null>(null);
  const [shop, setShop] = useState<SmsShop | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [{ data }, shopNow] = await Promise.all([
        smsWalletApi.getMine(),
        // Without it only the Buy SMS button is missing
        smsWalletApi.getShop().then((res) => res.data.data, () => null),
      ]);
      setWallet(data.data);
      setShop(shopNow);
      setError(null);
    } catch (err) {
      // 401: this login ended, and the browser is on its way to the login page
      if ((err as { response?: { status?: number } })?.response?.status !== 401) {
        setError(messageOf(err) || t("sms_wallet_load_failed", "Could not load the SMS wallet."));
      }
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { load(); }, [load]);

  const toggle = async (on: boolean) => {
    setSaving(true);
    try {
      await smsWalletApi.setMineOn(on);
      setWallet((w) => (w ? { ...w, sms_on: on } : w));
      toast.success(on ? t("sms_switched_on", "SMS switched ON") : t("sms_switched_off", "SMS switched OFF"));
    } catch (err) {
      toast.error(messageOf(err) || t("oops_something_went_wrong"));
      load();
    } finally {
      setSaving(false);
    }
  };

  const left = wallet?.sms_left ?? 0;
  const on = Boolean(wallet?.is_active && wallet?.sms_on);
  const canShop = Boolean(shop?.enabled) && wallet?.is_active !== false;

  return (
    <SectionCard>
      <SectionHeader icon={MessageSquare} title={t("vlc_owner_sms", "VLC Owner SMS")}>
        <Button
          size="sm" variant="ghost" onClick={load} disabled={loading}
          className="h-8 w-8 p-0 rounded-lg text-gray-500"
          title={t("refresh", "Refresh")} aria-label={t("refresh", "Refresh")}
        >
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
        </Button>
      </SectionHeader>

      <div className="p-4 space-y-3">
        <p className="text-xs text-gray-500">
          {t("vlc_owner_sms_hint", "When a sample is finalized on the Analyser step, the VLC's owner gets an SMS with weight, FAT, SNF, rate and amount. Each sample uses 1 SMS.")}
        </p>

        {error && <p className="text-sm text-red-600">{error}</p>}
        {!error && !wallet && loading && <p className="text-sm text-gray-400">{t("loading", "Loading...")}</p>}

        {!error && wallet && !wallet.has_wallet && (
          <p className="text-sm text-gray-600">
            {canShop
              ? t("sms_not_started_buy", "SMS is not started for your account. Buy SMS to start.")
              : t("sms_not_started", "SMS is not started for your account. Contact NeoDairy to buy SMS.")}
          </p>
        )}

        {!error && wallet?.has_wallet && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className={cn(
                "flex items-center justify-between rounded-lg border px-3.5 py-3",
                on ? "border-blue-200 bg-blue-50/40" : "border-gray-100"
              )}>
                <span className="text-sm font-medium text-gray-700">{t("send_sms", "Send SMS")}</span>
                <div className="flex items-center gap-2">
                  <Switch
                    checked={on} onCheckedChange={toggle}
                    disabled={saving || !wallet.can_change || !wallet.is_active}
                    aria-label={t("send_sms", "Send SMS")}
                    className="data-[state=checked]:bg-blue-600"
                  />
                  <span className={cn("text-xs font-bold w-7 text-right", on ? "text-blue-600" : "text-gray-400")}>
                    {on ? "ON" : "OFF"}
                  </span>
                </div>
              </div>
              <div className="rounded-lg border border-gray-100 px-3.5 py-2">
                <p className="text-xs text-gray-500">{t("sms_left", "SMS left")}</p>
                <p className={cn(
                  "text-xl font-semibold tabular-nums",
                  left <= 0 ? "text-red-600" : left <= LOW_SMS ? "text-amber-600" : "text-gray-900"
                )}>
                  {formatCount(left)}
                </p>
              </div>
              <div className="rounded-lg border border-gray-100 px-3.5 py-2">
                <p className="text-xs text-gray-500">{t("sms_used_this_month", "Used this month")}</p>
                <p className="text-xl font-semibold tabular-nums text-gray-900">{formatCount(wallet.used_this_month)}</p>
              </div>
            </div>

            {!wallet.is_active ? (
              <p className="text-xs text-amber-700">
                {t("sms_off_by_neodairy", "NeoDairy has switched off SMS for your account. Contact us to start it again.")}
              </p>
            ) : left <= LOW_SMS && (
              <p className={cn("text-xs", left <= 0 ? "text-red-600" : "text-amber-700")}>
                {canShop
                  ? left <= 0
                    ? t("sms_wallet_empty_buy", "No SMS left, so nothing is being sent. Buy SMS to start again.")
                    : t("sms_wallet_low_buy", "SMS are running low. Buy more so they don't stop.")
                  : left <= 0
                    ? t("sms_wallet_empty", "No SMS left, so nothing is being sent. Contact NeoDairy to buy more.")
                    : t("sms_wallet_low", "SMS are running low. Contact NeoDairy to buy more.")}
              </p>
            )}
            <p className="text-xs text-gray-400">
              {wallet.last_added && t("sms_last_added", {
                sms: formatCount(wallet.last_added.sms_count),
                date: format(new Date(wallet.last_added.created_at), "dd MMM yyyy"),
                defaultValue: "Last added: {{sms}} SMS on {{date}}.",
              })}
              {!wallet.can_change && ` ${t("sms_owner_only", "Only the account owner can switch SMS ON or OFF.")}`}
            </p>
          </>
        )}

        {!error && wallet && canShop && shop && <BuySms shop={shop} onBought={load} />}
      </div>
    </SectionCard>
  );
};

export default SmsWalletCard;
