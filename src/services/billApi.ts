import { api } from "./config";
import { normalizeFarmerId } from "@/utils/farmerIdUtils";
import { BILL_HEADS_VERSION } from "@/utils/billHeads";

export interface GenerateBillRequest {
  farmer_id: string;
  dairy_id: number;
  date?: string;
  period_start: string;
  period_end: string;
  milk_total: number;
  advance_total: number;
  cattlefeed_total: number;
  other1_total: number;
  other2_total: number;
  received_total: number;
  net_payable: number;
  advance_remaining: number;
  cattlefeed_remaining: number;
  other1_remaining: number;
  other2_remaining: number;
}

export interface BulkBillRequest {
  success: boolean;
  dairy_id: number;
  records: Array<GenerateBillRequest & { status: string; is_finalized: number }>;
}

export const billApi = {
  // bill_heads_version: this page works out Other3 / Awshad / Pashu Vima / Seva Shulak.
  // Without it the server refuses bill saves for a VLC that uses them.
  generateBill: (payload: GenerateBillRequest) => {
    const normalized = {
      ...payload,
      farmer_id: normalizeFarmerId(payload.farmer_id),
      bill_heads_version: BILL_HEADS_VERSION
    };
    return api.post("/bill/generate", normalized);
  },

  generateBills: (billsData: BulkBillRequest) =>
    api.post("/bill/generatebills", { ...billsData, bill_heads_version: BILL_HEADS_VERSION }),

  downloadBill: (farmerId: string) => 
    api.get("/bill/bill-download", { 
      params: { farmer_id: normalizeFarmerId(farmerId) },
      responseType: "blob"
    }),

  getFarmerReport: (params: { dairy_id: number; start_date: string; end_date: string }) =>
    api.get("/bill/farmer-report", { params }),
};
