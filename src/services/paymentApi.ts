import { api } from "./config";
import { normalizeFarmerId } from "@/utils/farmerIdUtils";

export interface CreatePaymentRequest {
  date: string;
  dairy_id: string;
  farmer_id: string;
  farmer_name: string;
  // The three new heads go as 'other3' / 'awshad' / 'pashu_vima' (how the server stores them)
  payment_type: "Advance" | "Cattle Feed" | "Other1" | "Other2" | "other3" | "awshad" | "pashu_vima";
  amount_taken: number;
  received: number;
  descriptions?: string;
}

export type FarmerPaymentLogType = "advance" | "cattlefeed" | "other1" | "other2";

export interface CreateFarmerPaymentLogRequest {
  date: string;
  dairy_id: string | number;
  farmer_id: string | number;
  payment_type: FarmerPaymentLogType;
  farmer_name?: string;
  amount_taken?: number;
  received?: number;
  descriptions?: string;
  status?: number;
  stock?: number;
  stock_name?: string;
}

export interface UpdatePaymentRequest {
  amount_taken?: number;
  received?: number;
  descriptions?: string;
}

export interface GetPaymentParams {
  farmer_id?: string;
  dairyid?: string;
  datefrom?: string;
}

export interface GetFarmerPaymentLogsParams extends GetPaymentParams {
  dairy_id?: string;
  date?: string;
}

export const paymentApi = {
  create: (payload: CreatePaymentRequest) => {
    const normalized = {
      ...payload,
      farmer_id: normalizeFarmerId(payload.farmer_id)
    };
    return api.post("/payments", normalized);
  },

  update: (id: string, payload: UpdatePaymentRequest) => 
    api.put(`/payments/${id}`, payload),

  inactivate: (id: string) => 
    api.put(`/payments/inactivate/${id}`),

  activate: (id: string) => 
    api.put(`/payments/activate/${id}`),

  getPayments: (params: GetPaymentParams) => {
    const normalized = params.farmer_id 
      ? { ...params, farmer_id: normalizeFarmerId(params.farmer_id) }
      : params;
    return api.get("/payments/getpayment", { params: normalized });
  },

  delete: (id: string) => 
    api.delete(`/payments/delete/${id}`),

  getDairyBillSummary: (dairyId: string, dateFrom: string, dateTo: string) =>
    api.get("/payments/getdairybillsummary", {
      params: { dairy_id: dairyId, datefrom: dateFrom, dateto: dateTo }
    }),

  getFarmerPaymentLogs: (params: GetPaymentParams) => {
    const normalized = params.farmer_id 
      ? { ...params, farmer_id: normalizeFarmerId(params.farmer_id) }
      : params;
    return api.get("/farmer-payment-logs", { 
      params: { 
        ...normalized, 
        dairy_id: normalized.dairyid, 
        date: normalized.datefrom 
      } 
    });
  },

  createFarmerPaymentLog: (payload: CreateFarmerPaymentLogRequest) =>
    api.post("/farmer-payment-logs", payload),

  updateFarmerPaymentLog: (id: number | string, payload: Partial<CreateFarmerPaymentLogRequest>) =>
    api.put(`/farmer-payment-logs/${id}`, payload),

  deleteFarmerPaymentLog: (id: number | string) =>
    api.delete(`/farmer-payment-logs/${id}`),

  // Where the farmer stands against the VLC's advance limit; { enabled: false } with none.
  getAdvanceLimit: (dairyId: string | number, farmerId: string) =>
    api.get<{ success: boolean; data: AdvanceLimit }>("/payments/advance-limit", {
      params: { dairy_id: dairyId, farmer_id: normalizeFarmerId(farmerId) },
    }),
};

// GET /payments/advance-limit. The backend refuses (HTTP 422, code ADVANCE_LIMIT_EXCEEDED)
// any advance / cattle feed / Other1 / Other2 entry above `available`.
export type AdvanceLimit =
  | { enabled: false }
  | {
      enabled: true;
      percent: number;
      since: string; // yyyy-MM-dd, the day after the farmer's last finalized bill
      last_bill_end: string | null;
      milk_amount: number;
      old_dues: number;
      taken: number;
      received: number;
      owed: number;
      limit: number;
      available: number;
    };

/** The backend's own message for a failed payment request, when it sent one. */
export const paymentErrorMessage = (error: unknown): string | undefined =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message;
