import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { bansiApi, bansiError, type BansiProduct } from "@/services/bansiCattleFeedApi";
import { bagsText, money, parsePositive } from "./bansiFigures";

interface Props {
  userId: number;
  products: BansiProduct[];
  onChanged: () => void;
}

interface Form {
  name: string;
  bagWeight: string;
  rate: string;
  purchaseRate: string;
}

const EMPTY: Form = { name: "", bagWeight: "50", rate: "", purchaseRate: "" };

/** The form as the API wants it, or an error to show. */
const readForm = (f: Form) => {
  const name = f.name.trim();
  const bag_weight_kg = parsePositive(f.bagWeight, 100);
  const selling_rate_per_kg = parsePositive(f.rate);
  const purchase_rate_per_bag = f.purchaseRate.trim() === "" ? 0 : Number(f.purchaseRate);
  if (!name) return { error: "name" as const };
  if (bag_weight_kg === null) return { error: "weight" as const };
  if (selling_rate_per_kg === null) return { error: "rate" as const };
  if (!Number.isFinite(purchase_rate_per_bag) || purchase_rate_per_bag < 0) return { error: "purchase" as const };
  return { input: { name, bag_weight_kg, selling_rate_per_kg, purchase_rate_per_bag } };
};

export const ProductsTab = ({ userId, products, onChanged }: Props) => {
  const { t } = useTranslation();
  const [form, setForm] = useState<Form>(EMPTY);
  const [editing, setEditing] = useState<BansiProduct | null>(null);
  const [editForm, setEditForm] = useState<Form>(EMPTY);
  const [busy, setBusy] = useState(false);

  const errorText = (code: "name" | "weight" | "rate" | "purchase") =>
    ({
      name: t("bansi_err_name", "Enter the product name"),
      weight: t("bansi_err_weight", "Bag weight must be above 0 and at most 100 kg"),
      rate: t("bansi_err_rate", "Selling rate per kg must be above 0"),
      purchase: t("bansi_err_purchase", "Purchase rate per bag must be 0 or more"),
    })[code];

  const save = async (action: () => Promise<unknown>, fallback: string) => {
    setBusy(true);
    try {
      await action();
      toast.success(t("saved", "Saved"));
      onChanged();
      return true;
    } catch (error) {
      toast.error(bansiError(error, fallback));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    const read = readForm(form);
    if ("error" in read) return toast.error(errorText(read.error!));
    if (await save(() => bansiApi.createProduct(userId, read.input!), t("bansi_save_failed", "Could not save"))) setForm(EMPTY);
  };

  const openEdit = (p: BansiProduct) => {
    setEditing(p);
    setEditForm({ name: p.name, bagWeight: String(p.bag_weight_kg), rate: String(p.selling_rate_per_kg), purchaseRate: String(p.purchase_rate_per_bag) });
  };

  const update = async () => {
    if (!editing) return;
    const read = readForm(editForm);
    if ("error" in read) return toast.error(errorText(read.error!));
    if (await save(() => bansiApi.updateProduct(userId, editing.id, read.input!), t("bansi_save_failed", "Could not save"))) setEditing(null);
  };

  const fields = (f: Form, set: (f: Form) => void) => (
    <>
      <div className="space-y-1.5">
        <Label>{t("bansi_product_name", "Product name")}</Label>
        <Input value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} maxLength={100} placeholder="Bansi Gold" />
      </div>
      <div className="space-y-1.5">
        <Label>{t("bansi_bag_weight", "Bag weight (kg)")}</Label>
        <Input type="number" min={1} max={100} step="0.5" value={f.bagWeight} onChange={(e) => set({ ...f, bagWeight: e.target.value })} />
      </div>
      <div className="space-y-1.5">
        <Label>{t("bansi_selling_rate_kg", "Farmer rate (₹ per kg)")}</Label>
        <Input type="number" min={0} step="0.01" value={f.rate} onChange={(e) => set({ ...f, rate: e.target.value })} className="font-bold text-emerald-700" />
      </div>
      <div className="space-y-1.5">
        <Label>{t("bansi_purchase_rate_bag", "Purchase rate (₹ per bag)")}</Label>
        <Input type="number" min={0} step="0.01" value={f.purchaseRate} onChange={(e) => set({ ...f, purchaseRate: e.target.value })} />
      </div>
    </>
  );

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-emerald-100 bg-emerald-50/40 p-4">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
          {fields(form, setForm)}
          <Button onClick={add} disabled={busy} className="bg-emerald-600 hover:bg-emerald-700 text-white h-10">
            <Plus className="w-4 h-4 mr-1" />
            {t("bansi_add_product", "Add product")}
          </Button>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          {t("bansi_rate_hint", "The farmer rate is the same for every VLC. Changing it applies to new sales; each sale keeps the rate it was sold at.")}
        </p>
      </div>

      <div className="border border-slate-100 rounded-2xl overflow-x-auto bg-white">
        <Table>
          <TableHeader className="bg-slate-50">
            <TableRow>
              <TableHead className="font-bold text-slate-600 uppercase text-xs">{t("product", "Product")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs text-right">{t("bansi_bag", "Bag")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs text-right">{t("bansi_farmer_rate", "Farmer rate")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs text-right">{t("bansi_purchase_rate", "Purchase rate")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs text-right">{t("bansi_central_stock", "Central stock")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs">{t("active", "Active")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs text-right">{t("action", "Action")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {products.map((p) => (
              <TableRow key={p.id} className={p.is_active ? "" : "opacity-60"}>
                <TableCell className="font-bold text-slate-800">{p.name}</TableCell>
                <TableCell className="text-right">{p.bag_weight_kg} kg</TableCell>
                <TableCell className="text-right">
                  <div className="font-semibold text-emerald-700">{money(p.selling_rate_per_kg)}/kg</div>
                  <div className="text-xs text-slate-500">{money(p.selling_rate_per_bag)}/{t("bansi_bag", "bag")}</div>
                </TableCell>
                <TableCell className="text-right">{money(p.purchase_rate_per_bag)}/{t("bansi_bag", "bag")}</TableCell>
                <TableCell className="text-right">{bagsText(p.central_stock_kg, p.bag_weight_kg)}</TableCell>
                <TableCell>
                  <Switch
                    checked={p.is_active}
                    disabled={busy}
                    onCheckedChange={(on) => save(() => bansiApi.updateProduct(userId, p.id, { is_active: on }), t("bansi_save_failed", "Could not save"))}
                  />
                </TableCell>
                <TableCell className="text-right">
                  <Button size="sm" variant="outline" onClick={() => openEdit(p)}>
                    <Pencil className="w-4 h-4 mr-1" />
                    {t("edit", "Edit")}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {!products.length && (
              <TableRow>
                <TableCell colSpan={7} className="py-12 text-center text-slate-500">{t("bansi_no_products", "No products yet")}</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-slate-500">
        {t("bansi_inactive_hint", "A switched-off product cannot be bought, requested or allotted; VLCs can still sell what they already hold.")}
      </p>

      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="bg-white max-w-md">
          <DialogHeader>
            <DialogTitle>{t("bansi_edit_product", "Edit product")}</DialogTitle>
            <DialogDescription>
              {t("bansi_weight_locked_hint", "The bag weight cannot change once the product has been bought or allotted; add a new product for another bag size.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">{fields(editForm, setEditForm)}</div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditing(null)}>{t("cancel", "Cancel")}</Button>
            <Button onClick={update} disabled={busy} className="bg-emerald-600 hover:bg-emerald-700 text-white">
              {busy ? t("saving", "Saving...") : t("save", "Save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
