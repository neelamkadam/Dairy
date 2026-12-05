import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { format } from "date-fns";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { bansiApi, bansiError, type BansiProduct, type BansiPurchaseReport } from "@/services/bansiCattleFeedApi";
import { ddmmyyyy, fmtKg, money, monthStart, parseBags } from "./bansiFigures";

interface Props {
  userId: number;
  products: BansiProduct[];
  active: boolean;
  onChanged: () => void;
}

export const PurchasesTab = ({ userId, products, active, onChanged }: Props) => {
  const { t } = useTranslation();
  const today = format(new Date(), "yyyy-MM-dd");
  const activeProducts = products.filter((p) => p.is_active);

  const [productId, setProductId] = useState("");
  const [date, setDate] = useState(today);
  const [bags, setBags] = useState("");
  const [rate, setRate] = useState("");
  const [supplier, setSupplier] = useState("");
  const [billNo, setBillNo] = useState("");
  const [busy, setBusy] = useState(false);

  const [from, setFrom] = useState(monthStart(today));
  const [to, setTo] = useState(today);
  const [report, setReport] = useState<BansiPurchaseReport | null>(null);

  const product = products.find((p) => String(p.id) === productId);

  useEffect(() => {
    if (!productId && activeProducts[0]) setProductId(String(activeProducts[0].id));
  }, [productId, activeProducts]);

  useEffect(() => {
    setRate(product ? String(product.purchase_rate_per_bag || "") : "");
  }, [product?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      setReport(await bansiApi.purchases(userId, { from, to }));
    } catch (error) {
      toast.error(bansiError(error, t("bansi_load_failed", "Could not load Bansi Cattle Feed")));
    }
  }, [userId, from, to, t]);

  useEffect(() => {
    if (active) load();
  }, [active, load]);

  const add = async () => {
    const n = parseBags(bags);
    const r = rate.trim() === "" ? undefined : Number(rate);
    if (!product || !n) return toast.error(t("bansi_pick_product_bags", "Pick a product and enter whole bags"));
    if (r !== undefined && !(r >= 0)) return toast.error(t("bansi_err_purchase", "Purchase rate per bag must be 0 or more"));
    setBusy(true);
    try {
      const res = await bansiApi.createPurchase(userId, {
        product_id: product.id,
        purchase_date: date,
        bags: n,
        rate_per_bag: r,
        supplier: supplier.trim() || undefined,
        bill_no: billNo.trim() || undefined,
      });
      toast.success(res.data?.message || t("saved", "Saved"));
      setBags("");
      setBillNo("");
      await load();
      onChanged();
    } catch (error) {
      toast.error(bansiError(error, t("bansi_save_failed", "Could not save")));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: number) => {
    if (!window.confirm(t("bansi_delete_purchase_confirm", "Delete this purchase? Its bags come off central stock."))) return;
    try {
      await bansiApi.deletePurchase(userId, id);
      toast.success(t("deleted", "Deleted"));
      await load();
      onChanged();
    } catch (error) {
      toast.error(bansiError(error, t("bansi_delete_failed", "Could not delete")));
    }
  };

  const n = parseBags(bags);

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-indigo-100 bg-indigo-50/40 p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
          <div className="space-y-1.5 md:col-span-2">
            <Label>{t("product", "Product")}</Label>
            <Select value={productId} onValueChange={setProductId}>
              <SelectTrigger className="w-full bg-white"><SelectValue placeholder={t("select_product", "Select product")} /></SelectTrigger>
              <SelectContent className="bg-white">
                {activeProducts.map((p) => (
                  <SelectItem key={p.id} value={String(p.id)}>{p.name} · {p.bag_weight_kg} kg</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>{t("date", "Date")}</Label>
            <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className="bg-white" />
          </div>
          <div className="space-y-1.5">
            <Label>{t("bags", "Bags")}</Label>
            <Input type="number" min={1} step={1} value={bags} onChange={(e) => setBags(e.target.value)} className="bg-white" />
          </div>
          <div className="space-y-1.5">
            <Label>{t("bansi_rate_per_bag", "Rate / bag (₹)")}</Label>
            <Input type="number" min={0} step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} className="bg-white" />
          </div>
          <Button onClick={add} disabled={busy || !product} className="bg-indigo-600 hover:bg-indigo-700 text-white h-10">
            <Plus className="w-4 h-4 mr-1" />
            {t("bansi_add_purchase", "Add purchase")}
          </Button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
          <div className="space-y-1.5 md:col-span-2">
            <Label>{t("bansi_supplier", "Supplier")}</Label>
            <Input value={supplier} onChange={(e) => setSupplier(e.target.value)} maxLength={150} className="bg-white" placeholder="Bansi Feeds" />
          </div>
          <div className="space-y-1.5">
            <Label>{t("bansi_bill_no", "Bill no.")}</Label>
            <Input value={billNo} onChange={(e) => setBillNo(e.target.value)} maxLength={60} className="bg-white" />
          </div>
          <div className="md:col-span-3 text-sm text-slate-600">
            {product && n ? (
              <>
                = <b>{fmtKg(n * product.bag_weight_kg)}</b> · {t("amount", "Amount")} <b>{money(n * (Number(rate) || 0))}</b>
              </>
            ) : (
              t("bansi_purchase_hint", "Bags bought go into central stock, ready to allot to VLCs.")
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label>{t("from", "From")}</Label>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="bg-white" />
        </div>
        <div className="space-y-1.5">
          <Label>{t("to", "To")}</Label>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="bg-white" />
        </div>
        {report && (
          <div className="ml-auto text-sm text-slate-700">
            {report.totals.entries} {t("bansi_entries", "entries")} · <b>{report.totals.bags}</b> {t("bags", "bags")} · <b>{fmtKg(report.totals.qty_kg)}</b> · <b>{money(report.totals.amount)}</b>
          </div>
        )}
      </div>

      <div className="border border-slate-100 rounded-2xl overflow-x-auto bg-white">
        <Table>
          <TableHeader className="bg-slate-50">
            <TableRow>
              <TableHead className="font-bold text-slate-600 uppercase text-xs">{t("date", "Date")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs">{t("product", "Product")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs text-right">{t("bags", "Bags")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs text-right">{t("bansi_kg", "Kg")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs text-right">{t("bansi_rate_per_bag", "Rate / bag (₹)")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs text-right">{t("amount", "Amount")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs">{t("bansi_supplier", "Supplier")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs text-right">{t("action", "Action")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {report?.data.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="whitespace-nowrap">{ddmmyyyy(r.purchase_date)}</TableCell>
                <TableCell className="font-semibold">{r.product_name}</TableCell>
                <TableCell className="text-right">{r.bags}</TableCell>
                <TableCell className="text-right">{fmtKg(r.qty_kg)}</TableCell>
                <TableCell className="text-right">{money(r.rate_per_bag)}</TableCell>
                <TableCell className="text-right font-semibold">{money(r.amount)}</TableCell>
                <TableCell className="text-sm text-slate-600">
                  {r.supplier || "—"}
                  {r.bill_no && <span className="text-xs text-slate-500"> · {t("bansi_bill_no", "Bill no.")} {r.bill_no}</span>}
                </TableCell>
                <TableCell className="text-right">
                  <Button size="sm" variant="outline" className="text-rose-600 border-rose-200" onClick={() => remove(r.id)}>
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {!report?.data.length && (
              <TableRow>
                <TableCell colSpan={8} className="py-12 text-center text-slate-500">{t("bansi_no_purchases", "No purchases in this period")}</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
};
