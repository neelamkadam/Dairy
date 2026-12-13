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

/** SMS on sale online. Rupees; price is before GST, total_amount is what is paid. */
export interface SmsPack {
  id: number;
  sms_count: number;
  price: number;
  gst_amount: number;
  total_amount: number;
  is_active: boolean;
}

/** The admin panel's packs: GET /sms/packs. */
export interface SmsPackList {
  packs: SmsPack[];
  gst_percent: number;
  /** test: Razorpay test keys, so no money comes in and only test_web_users can buy. */
  mode: "off" | "test" | "live";
  test_web_users: number[];
  webhook_ready: boolean;
}

/** What the signed-in account can buy: GET /web/sms-wallet/packs. */
export interface SmsShop {
  /** false: buying online is not available to this account, and nothing else is set. */
  enabled: boolean;
  packs?: SmsPack[];
  gst_percent?: number;
  test_mode?: boolean;
  /** Sub-users see the packs, but only the account owner buys. */
  can_buy?: boolean;
}

/** An order the Razorpay window opens with. */
export interface SmsOrder {
  key_id: string;
  order_id: string;
  amount_paise: number;
  sms_count: number;
  payer: { name: string; email: string; contact: string };
}

/** One paid online purchase: GET /web/sms-wallet/orders. */
export interface SmsPurchase {
  id: number;
  sms_count: number;
  price: number;
  gst_percent: number;
  gst_amount: number;
  total_amount: number;
  is_test: boolean;
  payment_id: string;
  paid_at: string;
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
  getPacks: () => api.get<{ success: boolean; data: SmsPackList }>("/sms/packs"),
  addPack: (pack: { sms_count: number; price: number }) => api.post("/sms/packs", pack),
  savePack: (id: number, pack: { sms_count: number; price: number; is_active: 0 | 1 }) => api.put(`/sms/packs/${id}`, pack),

  // The web user's own
  getMine: () => api.get<{ success: boolean; data: MySmsWallet }>("/web/sms-wallet"),
  setMineOn: (on: boolean) => api.put("/web/sms-wallet", { sms_on: on ? 1 : 0 }),
  getShop: () => api.get<{ success: boolean; data: SmsShop }>("/web/sms-wallet/packs"),
  createOrder: (packId: number) =>
    api.post<{ success: boolean; data: SmsOrder }>("/web/sms-wallet/orders", { pack_id: packId }),
  /** Asks the server to ask Razorpay; paid means the SMS are in the wallet. */
  checkOrder: (orderId: string) =>
    api.post<{ success: boolean; data: { paid: boolean; sms_count: number; sms_left: number | null } }>(
      `/web/sms-wallet/orders/${orderId}/check`
    ),
  getPurchases: () => api.get<{ success: boolean; data: SmsPurchase[] }>("/web/sms-wallet/orders"),
};
