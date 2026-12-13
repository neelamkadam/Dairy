import type { SmsOrder } from "@/services/smsWalletApi";

// Razorpay Checkout: the payment window. Its script has to come from Razorpay itself,
// and is only loaded once somebody starts to pay.

const SCRIPT_URL = "https://checkout.razorpay.com/v1/checkout.js";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

let loading: Promise<void> | null = null;

export function loadRazorpay(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.onload = () => resolve();
    script.onerror = () => {
      // Forget the failure, so trying again really tries again
      loading = null;
      script.remove();
      reject(new Error("Razorpay Checkout could not be loaded"));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/** "+91" and 10 digits, as Razorpay wants it; empty when there is no usable number. */
export function razorpayContact(mobile: string): string {
  const digits = mobile.replace(/\D/g, "");
  return digits.length >= 10 ? `+91${digits.slice(-10)}` : "";
}

/**
 * Opens the payment window. Resolves true when Razorpay reports a payment, false when
 * the window was closed. Either way only the server knows whether it was really paid.
 * Any dialog of ours must be closed first: it would block clicks on this window.
 */
export async function openRazorpay(order: SmsOrder, description: string): Promise<boolean> {
  await loadRazorpay();
  return new Promise((resolve) => {
    new window.Razorpay!({
      key: order.key_id,
      order_id: order.order_id,
      amount: order.amount_paise,
      currency: "INR",
      name: "NeoDairy",
      description,
      prefill: { name: order.payer.name, email: order.payer.email, contact: razorpayContact(order.payer.contact) },
      theme: { color: "#2563eb" },
      handler: () => resolve(true),
      modal: { confirm_close: true, ondismiss: () => resolve(false) },
    }).open();
  });
}
