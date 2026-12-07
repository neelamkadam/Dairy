import { describe, expect, it } from "vitest";
import { matchesSearch, packAmount, parseRate, smsStatus, smsTotals } from "@/utils/smsAccess";
import type { SmsDairy } from "@/services/smsApi";

const dairy = (overrides: Partial<SmsDairy> = {}): SmsDairy => ({
  dairy_id: 12,
  dairy_name: "Shivam Dairy",
  branchname: "Kolhapur",
  ownername: "R Patil",
  villagename: "Kagal",
  server_mode: true,
  phone_sms: false,
  billing_id: 3,
  has_access: true,
  access_active: true,
  sending: true,
  billing_mode: "prepaid",
  balance: "250.0000",
  plan_id: null,
  plan_name: null,
  price_per_sms: "0.2500",
  free_sms_per_month: 0,
  effective_price_per_sms: "0.2500",
  effective_free_sms: "0",
  low_balance_threshold: "0",
  effective_from: null,
  remark: null,
  updated_at: null,
  segments_this_month: "40",
  charge_this_month: "10.0000",
  total_credited: "250.0000",
  sms_left: 1000,
  ...overrides,
});

describe("SMS access status", () => {
  it("a dairy never given SMS shows no access even if it ticked SMS itself", () => {
    expect(smsStatus(dairy({ has_access: false, access_active: false, server_mode: true })).key).toBe("no_access");
  });

  it("a paused dairy shows paused before anything else", () => {
    expect(smsStatus(dairy({ access_active: false, sms_left: 0 })).key).toBe("paused");
  });

  it("access given but the dairy still sends from its phone's SIM is called out", () => {
    const status = smsStatus(dairy({ server_mode: false, phone_sms: true }));
    expect([status.key, status.label]).toEqual(["phone_sms", "On phone SMS"]);
  });

  it("access given but SMS off in the app reads differently from phone SMS", () => {
    expect(smsStatus(dairy({ server_mode: false, phone_sms: false })).label).toBe("SMS off in app");
  });

  it("an empty prepaid pack stops sending", () => {
    expect(smsStatus(dairy({ sms_left: 0 })).key).toBe("pack_empty");
  });

  it("postpaid never runs out of pack", () => {
    expect(smsStatus(dairy({ billing_mode: "postpaid", sms_left: null })).key).toBe("sending");
  });
});

describe("SMS packs", () => {
  it("1000 SMS at ₹0.25 costs ₹250", () => {
    expect(packAmount(1000, 0.25)).toBe(250);
  });

  it("rounds to the paisa", () => {
    expect(packAmount(3, 0.1234)).toBe(0.37);
    expect(packAmount(7, 0.17)).toBe(1.19);
  });

  it("nothing to charge without a count or a rate", () => {
    expect(packAmount(0, 0.25)).toBe(0);
    expect(packAmount(1000, 0)).toBe(0);
  });

  it("parses a typed rate, refusing negatives and junk", () => {
    expect(parseRate("0.25")).toBe(0.25);
    expect(parseRate("")).toBeNull();
    expect(parseRate("-1")).toBeNull();
    expect(parseRate("abc")).toBeNull();
  });
});

describe("SMS overview", () => {
  it("totals count only dairies that are really sending", () => {
    const totals = smsTotals([
      dairy(),
      dairy({ dairy_id: 13, access_active: false, segments_this_month: "5", charge_this_month: "1.5" }),
      dairy({ dairy_id: 14, has_access: false, access_active: false, segments_this_month: 0, charge_this_month: 0 }),
    ]);
    expect(totals).toEqual({ withAccess: 2, sending: 1, smsThisMonth: 45, chargedThisMonth: 11.5 });
  });

  it("search matches id, name, branch, owner and village", () => {
    expect(matchesSearch(dairy(), "12")).toBe(true);
    expect(matchesSearch(dairy(), "kagal")).toBe(true);
    expect(matchesSearch(dairy(), "pune")).toBe(false);
  });
});
