import { api } from "./config";

// Bansi Cattle Feed, web admin side: /bansi-cattlefeed/admin/* (bk/controllers/bansiCattleFeedController.js).
// Every call carries the web user's id; the server works on its owner admin's data.

export interface BansiCycle {
  start: string;
  end: string;
  days: number;
}

export interface BansiCarryOver {
  outstanding_kg: number;
  cycle_start: string;
  cycle_end: string;
}

export interface BansiBlock {
  code: string;
  message: string;
}

export interface BansiProduct {
  id: number;
  name: string;
  bag_weight_kg: number;
  selling_rate_per_kg: number;
  selling_rate_per_bag: number;
  purchase_rate_per_bag: number;
  central_stock_kg: number;
  central_bags: number;
  central_loose_kg: number;
  is_active: boolean;
}

export interface BansiStockItem {
  product_id: number;
  name: string;
  bag_weight_kg: number;
  rate_per_kg: number;
  balance_kg: number;
  bags: number;
  loose_kg: number;
  value: number;
  is_active: boolean;
}

export interface BansiVlc {
  dairy_id: number;
  name: string;
  branchname: string | null;
  cycle: BansiCycle;
  frozen: boolean;
  frozen_at: string | null;
  carry_over: BansiCarryOver | null;
  stock: BansiStockItem[];
  balance_kg: number;
  stock_value: number;
  cycle_allotted_bags: number;
  cycle_allotted_kg: number;
  cycle_sold_kg: number;
  cycle_sold_amount: number;
  cycle_sales: number;
  pending_requests: number;
}

export interface BansiOverview {
  today: string;
  products: BansiProduct[];
  vlcs: BansiVlc[];
  pending_requests: number;
}

export type BansiRequestStatus = "pending" | "approved" | "rejected" | "cancelled";

export interface BansiRequest {
  id: number;
  dairy_id: number;
  dairy_name: string | null;
  branchname: string | null;
  product_id: number;
  product_name: string;
  bag_weight_kg: number;
  bags_requested: number;
  note: string | null;
  status: BansiRequestStatus;
  bags_approved: number | null;
  admin_note: string | null;
  allotment_id: number | null;
  requested_at: string;
  decided_at: string | null;
  blocked: BansiBlock | null;
}

export interface BansiPurchase {
  id: number;
  purchase_date: string;
  product_id: number;
  product_name: string;
  bags: number;
  bag_weight_kg: number;
  qty_kg: number;
  rate_per_bag: number;
  amount: number;
  supplier: string | null;
  bill_no: string | null;
  note: string | null;
}

export interface BansiPurchaseReport {
  from: string;
  to: string;
  data: BansiPurchase[];
  summary: { product_id: number; product_name: string; bags: number; qty_kg: number; amount: number }[];
  totals: { entries: number; bags: number; qty_kg: number; amount: number };
}

export interface BansiAllotment {
  id: number;
  dairy_id: number;
  dairy_name: string | null;
  product_id: number;
  product_name: string;
  allot_date: string;
  bags: number;
  qty_kg: number;
  request_id: number | null;
  note: string | null;
}

export interface BansiClear {
  id: number;
  dairy_id: number;
  dairy_name: string | null;
  product_name: string;
  clear_date: string;
  qty_kg: number;
  clear_type: "return" | "writeoff";
  note: string | null;
}

export interface BansiFreeze {
  id: number;
  dairy_id: number;
  dairy_name: string | null;
  cycle_start: string;
  cycle_end: string;
  note: string | null;
  frozen_at: string;
}

export interface BansiSale {
  id: number;
  dairy_id: number;
  dairy_name: string | null;
  branchname: string | null;
  farmer_id: string;
  farmer_name: string | null;
  product_id: number;
  product_name: string;
  sale_date: string;
  qty_kg: number;
  rate_per_kg: number;
  amount: number;
}

export interface BansiSalesGroup {
  sales: number;
  qty_kg: number;
  amount: number;
  farmers: number;
}

export interface BansiSalesReport {
  from: string;
  to: string;
  data: BansiSale[];
  by_vlc: (BansiSalesGroup & { dairy_id: number; dairy_name: string | null; branchname: string | null })[];
  by_product: (BansiSalesGroup & { product_id: number; product_name: string })[];
  totals: BansiSalesGroup;
}

export interface BansiStockReport {
  from: string;
  to: string;
  data: {
    central: {
      product_id: number;
      product_name: string;
      bag_weight_kg: number;
      opening_kg: number;
      purchased_kg: number;
      allotted_kg: number;
      taken_back_kg: number;
      closing_kg: number;
    }[];
    vlc: {
      dairy_id: number;
      dairy_name: string;
      branchname: string | null;
      product_id: number;
      product_name: string;
      opening_kg: number;
      allotted_kg: number;
      sold_kg: number;
      sold_amount: number;
      taken_back_kg: number;
      written_off_kg: number;
      closing_kg: number;
    }[];
  };
}

