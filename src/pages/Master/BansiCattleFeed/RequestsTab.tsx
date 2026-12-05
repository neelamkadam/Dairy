import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { bansiApi, bansiError, type BansiRequest, type BansiRequestStatus } from "@/services/bansiCattleFeedApi";
import { fmtKg, parseBags } from "./bansiFigures";

interface Props {
  userId: number;
  active: boolean;
  onChanged: () => void;
}

const STATUS_CLASS: Record<BansiRequestStatus, string> = {
  pending: "bg-amber-100 text-amber-800 border-amber-200",
  approved: "bg-emerald-100 text-emerald-800 border-emerald-200",
  rejected: "bg-rose-100 text-rose-800 border-rose-200",
  cancelled: "bg-slate-100 text-slate-600 border-slate-200",
};

const when = (value: string | null) => (value ? new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "");

export const RequestsTab = ({ userId, active, onChanged }: Props) => {
  const { t } = useTranslation();
  const [status, setStatus] = useState<BansiRequestStatus | "all">("pending");
  const [rows, setRows] = useState<BansiRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [approving, setApproving] = useState<BansiRequest | null>(null);
  const [rejecting, setRejecting] = useState<BansiRequest | null>(null);
  const [bags, setBags] = useState("");
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      setRows(await bansiApi.requests(userId, status));
    } catch (error) {
      toast.error(bansiError(error, t("bansi_load_failed", "Could not load Bansi Cattle Feed")));
    } finally {
      setLoading(false);
    }
  }, [userId, status, t]);

  useEffect(() => {
    if (active) load();
  }, [active, load]);

  const openApprove = (r: BansiRequest) => {
    setApproving(r);
    setBags(String(r.bags_requested));
    setNote("");
  };
  const openReject = (r: BansiRequest) => {
    setRejecting(r);
    setNote("");
  };

  const submit = async (action: () => Promise<{ data?: { message?: string } }>, fallback: string) => {
    setBusy(true);
    try {
      const res = await action();
      toast.success(res?.data?.message || t("saved", "Saved"));
      setApproving(null);
      setRejecting(null);
      await load();
      onChanged();
    } catch (error) {
      toast.error(bansiError(error, fallback));
    } finally {
      setBusy(false);
    }
  };

  const approve = () => {
    const n = parseBags(bags);
    if (!approving || !n) {
      toast.error(t("bansi_enter_bags", "Enter whole bags"));
      return;
    }
    submit(() => bansiApi.approveRequest(userId, approving.id, n, note), t("bansi_approve_failed", "Could not approve"));
  };

  const reject = () => {
    if (!rejecting) return;
    submit(() => bansiApi.rejectRequest(userId, rejecting.id, note), t("bansi_reject_failed", "Could not reject"));
  };

  const statusLabel = (s: BansiRequestStatus) =>
    ({
      pending: t("bansi_req_pending", "Pending"),
      approved: t("bansi_req_approved", "Approved"),
      rejected: t("bansi_req_rejected", "Rejected"),
      cancelled: t("bansi_req_cancelled", "Cancelled"),
    })[s];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {(["pending", "approved", "rejected", "cancelled", "all"] as const).map((s) => (
          <Button
            key={s}
            size="sm"
            variant={status === s ? "default" : "outline"}
            onClick={() => setStatus(s)}
            className={status === s ? "bg-slate-900 text-white" : "bg-white"}
          >
            {s === "all" ? t("all", "All") : statusLabel(s)}
          </Button>
        ))}
      </div>

      <div className="border border-slate-100 rounded-2xl overflow-x-auto bg-white">
        <Table>
          <TableHeader className="bg-slate-50">
            <TableRow>
              <TableHead className="font-bold text-slate-600 uppercase text-xs">{t("bansi_requested", "Requested")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs">{t("vlc", "VLC")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs">{t("product", "Product")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs text-right">{t("bags", "Bags")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs">{t("note", "Note")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs">{t("status", "Status")}</TableHead>
              <TableHead className="font-bold text-slate-600 uppercase text-xs text-right">{t("action", "Action")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="text-sm whitespace-nowrap">{when(r.requested_at)}</TableCell>
                <TableCell>
                  <div className="font-semibold text-slate-800">{r.dairy_name ?? r.dairy_id}</div>
                  <div className="text-xs text-slate-500">#{r.dairy_id}{r.branchname ? ` · ${r.branchname}` : ""}</div>
                </TableCell>
                <TableCell className="text-sm">{r.product_name} <span className="text-slate-500">({r.bag_weight_kg} kg)</span></TableCell>
                <TableCell className="text-right text-sm whitespace-nowrap">
                  <div className="font-semibold">{r.bags_requested}</div>
                  {r.status === "approved" && r.bags_approved !== r.bags_requested && (
                    <div className="text-xs text-emerald-700">{t("bansi_gave", "gave")} {r.bags_approved}</div>
                  )}
                  <div className="text-xs text-slate-500">{fmtKg(r.bags_requested * r.bag_weight_kg)}</div>
                </TableCell>
                <TableCell className="text-sm text-slate-600 max-w-[220px]">
                  {r.note || "—"}
                  {r.admin_note && <div className="text-xs text-slate-500">{t("bansi_reply", "Reply")}: {r.admin_note}</div>}
                </TableCell>
                <TableCell>
                  <span className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-semibold ${STATUS_CLASS[r.status]}`}>{statusLabel(r.status)}</span>
                  {r.decided_at && <div className="text-[11px] text-slate-500 mt-0.5">{when(r.decided_at)}</div>}
                  {r.blocked && <div className="text-[11px] text-amber-700 mt-1 max-w-[220px]">{r.blocked.message}</div>}
                </TableCell>
                <TableCell className="text-right">
                  {r.status === "pending" && (
                    <div className="flex justify-end gap-1.5">
                      <Button
                        size="sm"
                        onClick={() => openApprove(r)}
                        disabled={Boolean(r.blocked)}
                        title={r.blocked?.message}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white"
                      >
                        <Check className="w-4 h-4 mr-1" />
                        {t("approve", "Approve")}
                      </Button>
                      <Button size="sm" variant="outline" className="text-rose-600 border-rose-200" onClick={() => openReject(r)}>
                        <X className="w-4 h-4 mr-1" />
                        {t("reject", "Reject")}
                      </Button>
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {!rows.length && (
              <TableRow>
                <TableCell colSpan={7} className="py-12 text-center text-slate-500">
                  {loading ? t("loading", "Loading...") : t("bansi_no_requests", "No requests")}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={Boolean(approving)} onOpenChange={(open) => !open && setApproving(null)}>
        <DialogContent className="bg-white max-w-md">
          <DialogHeader>
            <DialogTitle>{t("bansi_approve_request", "Approve request")}</DialogTitle>
            <DialogDescription>
              {approving && t("bansi_approve_hint", {
                vlc: approving.dairy_name ?? approving.dairy_id,
                bags: approving.bags_requested,
                product: approving.product_name,
                defaultValue: "{{vlc}} asked for {{bags}} bag(s) of {{product}}. You can give fewer or more; they are allotted from central stock now.",
              })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>{t("bansi_bags_to_give", "Bags to give")}</Label>
              <Input type="number" min={1} step={1} value={bags} onChange={(e) => setBags(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>{t("bansi_reply_to_vlc", "Reply to VLC")}</Label>
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={255} rows={2} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setApproving(null)}>{t("cancel", "Cancel")}</Button>
            <Button onClick={approve} disabled={busy} className="bg-emerald-600 hover:bg-emerald-700 text-white">
              {busy ? t("saving", "Saving...") : t("bansi_approve_allot", "Approve & allot")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(rejecting)} onOpenChange={(open) => !open && setRejecting(null)}>
        <DialogContent className="bg-white max-w-md">
          <DialogHeader>
            <DialogTitle>{t("bansi_reject_request", "Reject request")}</DialogTitle>
            <DialogDescription>
              {rejecting && `${rejecting.dairy_name ?? rejecting.dairy_id} · ${rejecting.bags_requested} × ${rejecting.product_name}`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>{t("bansi_reason_for_vlc", "Reason (shown to the VLC)")}</Label>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={255} rows={2} />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRejecting(null)}>{t("cancel", "Cancel")}</Button>
            <Button onClick={reject} disabled={busy} variant="destructive">{t("reject", "Reject")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
