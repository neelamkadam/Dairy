import { useState } from "react";
import { useTranslation } from "react-i18next";
import { format } from "date-fns";
import { toast } from "react-toastify";
import { Loader2, ReceiptText, ShoppingCart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { smsWalletApi, type SmsOrder, type SmsPack, type SmsPurchase, type SmsShop } from "@/services/smsWalletApi";
import { loadRazorpay, openRazorpay } from "@/utils/razorpay";
import { formatCount, formatRate, formatRupees } from "@/utils/smsAccess";

// Buy SMS on the SMS wallet card: pick a pack, pay on Razorpay, and the server adds the
// SMS. The server asks Razorpay itself whether it was paid, and also adds them when this
// page is closed half way, so nothing here decides about SMS.

const CHECK_TRIES = 6;
const CHECK_EVERY_MS = 2000;

const messageOf = (error: unknown) =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message;

/** True once the server has added the SMS. A payment can take a few seconds to settle. */
async function waitUntilPaid(order: SmsOrder, tries: number): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, CHECK_EVERY_MS));
    try {
      const { data } = await smsWalletApi.checkOrder(order.order_id);
      if (data.data.paid) return true;
    } catch {
      // A dropped connection says nothing about the payment: ask again
    }
  }
  return false;
}

const BuySms = ({ shop, onBought }: { shop: SmsShop; onBought: () => void }) => {
  const { t } = useTranslation();
  const packs = shop.packs ?? [];
  const [picking, setPicking] = useState(false);
  const [packId, setPackId] = useState<number | null>(null);
  const [paying, setPaying] = useState(false);

  const [showPurchases, setShowPurchases] = useState(false);
  const [purchases, setPurchases] = useState<SmsPurchase[] | null>(null);

  const pack = packs.find((p) => p.id === packId) ?? null;

  const openPicker = () => {
    setPackId(packs[0]?.id ?? null);
    setPicking(true);
  };

  const pay = async (chosen: SmsPack) => {
    const sms = formatCount(chosen.sms_count);
    setPicking(false); // an open dialog would block the payment window
    setPaying(true);
    try {
      await loadRazorpay(); // first, so a blocked script never leaves an order behind
      const { data } = await smsWalletApi.createOrder(chosen.id);
      const reported = await openRazorpay(data.data, `${sms} SMS`);
      // Checked even when the window was closed: a UPI payment can finish after that
      if (await waitUntilPaid(data.data, reported ? CHECK_TRIES : 1)) {
        toast.success(t("sms_bought", { sms, defaultValue: "{{sms}} SMS added to your account." }));
        onBought();
      } else if (reported) {
        toast.info(t("sms_payment_pending", "Payment received. The SMS will be added in a few minutes."));
      } else {
        toast.info(t("sms_payment_not_done", "Payment not completed. If money was deducted, the SMS are added automatically or the money is returned."));
      }
    } catch (err) {
      toast.error(messageOf(err) || t("sms_payment_open_failed", "Could not open the payment. Check your internet and try again."));
    } finally {
      setPaying(false);
    }
  };

  const openPurchases = async () => {
    setPurchases(null);
    setShowPurchases(true);
    try {
      const { data } = await smsWalletApi.getPurchases();
      setPurchases(data.data);
    } catch (err) {
      setShowPurchases(false);
      toast.error(messageOf(err) || t("oops_something_went_wrong"));
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm" className="bg-blue-600 hover:bg-blue-700"
          onClick={openPicker} disabled={paying || !shop.can_buy}
        >
          {paying ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <ShoppingCart className="h-4 w-4 mr-1" />}
          {t("sms_buy", "Buy SMS")}
        </Button>
        <Button size="sm" variant="outline" onClick={openPurchases}>
          <ReceiptText className="h-4 w-4 mr-1" />
          {t("sms_purchases", "Online purchases")}
        </Button>
        {!shop.can_buy && (
          <span className="text-xs text-gray-400">{t("sms_owner_buys", "Only the account owner can buy SMS.")}</span>
        )}
      </div>

      <Dialog open={picking} onOpenChange={setPicking}>
        <DialogContent className="sm:max-w-[460px] bg-white">
          <DialogHeader>
            <DialogTitle>{t("sms_buy", "Buy SMS")}</DialogTitle>
            <DialogDescription>
              {t("sms_buy_hint", "The SMS are added to your account as soon as the payment goes through.")}
            </DialogDescription>
          </DialogHeader>

          {shop.test_mode && (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {t("sms_buy_test_mode", "Test mode: no real money is charged.")}
            </p>
          )}

          <div className="max-h-[50vh] space-y-2 overflow-y-auto" role="radiogroup" aria-label={t("sms_buy", "Buy SMS")}>
            {packs.map((p) => (
              <button
                key={p.id} type="button" role="radio" aria-checked={p.id === packId}
                onClick={() => setPackId(p.id)}
                className={cn(
                  "flex w-full items-center justify-between gap-3 rounded-lg border px-3.5 py-3 text-left transition-colors",
                  p.id === packId ? "border-blue-600 bg-blue-50/60" : "border-gray-200 hover:bg-gray-50"
                )}
              >
                <span>
                  <span className="block font-semibold text-gray-900">{formatCount(p.sms_count)} SMS</span>
                  <span className="block text-xs text-gray-500">
                    {t("sms_rate_each", { rate: formatRate(p.price / p.sms_count), defaultValue: "{{rate}} per SMS" })}
                  </span>
                </span>
                <span className="text-right tabular-nums">
                  <span className="block font-semibold text-gray-900">{formatRupees(p.total_amount)}</span>
                  <span className="block text-xs text-gray-500">
                    {formatRupees(p.price)} + {formatRupees(p.gst_amount)} GST
                  </span>
                </span>
              </button>
            ))}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setPicking(false)}>{t("cancel", "Cancel")}</Button>
            <Button className="bg-blue-600 hover:bg-blue-700" disabled={!pack} onClick={() => pack && pay(pack)}>
              {t("sms_buy_pay", { amount: formatRupees(pack?.total_amount ?? 0), defaultValue: "Pay {{amount}}" })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showPurchases} onOpenChange={setShowPurchases}>
        <DialogContent className="sm:max-w-[720px] bg-white">
          <DialogHeader>
            <DialogTitle>{t("sms_purchases", "Online purchases")}</DialogTitle>
            <DialogDescription className="sr-only">{t("sms_purchases", "Online purchases")}</DialogDescription>
          </DialogHeader>
          <div className="max-h-[420px] overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("date", "Date")}</TableHead>
                  <TableHead className="text-right">SMS</TableHead>
                  <TableHead className="text-right">{t("sms_price", "Price")}</TableHead>
                  <TableHead className="text-right">GST</TableHead>
                  <TableHead className="text-right">{t("total", "Total")}</TableHead>
                  <TableHead>{t("sms_payment_id", "Payment ID")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!purchases?.length ? (
                  <TableRow>
                    <TableCell colSpan={6} className="h-24 text-center text-gray-500">
                      {purchases
                        ? t("sms_no_purchases", "Nothing bought online yet.")
                        : <Loader2 className="mx-auto h-5 w-5 animate-spin text-blue-600" />}
                    </TableCell>
                  </TableRow>
                ) : purchases.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="whitespace-nowrap">{format(new Date(row.paid_at), "dd MMM yyyy, hh:mm a")}</TableCell>
                    <TableCell className="text-right tabular-nums font-medium">{formatCount(row.sms_count)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatRupees(row.price)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatRupees(row.gst_amount)} <span className="text-xs text-gray-400">({row.gst_percent}%)</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-medium">{formatRupees(row.total_amount)}</TableCell>
                    <TableCell className="text-xs text-gray-500">{row.payment_id}{row.is_test && " (TEST)"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default BuySms;
