import { api } from "./config";

// A web user's SMS wallet: it counts SMS, and pays for the SMS a VLC's owner gets
// when the analyser finalizes a sample. Farmer SMS is separate (smsApi.ts).

/** One web user account as the admin panel sees it: GET /sms/web-users. */
export interface WebUserSms {
  web_user_id: number;
  name: string | null;
  email: string | null;
  mobile_number: string | null;
  vlc_count: number;
  /** SMS were added at least once. */
  has_wallet: boolean;
  /** NeoDairy's switch, in the admin panel. */
  is_active: boolean;
  /** The web user's own switch, in General Settings. */
  sms_on: boolean;
  sms_left: number;
  used_this_month: number;
  total_added: number;
  total_paid: number;
}

export interface WebUserSmsChange {
  /** Whole number; below 0 takes SMS back and needs a remark. */
  sms_count: number;
  amount_paid?: number | null;
  reference?: string | null;
  remark?: string | null;
}

export interface WebUserSmsHistory {
  id: number;
  type: "credit" | "correction";
  sms_count: number;
  balance_after: number | null;
  amount_paid: string | number | null;
  reference: string | null;
  remark: string | null;
  created_by: string | null;
  created_at: string;
}

/** The signed-in web user's own wallet: GET /web/sms-wallet. */
export interface MySmsWallet {
  has_wallet: boolean;
  is_active?: boolean;
  sms_on?: boolean;
  sms_left?: number;
  used_this_month?: number;
  last_added?: { sms_count: number; created_at: string } | null;
  /** Sub-users see the wallet but only the account owner can switch it. */
  can_change?: boolean;
}

export const smsWalletApi = {
  // Admin panel
  getWebUsers: () => api.get<{ success: boolean; data: WebUserSms[] }>("/sms/web-users"),
  changeBalance: (webUserId: number, change: WebUserSmsChange) =>
    api.post<{ success: boolean; message?: string; sms_left: number }>(`/sms/web-users/${webUserId}/credit`, change),
  setActive: (webUserId: number, active: boolean) =>
    api.put(`/sms/web-users/${webUserId}`, { is_active: active ? 1 : 0 }),
  getHistory: (webUserId: number) =>
    api.get<{ success: boolean; data: WebUserSmsHistory[] }>(`/sms/web-users/${webUserId}/transactions`),

  // The web user's own
  getMine: () => api.get<{ success: boolean; data: MySmsWallet }>("/web/sms-wallet"),
  setMineOn: (on: boolean) => api.put("/web/sms-wallet", { sms_on: on ? 1 : 0 }),
};