export interface ProductInput {
  name?: string;
  bag_weight_kg?: number;
  selling_rate_per_kg?: number;
  purchase_rate_per_bag?: number;
  is_active?: boolean;
}

export interface PurchaseInput {
  product_id: number;
  purchase_date: string;
  bags: number;
  rate_per_bag?: number;
  supplier?: string;
  bill_no?: string;
  note?: string;
}

const BASE = "/bansi-cattlefeed/admin";
type Range = { from: string; to: string };

/** The server's message for a refused call (it is written to be shown as is). */
export const bansiError = (error: unknown, fallback: string) =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

export const bansiApi = {
  overview: (userId: number) =>
    api.get<{ success: boolean; data: BansiOverview }>(`${BASE}/overview`, { params: { user_id: userId } }).then((r) => r.data.data),

  products: (userId: number) =>
    api.get<{ success: boolean; data: BansiProduct[] }>(`${BASE}/products`, { params: { user_id: userId } }).then((r) => r.data.data),
  createProduct: (userId: number, input: ProductInput) => api.post(`${BASE}/products`, { user_id: userId, ...input }),
  updateProduct: (userId: number, id: number, input: ProductInput) => api.put(`${BASE}/products/${id}`, { user_id: userId, ...input }),

  purchases: (userId: number, range: Range, productId?: number) =>
    api
      .get<BansiPurchaseReport & { success: boolean }>(`${BASE}/purchases`, { params: { user_id: userId, ...range, product_id: productId || undefined } })
      .then((r) => r.data),
  createPurchase: (userId: number, input: PurchaseInput) => api.post(`${BASE}/purchases`, { user_id: userId, ...input }),
  deletePurchase: (userId: number, id: number) => api.delete(`${BASE}/purchases/${id}`, { params: { user_id: userId } }),

  requests: (userId: number, status: BansiRequestStatus | "all") =>
    api.get<{ success: boolean; data: BansiRequest[] }>(`${BASE}/requests`, { params: { user_id: userId, status } }).then((r) => r.data.data),
  approveRequest: (userId: number, id: number, bags: number, adminNote?: string) =>
    api.post(`${BASE}/requests/${id}/approve`, { user_id: userId, bags, admin_note: adminNote || undefined }),
  rejectRequest: (userId: number, id: number, adminNote?: string) =>
    api.post(`${BASE}/requests/${id}/reject`, { user_id: userId, admin_note: adminNote || undefined }),

  allotments: (userId: number, range: Range, dairyId?: number) =>
    api
      .get<{ success: boolean; data: BansiAllotment[] }>(`${BASE}/allotments`, { params: { user_id: userId, ...range, dairy_id: dairyId || undefined } })
      .then((r) => r.data.data),
  allot: (userId: number, dairyId: number, productId: number, bags: number, note?: string) =>
    api.post(`${BASE}/allotments`, { user_id: userId, dairy_id: dairyId, product_id: productId, bags, note: note || undefined }),
  undoAllotment: (userId: number, id: number) => api.delete(`${BASE}/allotments/${id}`, { params: { user_id: userId } }),

  clears: (userId: number, range: Range) =>
    api.get<{ success: boolean; data: BansiClear[] }>(`${BASE}/clears`, { params: { user_id: userId, ...range } }).then((r) => r.data.data),
  clear: (
    userId: number,
    input: { dairy_id: number; product_id?: number; qty_kg?: number; clear_type: "return" | "writeoff"; note?: string },
  ) => api.post(`${BASE}/clears`, { user_id: userId, ...input }),

  freeze: (userId: number, dairyIds: number[], date?: string, note?: string) =>
    api.post(`${BASE}/freeze`, { user_id: userId, dairy_ids: dairyIds, date: date || undefined, note: note || undefined }),
  unfreeze: (userId: number, dairyId: number, cycleStart: string) =>
    api.post(`${BASE}/unfreeze`, { user_id: userId, dairy_id: dairyId, cycle_start: cycleStart }),
  freezes: (userId: number, dairyId?: number) =>
    api
      .get<{ success: boolean; data: BansiFreeze[] }>(`${BASE}/freezes`, { params: { user_id: userId, dairy_id: dairyId || undefined } })
      .then((r) => r.data.data),

  salesReport: (userId: number, range: Range, dairyId?: number, productId?: number) =>
    api
      .get<BansiSalesReport & { success: boolean }>(`${BASE}/reports/sales`, {
        params: { user_id: userId, ...range, dairy_id: dairyId || undefined, product_id: productId || undefined },
      })
      .then((r) => r.data),
  stockReport: (userId: number, range: Range) =>
    api.get<BansiStockReport & { success: boolean }>(`${BASE}/reports/stock`, { params: { user_id: userId, ...range } }).then((r) => r.data),
};
