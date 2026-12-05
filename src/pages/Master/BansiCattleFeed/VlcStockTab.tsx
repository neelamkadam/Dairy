import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { Lock, LockOpen, PackagePlus, Search, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { bansiApi, bansiError, type BansiOverview, type BansiVlc } from "@/services/bansiCattleFeedApi";
import { bagsText, canAllot, ddmmyyyy, fmtKg, money, parseBags, vlcTone } from "./bansiFigures";

interface Props {
  userId: number;
  overview: BansiOverview | null;
  loading: boolean;
  onChanged: () => void;
}

const TONE_CLASS = {
  frozen: "bg-sky-100 text-sky-800 border-sky-200",
  carry: "bg-amber-100 text-amber-800 border-amber-200",
  stock: "bg-emerald-100 text-emerald-800 border-emerald-200",
  empty: "bg-slate-100 text-slate-600 border-slate-200",
} as const;

const dayBefore = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
};

const vlcLabel = (v: BansiVlc) => `${v.dairy_id} · ${v.name}${v.branchname ? ` (${v.branchname})` : ""}`;

export const VlcStockTab = ({ userId, overview, loading, onChanged }: Props) => {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);

  // dialogs
  const [allotFor, setAllotFor] = useState<BansiVlc | null>(null);
  const [allotProduct, setAllotProduct] = useState("");
  const [allotBags, setAllotBags] = useState("");
  const [allotNote, setAllotNote] = useState("");

  const [clearFor, setClearFor] = useState<BansiVlc | null>(null);
  const [clearProduct, setClearProduct] = useState("all");
  const [clearQty, setClearQty] = useState("");
  const [clearType, setClearType] = useState<"return" | "writeoff">("return");
  const [clearNote, setClearNote] = useState("");

  const [freezeList, setFreezeList] = useState<BansiVlc[] | null>(null);
  const [freezeWhich, setFreezeWhich] = useState<"current" | "previous">("current");
  const [freezeNote, setFreezeNote] = useState("");

  const [unfreezeFor, setUnfreezeFor] = useState<BansiVlc | null>(null);

  const products = overview?.products ?? [];
  const activeProducts = products.filter((p) => p.is_active);
  const vlcs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const all = overview?.vlcs ?? [];
    return q ? all.filter((v) => vlcLabel(v).toLowerCase().includes(q)) : all;
  }, [overview, search]);

  const toggle = (id: number) => setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const allShownSelected = vlcs.length > 0 && vlcs.every((v) => selected.includes(v.dairy_id));
  const toggleAll = () => setSelected(allShownSelected ? [] : vlcs.map((v) => v.dairy_id));

  const run = async (action: () => Promise<{ data?: { message?: string } }>, fallback: string) => {
    setBusy(true);
    try {
      const res = await action();
      toast.success(res?.data?.message || t("saved", "Saved"));
      onChanged();
      return true;
    } catch (error) {
      toast.error(bansiError(error, fallback));
      return false;
    } finally {
      setBusy(false);
    }
  };

  // ------------------------------------------------------------ allot
  const openAllot = (v: BansiVlc) => {
    setAllotFor(v);
    setAllotProduct(activeProducts[0] ? String(activeProducts[0].id) : "");
    setAllotBags("");
    setAllotNote("");
  };
  const allotProductRow = products.find((p) => String(p.id) === allotProduct);
  const submitAllot = async () => {
    if (!allotFor) return;
    const bags = parseBags(allotBags);
    if (!allotProductRow || !bags) {
      toast.error(t("bansi_pick_product_bags", "Pick a product and enter whole bags"));
      return;
    }
    if (await run(() => bansiApi.allot(userId, allotFor.dairy_id, allotProductRow.id, bags, allotNote), t("bansi_allot_failed", "Could not allot"))) {
      setAllotFor(null);
    }
  };

  // ------------------------------------------------------------ clear
  const openClear = (v: BansiVlc) => {
    setClearFor(v);
    setClearProduct("all");
    setClearQty("");
    setClearType("return");
    setClearNote("");
  };
  const clearItem = clearFor?.stock.find((s) => String(s.product_id) === clearProduct);
  const submitClear = async () => {
    if (!clearFor) return;
    const qty = clearQty.trim() === "" ? undefined : Number(clearQty);
    if (qty !== undefined && !(qty > 0)) {
      toast.error(t("bansi_bad_qty", "Enter kg above 0, or leave it blank for all"));
      return;
    }
    const ok = await run(
      () => bansiApi.clear(userId, {
        dairy_id: clearFor.dairy_id,
        product_id: clearProduct === "all" ? undefined : Number(clearProduct),
        qty_kg: clearProduct === "all" ? undefined : qty,
        clear_type: clearType,
        note: clearNote || undefined,
      }),
      t("bansi_clear_failed", "Could not clear the stock"),
    );
    if (ok) setClearFor(null);
  };

  // ------------------------------------------------------------ freeze
  const openFreeze = (list: BansiVlc[]) => {
    if (!list.length) return;
    setFreezeList(list);
    setFreezeWhich("current");
    setFreezeNote("");
  };
  const submitFreeze = async () => {
    if (!freezeList) return;
    // VLCs with different cycle lengths have different "previous" cycles, so each
    // group is frozen by a day inside its own cycle.
    const groups = new Map<string, number[]>();
    freezeList.forEach((v) => {
      if (freezeWhich === "current" && v.frozen) return;
      const date = freezeWhich === "current" ? overview?.today ?? "" : dayBefore(v.cycle.start);
      groups.set(date, [...(groups.get(date) ?? []), v.dairy_id]);
    });
    const count = [...groups.values()].reduce((a, ids) => a + ids.length, 0);
    if (!count) {
      toast.info(t("bansi_already_frozen", "Those VLCs are already frozen for this cycle"));
      setFreezeList(null);
      return;
    }
    setBusy(true);
    try {
      for (const [date, ids] of groups) {
        await bansiApi.freeze(userId, ids, date || undefined, freezeNote);
      }
      toast.success(t("bansi_frozen_n", { count, defaultValue: "Frozen {{count}} VLC(s)" }));
      setFreezeList(null);
      setSelected([]);
      onChanged();
    } catch (error) {
      toast.error(bansiError(error, t("bansi_freeze_failed", "Could not freeze")));
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  const submitUnfreeze = async () => {
    if (!unfreezeFor) return;
    const ok = await run(
      () => bansiApi.unfreeze(userId, unfreezeFor.dairy_id, unfreezeFor.cycle.start),
      t("bansi_unfreeze_failed", "Could not unfreeze"),
    );
    if (ok) setUnfreezeFor(null);
  };

  const statusText = (v: BansiVlc) => {
    const tone = vlcTone(v);
    if (tone === "frozen") return t("bansi_status_frozen", "Frozen");
    if (tone === "carry") {
      return t("bansi_status_carry", {
        kg: fmtKg(v.carry_over!.outstanding_kg),
        defaultValue: "Carry-over {{kg}}",
      });
    }
    return tone === "stock" ? t("bansi_status_stock", "Has stock") : t("bansi_status_empty", "No stock");
  };

  const allotBlockedReason = (v: BansiVlc) => {
    if (v.frozen) return t("bansi_block_frozen", "Frozen for this bill cycle");
    if (v.carry_over) {
      return t("bansi_block_carry", {
        kg: fmtKg(v.carry_over.outstanding_kg),
        from: ddmmyyyy(v.carry_over.cycle_start),
        to: ddmmyyyy(v.carry_over.cycle_end),
        defaultValue: "{{kg}} left from the frozen cycle {{from}} to {{to}} must be sold or taken back first",
      });
    }
    return "";
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-center gap-3 justify-between">
        <div className="relative w-full md:max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("search_vlc", "Search VLC")} className="pl-9 h-10 bg-white" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={!selected.length || busy}
            onClick={() => openFreeze((overview?.vlcs ?? []).filter((v) => selected.includes(v.dairy_id)))}
            className="border-sky-300 text-sky-800"
          >
            <Lock className="w-4 h-4 mr-2" />
            {t("bansi_freeze_selected", { count: selected.length, defaultValue: "Freeze selected ({{count}})" })}
          </Button>
        </div>
      </div>

      {!products.length && !loading && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {t("bansi_no_products_hint", "Add a product with its bag weight and selling rate in Products & Rates, then record a purchase, before allotting bags.")}
        </div>
      )}

      <div className="border border-slate-100 rounded-2xl overflow-x-auto bg-white">
        <Table>
          <TableHeader className="bg-slate-50">
            <TableRow>
              <TableHead className="w-10">
                <Checkbox checked={allShownSelected} onCheckedChange={toggleAll} aria-label={t("select_all", "Select all")} />
              </TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs">{t("vlc", "VLC")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs">{t("bansi_bill_cycle", "Bill cycle")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs">{t("status", "Status")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs">{t("bansi_stock_with_vlc", "Stock with VLC")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs text-right">{t("bansi_this_cycle", "This cycle")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs text-right">{t("action", "Action")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {vlcs.map((v) => {
              const tone = vlcTone(v);
              const blocked = !canAllot(v);
              return (
                <TableRow key={v.dairy_id} className={selected.includes(v.dairy_id) ? "bg-sky-50/50" : ""}>
                  <TableCell>
                    <Checkbox checked={selected.includes(v.dairy_id)} onCheckedChange={() => toggle(v.dairy_id)} aria-label={vlcLabel(v)} />
                  </TableCell>
                  <TableCell>
                    <div className="font-bold text-slate-800">{v.name}</div>
                    <div className="text-xs text-slate-500">
                      #{v.dairy_id}{v.branchname ? ` · ${v.branchname}` : ""}
                      {v.pending_requests > 0 && (
                        <span className="ml-2 rounded-full bg-amber-500 px-2 text-[11px] font-semibold text-white">
                          {t("bansi_n_requests", { count: v.pending_requests, defaultValue: "{{count}} request(s)" })}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-sm text-slate-600 whitespace-nowrap">
                    {ddmmyyyy(v.cycle.start)} – {ddmmyyyy(v.cycle.end)}
                  </TableCell>
                  <TableCell>
                    <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold ${TONE_CLASS[tone]}`}>
                      {tone === "frozen" && <Lock className="w-3 h-3" />}
                      {statusText(v)}
                    </span>
                    {tone === "carry" && (
                      <div className="mt-1 text-[11px] text-amber-700">
                        {t("bansi_from_cycle", "from")} {ddmmyyyy(v.carry_over!.cycle_start)} – {ddmmyyyy(v.carry_over!.cycle_end)}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">
                    {v.stock.length ? (
                      <div className="space-y-0.5">
                        {v.stock.map((s) => (
                          <div key={s.product_id}>
                            <span className="font-semibold text-slate-800">{s.name}</span>{" "}
                            <span className="text-slate-600">{bagsText(s.balance_kg, s.bag_weight_kg)}</span>
                          </div>
                        ))}
                        <div className="text-xs text-slate-500">{t("bansi_value", "Value")}: {money(v.stock_value)}</div>
                      </div>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right text-sm whitespace-nowrap">
                    <div>
                      <span className="text-slate-500">{t("bansi_got", "Got")}</span>{" "}
                      <span className="font-semibold">{v.cycle_allotted_bags} {t("bags", "bags")}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">{t("bansi_sold", "Sold")}</span>{" "}
                      <span className="font-semibold">{fmtKg(v.cycle_sold_kg)}</span>
                    </div>
                    <div className="text-xs text-slate-500">{money(v.cycle_sold_amount)} · {v.cycle_sales} {t("bansi_sales", "sales")}</div>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <Button
                        size="sm"
                        onClick={() => openAllot(v)}
                        disabled={blocked || !activeProducts.length}
                        title={blocked ? allotBlockedReason(v) : t("bansi_allot_bags", "Allot bags")}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white"
                      >
                        <PackagePlus className="w-4 h-4 mr-1" />
                        {t("bansi_allot", "Allot")}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => openClear(v)} disabled={v.balance_kg <= 0}>
                        <Undo2 className="w-4 h-4 mr-1" />
                        {t("bansi_take_back", "Clear")}
                      </Button>
                      {v.frozen ? (
                        <Button size="sm" variant="outline" className="border-sky-300 text-sky-800" onClick={() => setUnfreezeFor(v)}>
                          <LockOpen className="w-4 h-4 mr-1" />
                          {t("bansi_unfreeze", "Unfreeze")}
                        </Button>
                      ) : (
                        <Button size="sm" variant="outline" className="border-sky-300 text-sky-800" onClick={() => openFreeze([v])}>
                          <Lock className="w-4 h-4 mr-1" />
                          {t("bansi_freeze", "Freeze")}
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
            {!vlcs.length && (
              <TableRow>
                <TableCell colSpan={7} className="py-12 text-center text-slate-500">
                  {loading ? t("loading", "Loading...") : t("bansi_no_vlcs", "No VLCs are assigned to your account.")}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {/* Allot */}
      <Dialog open={Boolean(allotFor)} onOpenChange={(open) => !open && setAllotFor(null)}>
        <DialogContent className="bg-white max-w-md">
          <DialogHeader>
            <DialogTitle>{t("bansi_allot_bags_to", { vlc: allotFor?.name ?? "", defaultValue: "Allot bags to {{vlc}}" })}</DialogTitle>
            <DialogDescription>
              {t("bansi_allot_hint", "Whole bags move from central stock to the VLC today. The VLC sells them by the kg at the product's rate.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>{t("product", "Product")}</Label>
              <Select value={allotProduct} onValueChange={setAllotProduct}>
                <SelectTrigger className="w-full"><SelectValue placeholder={t("select_product", "Select product")} /></SelectTrigger>
                <SelectContent className="bg-white">
                  {activeProducts.map((p) => (
                    <SelectItem key={p.id} value={String(p.id)}>
                      {p.name} · {p.bag_weight_kg} kg · {money(p.selling_rate_per_kg)}/kg
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {allotProductRow && (
                <p className="text-xs text-slate-500">
                  {t("bansi_central_available", "In central stock")}: <b>{bagsText(allotProductRow.central_stock_kg, allotProductRow.bag_weight_kg)}</b>
                  {" · "}{t("bansi_with_vlc", "With VLC")}:{" "}
                  <b>{bagsText(allotFor?.stock.find((s) => s.product_id === allotProductRow.id)?.balance_kg ?? 0, allotProductRow.bag_weight_kg)}</b>
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label>{t("bags", "Bags")}</Label>
              <Input type="number" min={1} step={1} value={allotBags} onChange={(e) => setAllotBags(e.target.value)} placeholder="0" />
              {allotProductRow && parseBags(allotBags) && (
                <p className="text-xs text-slate-500">
                  = {fmtKg(parseBags(allotBags)! * allotProductRow.bag_weight_kg)} · {money(parseBags(allotBags)! * allotProductRow.bag_weight_kg * allotProductRow.selling_rate_per_kg)} {t("bansi_at_selling_rate", "at selling rate")}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label>{t("note", "Note")}</Label>
              <Textarea value={allotNote} onChange={(e) => setAllotNote(e.target.value)} maxLength={255} rows={2} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAllotFor(null)}>{t("cancel", "Cancel")}</Button>
            <Button onClick={submitAllot} disabled={busy} className="bg-emerald-600 hover:bg-emerald-700 text-white">
              {busy ? t("saving", "Saving...") : t("bansi_allot", "Allot")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Clear */}
      <Dialog open={Boolean(clearFor)} onOpenChange={(open) => !open && setClearFor(null)}>
        <DialogContent className="bg-white max-w-md">
          <DialogHeader>
            <DialogTitle>{t("bansi_clear_stock_of", { vlc: clearFor?.name ?? "", defaultValue: "Clear stock of {{vlc}}" })}</DialogTitle>
            <DialogDescription>
              {t("bansi_clear_hint", "Take stock off the VLC: back to central stock, or written off as damaged/lost. Clearing carry-over lets new bags be allotted.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>{t("product", "Product")}</Label>
              <Select value={clearProduct} onValueChange={(v) => { setClearProduct(v); setClearQty(""); }}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent className="bg-white">
                  <SelectItem value="all">{t("bansi_all_products_full", "All products (everything the VLC holds)")}</SelectItem>
                  {clearFor?.stock.map((s) => (
                    <SelectItem key={s.product_id} value={String(s.product_id)}>
                      {s.name} · {fmtKg(s.balance_kg)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {clearItem && (
              <div className="space-y-1.5">
                <Label>{t("bansi_qty_kg", "Quantity (kg)")}</Label>
                <Input type="number" min={0} step="0.001" value={clearQty} onChange={(e) => setClearQty(e.target.value)} placeholder={String(clearItem.balance_kg)} />
                <p className="text-xs text-slate-500">{t("bansi_blank_all", "Leave blank to clear all of it")} ({fmtKg(clearItem.balance_kg)})</p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              {(["return", "writeoff"] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setClearType(type)}
                  className={`rounded-xl border px-3 py-2 text-left text-sm ${clearType === type ? "border-emerald-500 bg-emerald-50 font-semibold" : "border-slate-200"}`}
                >
                  {type === "return" ? t("bansi_take_back_central", "Take back to central stock") : t("bansi_write_off", "Write off (damaged / lost)")}
                </button>
              ))}
            </div>
            <div className="space-y-1.5">
              <Label>{t("note", "Note")}</Label>
              <Textarea value={clearNote} onChange={(e) => setClearNote(e.target.value)} maxLength={255} rows={2} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setClearFor(null)}>{t("cancel", "Cancel")}</Button>
            <Button onClick={submitClear} disabled={busy} variant="destructive">
              {busy ? t("saving", "Saving...") : t("bansi_clear_stock", "Clear stock")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Freeze */}
      <Dialog open={Boolean(freezeList)} onOpenChange={(open) => !open && setFreezeList(null)}>
        <DialogContent className="bg-white max-w-md">
          <DialogHeader>
            <DialogTitle>
              {freezeList?.length === 1
                ? t("bansi_freeze_vlc", { vlc: freezeList[0].name, defaultValue: "Freeze {{vlc}}" })
                : t("bansi_freeze_n", { count: freezeList?.length ?? 0, defaultValue: "Freeze {{count}} VLCs" })}
            </DialogTitle>
            <DialogDescription>
              {t("bansi_freeze_hint", "In a frozen bill cycle the VLC cannot request bags and you cannot allot any. It can still sell what it has. Stock left when the cycle ends carries over, and no new bags can be issued until it is sold or cleared.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {(["current", "previous"] as const).map((which) => (
              <button
                key={which}
                type="button"
                onClick={() => setFreezeWhich(which)}
                className={`w-full rounded-xl border px-3 py-2 text-left text-sm ${freezeWhich === which ? "border-sky-500 bg-sky-50 font-semibold" : "border-slate-200"}`}
              >
                {which === "current" ? t("bansi_current_cycle", "Current bill cycle") : t("bansi_previous_cycle", "Previous bill cycle (already ended)")}
                {freezeList?.length === 1 && (
                  <span className="block text-xs font-normal text-slate-500">
                    {which === "current"
                      ? `${ddmmyyyy(freezeList[0].cycle.start)} – ${ddmmyyyy(freezeList[0].cycle.end)}`
                      : t("bansi_ending", { date: ddmmyyyy(dayBefore(freezeList[0].cycle.start)), defaultValue: "ending {{date}}" })}
                  </span>
                )}
              </button>
            ))}
            <div className="space-y-1.5">
              <Label>{t("note", "Note")}</Label>
              <Textarea value={freezeNote} onChange={(e) => setFreezeNote(e.target.value)} maxLength={255} rows={2} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setFreezeList(null)}>{t("cancel", "Cancel")}</Button>
            <Button onClick={submitFreeze} disabled={busy} className="bg-sky-700 hover:bg-sky-800 text-white">
              <Lock className="w-4 h-4 mr-2" />
              {busy ? t("saving", "Saving...") : t("bansi_freeze", "Freeze")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Unfreeze */}
      <Dialog open={Boolean(unfreezeFor)} onOpenChange={(open) => !open && setUnfreezeFor(null)}>
        <DialogContent className="bg-white max-w-md">
          <DialogHeader>
            <DialogTitle>{t("bansi_unfreeze_vlc", { vlc: unfreezeFor?.name ?? "", defaultValue: "Unfreeze {{vlc}}?" })}</DialogTitle>
            <DialogDescription>
              {unfreezeFor && t("bansi_unfreeze_hint", {
                from: ddmmyyyy(unfreezeFor.cycle.start),
                to: ddmmyyyy(unfreezeFor.cycle.end),
                defaultValue: "The VLC can request bags again and you can allot bags in {{from}} to {{to}}.",
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setUnfreezeFor(null)}>{t("cancel", "Cancel")}</Button>
            <Button onClick={submitUnfreeze} disabled={busy} className="bg-sky-700 hover:bg-sky-800 text-white">
              <LockOpen className="w-4 h-4 mr-2" />
              {t("bansi_unfreeze", "Unfreeze")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
