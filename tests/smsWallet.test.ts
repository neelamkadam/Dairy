import { describe, expect, it } from "vitest";
import { changeError, matchesWebUser, packError, walletStatus, withGst } from "@/utils/smsWallet";
import { razorpayContact } from "@/utils/razorpay";
import type { WebUserSms } from "@/services/smsWalletApi";

const user = (overrides: Partial<WebUserSms> = {}): WebUserSms => ({
  web_user_id: 7,
  name: "Bansi Dairy",
  email: "bansi@example.com",
  mobile_number: "9000000000",
  vlc_count: 12,
  has_wallet: true,
  is_active: true,
  sms_on: true,
  sms_left: 900,
  used_this_month: 100,
  total_added: 1000,
  total_paid: 250,
  ...overrides,
});

describe("wallet status", () => {
  it("says what stops SMS first", () => {
    expect(walletStatus(user({ has_wallet: false })).key).toBe("none");
    expect(walletStatus(user({ is_active: false, sms_on: false, sms_left: 0 })).key).toBe("off_admin");
    expect(walletStatus(user({ sms_on: false, sms_left: 0 })).key).toBe("off_user");
    expect(walletStatus(user({ sms_left: 0 })).key).toBe("empty");
  });

  it("warns before it runs out", () => {
    expect(walletStatus(user({ sms_left: 50 })).key).toBe("low");
    expect(walletStatus(user({ sms_left: 51 })).key).toBe("sending");
  });
});

describe("adding and removing SMS", () => {
  const form = { mode: "add" as const, count: "1000", amountPaid: "", remark: "" };

  it("adding needs a whole number; the amount is optional", () => {
    expect(changeError(form, 0)).toBeNull();
    expect(changeError({ ...form, amountPaid: "250.50" }, 0)).toBeNull();
    expect(changeError({ ...form, count: "" }, 0)).not.toBeNull();
    expect(changeError({ ...form, count: "0" }, 0)).not.toBeNull();
    expect(changeError({ ...form, amountPaid: "2.5.1" }, 0)).not.toBeNull();
  });

  it("removing needs a reason and cannot go below zero", () => {
    expect(changeError({ ...form, mode: "remove", count: "10" }, 900)).not.toBeNull();
    expect(changeError({ ...form, mode: "remove", count: "10", remark: "typed twice" }, 900)).toBeNull();
    expect(changeError({ ...form, mode: "remove", count: "901", remark: "typed twice" }, 900)).toContain("900");
  });
});

it("search matches name, mobile and email", () => {
  expect(matchesWebUser(user(), "bansi")).toBe(true);
  expect(matchesWebUser(user(), "90000")).toBe(true);
  expect(matchesWebUser(user({ email: null }), "pune")).toBe(false);
});

describe("selling SMS online", () => {
  it("a pack needs a whole number of SMS and at least 1 rupee", () => {
    expect(packError({ count: "1000", price: "300" })).toBeNull();
    expect(packError({ count: "", price: "300" })).not.toBeNull();
    expect(packError({ count: "0", price: "300" })).not.toBeNull();
    expect(packError({ count: "1000", price: "" })).not.toBeNull();
    expect(packError({ count: "1000", price: "0.5" })).not.toBeNull();
    expect(packError({ count: "1000", price: "3.0.0" })).not.toBeNull();
  });

  it("works out GST to the paisa, the same as the server", () => {
    expect(withGst(300, 18)).toEqual({ gst: 54, total: 354 });
    expect(withGst(300.1, 18)).toEqual({ gst: 54.02, total: 354.12 });
  });

  it("gives Razorpay a +91 number, or nothing", () => {
    expect(razorpayContact("9000000007")).toBe("+919000000007");
    expect(razorpayContact("+91 90000-00007")).toBe("+919000000007");
    expect(razorpayContact("12345")).toBe("");
  });
});
