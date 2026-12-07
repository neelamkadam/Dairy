import { api } from "./config";

/** One dairy as the admin SMS page sees it: GET /sms/dairies. */
export interface SmsDairy {
  dairy_id: number;
  dairy_name: string | null;
  branchname: string | null;
  ownername: string | null;
  villagename: string | null;
  /** The dairy's own SMS tick in its General Settings. */
  dairy_sms_switch: boolean;
  billing_id: number | null;
  /** An admin gave this dairy SMS. Without it nothing is sent, whatever the dairy ticks. */
  has_access: boolean;
  /** Access given and not paused. */
  access_active: boolean;
  /** Both switches on: collection SMS actually go out. */
  sending: boolean;
  billing_mode: "prepaid" | "postpaid" | null;
  /** Prepaid pack balance in rupees. */
  balance: string | number | null;
  plan_id: number | null;
  plan_name: string | null;
  price_per_sms: string | number | null;
  free_sms_per_month: number | null;
  effective_price_per_sms: string | number;
  effective_free_sms: string | number;
  low_balance_threshold: string | number | null;
  effective_from: string | null;
  remark: string | null;
  updated_at: string | null;
  segments_this_month: string | number;
  charge_this_month: string | number;
  total_credited: string | number;
  /** SMS left in the prepaid pack at the current rate; null when not prepaid or free. */
  sms_left: number | null;
}

export interface SmsAccessPayload {
  dairy_id: number;
  plan_id?: number | null;
  price_per_sms: number | null;
  free_sms_per_month: number | null;
  billing_mode: "prepaid" | "postpaid";
  low_balance_threshold?: number;
  is_active: 0 | 1;
  effective_from?: string | null;
  remark?: string | null;
  /** Also sets the dairy's own settings.sms switch. Leave out to keep it as is. */
  sms_enabled?: 0 | 1;
}

export interface SmsPackPayload {
  dairy_id: number;
  sms_count: number;
  reference?: string | null;
  remark?: string | null;
}

export interface SmsWalletTransaction {
  id: number;
  dairy_id: number;
  type: "credit" | "debit";
  amount: string | number;
  balance_after: string | number;
  reference: string | null;
  remark: string | null;
  created_by: string | null;
  created_at: string;
}

export const smsApi = {
  getDairies: () => api.get("/sms/dairies"),

  /** Gives access, edits rate/pack terms, or pauses (is_active: 0). */
  saveAccess: (payload: SmsAccessPayload) => api.put("/sms/billing", payload),

  /** Adds an SMS pack: credited as sms_count x the dairy's current rate. */
  givePack: (payload: SmsPackPayload) => api.post("/sms/billing/credit", payload),

  getPackHistory: (dairyId: number) =>
    api.get("/sms/billing/transactions", {
      params: { dairy_id: dairyId, type: "credit", from: "2020-01-01", limit: 200 },
    }),

  /** NeoDairy's own Fast2SMS wallet: what every dairy's SMS is paid from. */
  getProviderBalance: () => api.get("/sms/provider-balance"),
};
