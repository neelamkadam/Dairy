import type { SmsDairy } from "@/services/smsApi";

export type SmsStatusKey = "no_access" | "paused" | "phone_sms" | "pack_empty" | "sending";

export interface SmsStatus {
  key: SmsStatusKey;
  label: string;
  hint: string;
  className: string;
}

const toNumber = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Where a dairy stands, in the order an admin needs to fix it. Server SMS goes
 * out only when the admin has given access, has not paused it, the dairy is
 * on server SMS (not its phone's SIM), and a prepaid dairy still has pack left.
 */
export function smsStatus(dairy: Pick<SmsDairy, "has_access" | "access_active" | "server_mode" | "phone_sms" | "billing_mode" | "sms_left">): SmsStatus {
  if (!dairy.has_access) {
    return {
      key: "no_access",
      label: "No access",
      hint: "SMS has not been given to this dairy",
      className: "bg-slate-100 text-slate-600 border-slate-200",
    };
  }
  if (!dairy.access_active) {
    return {
      key: "paused",
      label: "Paused",
      hint: "Paused by admin. Nothing is sent",
      className: "bg-amber-50 text-amber-700 border-amber-200",
    };
  }
  if (!dairy.server_mode) {
    return {
      key: "phone_sms",
      label: dairy.phone_sms ? "On phone SMS" : "SMS off in app",
      hint: dairy.phone_sms
        ? "Access given, but the dairy still sends from its phone's SIM. Switch it to server SMS"
        : "Access given, but SMS is off in the dairy's app",
      className: "bg-sky-50 text-sky-700 border-sky-200",
    };
  }
  if (dairy.billing_mode === "prepaid" && dairy.sms_left !== null && dairy.sms_left <= 0) {
    return {
      key: "pack_empty",
      label: "Pack used up",
      hint: "Prepaid pack is empty. Give a new pack to resume",
      className: "bg-red-50 text-red-700 border-red-200",
    };
  }
  return {
    key: "sending",
    label: "Sending",
    hint: "Collection SMS are going out",
    className: "bg-green-50 text-green-700 border-green-200",
  };
}

/** Rupees a pack costs the dairy: SMS count x rate, to the paisa. */
export function packAmount(smsCount: number, ratePerSms: number): number {
  if (!(smsCount > 0) || !(ratePerSms > 0)) return 0;
  return Math.round(smsCount * ratePerSms * 100) / 100;
}

/** Rate as typed in the form: blank or invalid is null, never NaN. */
export function parseRate(value: string): number | null {
  if (value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function formatRupees(value: unknown, digits = 2): string {
  return `₹${toNumber(value).toLocaleString("en-IN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

/** Rates carry paise and fractions of paise (₹0.17, ₹0.175), so keep up to 4 places. */
export function formatRate(value: unknown): string {
  const n = toNumber(value);
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
}

export function formatCount(value: unknown): string {
  return toNumber(value).toLocaleString("en-IN");
}

export interface SmsTotals {
  withAccess: number;
  sending: number;
  smsThisMonth: number;
  chargedThisMonth: number;
}

export function smsTotals(dairies: SmsDairy[]): SmsTotals {
  return dairies.reduce<SmsTotals>(
    (acc, d) => ({
      withAccess: acc.withAccess + (d.has_access ? 1 : 0),
      sending: acc.sending + (smsStatus(d).key === "sending" ? 1 : 0),
      smsThisMonth: acc.smsThisMonth + toNumber(d.segments_this_month),
      chargedThisMonth: acc.chargedThisMonth + toNumber(d.charge_this_month),
    }),
    { withAccess: 0, sending: 0, smsThisMonth: 0, chargedThisMonth: 0 }
  );
}

export function matchesSearch(dairy: SmsDairy, term: string): boolean {
  const q = term.trim().toLowerCase();
  if (!q) return true;
  return [dairy.dairy_id, dairy.dairy_name, dairy.branchname, dairy.ownername, dairy.villagename]
    .some((v) => String(v ?? "").toLowerCase().includes(q));
}
