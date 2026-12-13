import type { WebUserSms } from "@/services/smsWalletApi";

/** At or below this many SMS the wallet is shown as running low. */
export const LOW_SMS = 50;

export type WalletStatusKey = "none" | "off_admin" | "off_user" | "empty" | "low" | "sending";

type WalletState = Pick<WebUserSms, "has_wallet" | "is_active" | "sms_on" | "sms_left">;

/** Where a wallet stands, in the order that has to be fixed for SMS to go out. */
export function walletStatus(wallet: WalletState): { key: WalletStatusKey; label: string; className: string } {
  if (!wallet.has_wallet) return { key: "none", label: "No SMS yet", className: "bg-slate-100 text-slate-600 border-slate-200" };
  if (!wallet.is_active) return { key: "off_admin", label: "OFF", className: "bg-slate-100 text-slate-600 border-slate-200" };
  if (!wallet.sms_on) return { key: "off_user", label: "OFF by web user", className: "bg-amber-50 text-amber-700 border-amber-200" };
  if (wallet.sms_left <= 0) return { key: "empty", label: "No SMS left", className: "bg-red-50 text-red-700 border-red-200" };
  if (wallet.sms_left <= LOW_SMS) return { key: "low", label: "Running low", className: "bg-amber-50 text-amber-700 border-amber-200" };
  return { key: "sending", label: "ON", className: "bg-green-50 text-green-700 border-green-200" };
}

export interface ChangeForm {
  mode: "add" | "remove";
  count: string;
  amountPaid: string;
  remark: string;
}

/** What is wrong with an add / remove entry, or null when it can be saved. */
export function changeError(form: ChangeForm, smsLeft: number): string | null {
  const count = Number(form.count);
  if (!Number.isInteger(count) || count <= 0) return "Enter how many SMS, as a whole number";
  if (form.mode === "add") {
    const paid = form.amountPaid.trim();
    return paid !== "" && !(Number(paid) >= 0) ? "Amount paid must be a number" : null;
  }
  if (count > smsLeft) return `Only ${smsLeft} SMS are left in this wallet`;
  return form.remark.trim() === "" ? "Say why the SMS are being removed" : null;
}

/** What is wrong with an online pack, or null when it can be saved. */
export function packError({ count, price }: { count: string; price: string }): string | null {
  const sms = Number(count);
  if (!Number.isInteger(sms) || sms <= 0) return "Enter how many SMS, as a whole number";
  // Razorpay takes no payment below 1 rupee
  return Number(price) >= 1 ? null : "Enter the price, at least ₹1";
}

/** GST and total of a price in rupees, in whole paise like the server works it out. */
export function withGst(price: number, gstPercent: number): { gst: number; total: number } {
  const paise = Math.round(price * 100);
  const gst = Math.round((paise * gstPercent) / 100);
  return { gst: gst / 100, total: (paise + gst) / 100 };
}

export function matchesWebUser(user: WebUserSms, term: string): boolean {
  const q = term.trim().toLowerCase();
  if (!q) return true;
  return [user.name, user.email, user.mobile_number].some((v) => String(v ?? "").toLowerCase().includes(q));
}
