import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { format } from "date-fns";
import { LockOpen, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  bansiApi,
  bansiError,
  type BansiAllotment,
  type BansiClear,
  type BansiFreeze,
  type BansiVlc,
} from "@/services/bansiCattleFeedApi";
import { ddmmyyyy, fmtKg, monthStart } from "./bansiFigures";

interface Props {
  userId: number;
  vlcs: BansiVlc[];
  active: boolean;
  onChanged: () => void;
}

const head = "font-bold text-slate-600 uppercase text-xs";

export const AllotmentsTab = ({ userId, vlcs, active, onChanged }: Props) => {
  const { t } = useTranslation();
  const today = format(new Date(), "yyyy-MM-dd");
  const [from, setFrom] = useState(monthStart(today));
  const [to, setTo] = useState(today);
  const [vlc, setVlc] = useState("all");
  const [allotments, setAllotments] = useState<BansiAllotment[]>([]);
  const [clears, setClears] = useState<BansiClear[]>([]);
  const [freezes, setFreezes] = useState<BansiFreeze[]>([]);

  const load = useCallback(async () => {
    if (!userId) return;
    const dairyId = vlc === "all" ? undefined : Number(vlc);
    try {
      const [a, c, f] = await Promise.all([
        bansiApi.allotments(userId, { from, to }, dairyId),
        bansiApi.clears(userId, { from, to }),
        bansiApi.freezes(userId, dairyId),
      ]);
      setAllotments(a);
      setClears(dairyId ? c.filter((row) => row.dairy_id === dairyId) : c);
      setFreezes(f);
    } catch (error) {
      toast.error(bansiError(error, t("bansi_load_failed", "Could not load Bansi Cattle Feed")));
    }
  }, [userId, from, to, vlc, t]);

  useEffect(() => {
    if (active) load();
  }, [active, load]);

  const act = async (confirmText: string, action: () => Promise<{ data?: { message?: string } }>, fallback: string) => {
    if (!window.confirm(confirmText)) return;
    try {
      const res = await action();
      toast.success(res?.data?.message || t("saved", "Saved"));
      await load();
      onChanged();
    } catch (error) {
      toast.error(bansiError(error, fallback));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label>{t("from", "From")}</Label>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="bg-white" />
        </div>
        <div className="space-y-1.5">
          <Label>{t("to", "To")}</Label>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="bg-white" />
        </div>
        <div className="space-y-1.5 min-w-[220px]">
          <Label>{t("vlc", "VLC")}</Label>
          <Select value={vlc} onValueChange={setVlc}>
            <SelectTrigger className="w-full bg-white"><SelectValue /></SelectTrigger>
            <SelectContent className="bg-white">
              <SelectItem value="all">{t("all_vlcs", "All VLCs")}</SelectItem>
              {vlcs.map((v) => (
                <SelectItem key={v.dairy_id} value={String(v.dairy_id)}>{v.dairy_id} · {v.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <section className="space-y-2">
        <h3 className="font-bold text-slate-800">{t("bansi_allotments", "Allotments")}</h3>
        <div className="border border-slate-100 rounded-2xl overflow-x-auto bg-white">
          <Table>
            <TableHeader className="bg-slate-50">
              <TableRow>
                <TableHead className={head}>{t("date", "Date")}</TableHead>
                <TableHead className={head}>{t("vlc", "VLC")}</TableHead>
                <TableHead className={head}>{t("product", "Product")}</TableHead>
                <TableHead className={`${head} text-right`}>{t("bags", "Bags")}</TableHead>
                <TableHead className={`${head} text-right`}>{t("bansi_kg", "Kg")}</TableHead>
                <TableHead className={head}>{t("bansi_source", "Source")}</TableHead>
                <TableHead className={`${head} text-right`}>{t("action", "Action")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {allotments.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="whitespace-nowrap">{ddmmyyyy(a.allot_date)}</TableCell>
                  <TableCell>{a.dairy_name ?? a.dairy_id} <span className="text-xs text-slate-500">#{a.dairy_id}</span></TableCell>
                  <TableCell className="font-semibold">{a.product_name}</TableCell>
                  <TableCell className="text-right">{a.bags}</TableCell>
                  <TableCell className="text-right">{fmtKg(a.qty_kg)}</TableCell>
                  <TableCell className="text-sm text-slate-600">
                    {a.request_id ? t("bansi_from_request", "VLC request") : t("bansi_direct", "Direct")}
                    {a.note && <div className="text-xs text-slate-500">{a.note}</div>}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => act(
                        t("bansi_undo_allot_confirm", "Undo this allotment? The bags go back to central stock (only while the VLC still holds them)."),
                        () => bansiApi.undoAllotment(userId, a.id),
                        t("bansi_undo_failed", "Could not undo"),
                      )}
                    >
                      <Undo2 className="w-4 h-4 mr-1" />
                      {t("undo", "Undo")}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {!allotments.length && (
                <TableRow><TableCell colSpan={7} className="py-8 text-center text-slate-500">{t("bansi_no_allotments", "No allotments in this period")}</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </section>

      <section className="space-y-2">
        <h3 className="font-bold text-slate-800">{t("bansi_take_backs", "Take-backs & write-offs")}</h3>
        <div className="border border-slate-100 rounded-2xl overflow-x-auto bg-white">
          <Table>
            <TableHeader className="bg-slate-50">
              <TableRow>
                <TableHead className={head}>{t("date", "Date")}</TableHead>
                <TableHead className={head}>{t("vlc", "VLC")}</TableHead>
                <TableHead className={head}>{t("product", "Product")}</TableHead>
                <TableHead className={`${head} text-right`}>{t("bansi_kg", "Kg")}</TableHead>
                <TableHead className={head}>{t("type", "Type")}</TableHead>
                <TableHead className={head}>{t("note", "Note")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {clears.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="whitespace-nowrap">{ddmmyyyy(c.clear_date)}</TableCell>
                  <TableCell>{c.dairy_name ?? c.dairy_id}</TableCell>
                  <TableCell className="font-semibold">{c.product_name}</TableCell>
                  <TableCell className="text-right">{fmtKg(c.qty_kg)}</TableCell>
                  <TableCell>{c.clear_type === "return" ? t("bansi_taken_back", "Taken back") : t("bansi_written_off", "Written off")}</TableCell>
                  <TableCell className="text-sm text-slate-600">{c.note || "—"}</TableCell>
                </TableRow>
              ))}
              {!clears.length && (
                <TableRow><TableCell colSpan={6} className="py-8 text-center text-slate-500">{t("bansi_no_clears", "Nothing taken back in this period")}</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </section>

      <section className="space-y-2">
        <h3 className="font-bold text-slate-800">{t("bansi_freeze_history", "Freeze history")}</h3>
        <div className="border border-slate-100 rounded-2xl overflow-x-auto bg-white">
          <Table>
            <TableHeader className="bg-slate-50">
              <TableRow>
                <TableHead className={head}>{t("vlc", "VLC")}</TableHead>
                <TableHead className={head}>{t("bansi_bill_cycle", "Bill cycle")}</TableHead>
                <TableHead className={head}>{t("bansi_frozen_on", "Frozen on")}</TableHead>
                <TableHead className={head}>{t("note", "Note")}</TableHead>
                <TableHead className={`${head} text-right`}>{t("action", "Action")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {freezes.map((f) => (
                <TableRow key={f.id}>
                  <TableCell>{f.dairy_name ?? f.dairy_id} <span className="text-xs text-slate-500">#{f.dairy_id}</span></TableCell>
                  <TableCell className="whitespace-nowrap">{ddmmyyyy(f.cycle_start)} – {ddmmyyyy(f.cycle_end)}</TableCell>
                  <TableCell className="text-sm text-slate-600 whitespace-nowrap">
                    {new Date(f.frozen_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                  </TableCell>
                  <TableCell className="text-sm text-slate-600">{f.note || "—"}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      className="border-sky-300 text-sky-800"
                      onClick={() => act(
                        t("bansi_unfreeze_confirm", "Unfreeze this cycle? Its carry-over rule stops applying."),
                        () => bansiApi.unfreeze(userId, f.dairy_id, f.cycle_start),
                        t("bansi_unfreeze_failed", "Could not unfreeze"),
                      )}
                    >
                      <LockOpen className="w-4 h-4 mr-1" />
                      {t("bansi_unfreeze", "Unfreeze")}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {!freezes.length && (
                <TableRow><TableCell colSpan={5} className="py-8 text-center text-slate-500">{t("bansi_no_freezes", "No frozen cycles")}</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  );
};
