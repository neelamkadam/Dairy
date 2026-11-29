import { api } from "./config";
import {
  normalizePriority,
  rememberBillHeadConfig,
  cachedBillHeadConfig,
  defaultBillHeadConfig,
  type BillHeadConfig,
  type DebtHead,
  type SwitchableHead,
} from "@/utils/billHeads";

// A VLC's bill heads: GET / PUT /bill-heads (bk/controllers/billHeadsController.js),
// and farmers' own Seva Shulak amounts: /seva-shulak-overrides.

export interface HeadChange {
  enabled?: boolean;
  labels?: { en?: string | null; mr?: string | null; hi?: string | null };
  default_amount?: number;
}

export interface SevaShulakOverride {
  id: number;
  dairy_id: number;
  farmer_id: string;
  amount: string | number;
  effective_from: string;
  created_at?: string;
}

export const billHeadsApi = {
  /** The VLC's bill heads; the last ones seen (or defaults) when the server cannot be reached. */
  get: async (dairyId: number | string): Promise<BillHeadConfig> => {
    try {
      const { data } = await api.get("/bill-heads", { params: { dairy_id: dairyId } });
      if (data?.success && data.data) return rememberBillHeadConfig(dairyId, data.data);
    } catch (error) {
      console.error("❌ [API ERROR] getBillHeads:", error);
    }
    return cachedBillHeadConfig(dairyId) || defaultBillHeadConfig();
  },

  /** Saves switches / names / the Seva Shulak default and, optionally, the deduction order. */
  save: async (
    dairyId: number | string,
    change: { heads?: Partial<Record<SwitchableHead, HeadChange>>; priority?: DebtHead[] }
  ): Promise<BillHeadConfig> => {
    const body: any = { dairy_id: dairyId };
    if (change.heads) body.heads = change.heads;
    if (change.priority) body.priority = normalizePriority(change.priority);
    const { data } = await api.put("/bill-heads", body);
    return rememberBillHeadConfig(dairyId, data.data);
  },

  getSevaOverrides: (dairyId: number | string, farmerId?: string) =>
    api.get("/seva-shulak-overrides", { params: { dairy_id: dairyId, ...(farmerId ? { farmer_id: farmerId } : {}) } }),

  /** One effective date for every farmer listed; amount 0 = the farmer pays no Seva Shulak. */
  createSevaOverrides: (dairyId: number | string, effectiveFrom: string, farmers: { farmer_id: string; amount: number }[]) =>
    api.post("/seva-shulak-overrides", { dairy_id: dairyId, effective_from: effectiveFrom, farmers }),

  deleteSevaOverride: (id: number) => api.delete(`/seva-shulak-overrides/${id}`),
};
