import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { VLCDropdown } from "@/components/ui/vlc-dropdown";
import { useAppSelector } from "@/redux/store";
import { vlcCommissionApi } from "@/services/vlcCommissionApi";
import { userApi } from "@/services/reportsApi";
import { toast } from "react-toastify";
import { format, subDays } from "date-fns";
import { Search, History, ChevronDown, LayoutList, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface CommissionRecord {
  id: number;
  type: string;
  amount: string;
  effective_from: string;
  milk_type?: string;
}

interface FarmerRow {
  username: string;
  fullName: string;
  mobile_number?: string;
  milkType: string;
  // Cow (or primary for single-type) commission
  commissionType: string;
  commissionAmount: string;
  effectiveDate: string;
  // Buffalo commission — only used when milkType === "Both"
  buffaloCommissionType: string;
  buffaloCommissionAmount: string;
  buffaloEffectiveDate: string;
  // UI state
  history: CommissionRecord[];
  historyOpen: boolean;
  historyLoading: boolean;
  saving: boolean;
  hasExisting: boolean;
}

interface SummaryRecord {
  id: number;
  farmer_id: string;
  farmer_name?: string;
  type: string;
  amount: string;
  effective_from: string;
  milk_type?: string;
}

const FarmerCommissionEntry = () => {
  const { t } = useTranslation();
  const { branches } = useAppSelector((state) => state.branch);
  const [selectedVlc, setSelectedVlc] = useState("");
  const [farmers, setFarmers] = useState<FarmerRow[]>([]);
  const [fetchingFarmers, setFetchingFarmers] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");

  // Summary dialog
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryData, setSummaryData] = useState<Record<string, SummaryRecord[]>>({});

  // Quick-apply state
  const [bulkType, setBulkType] = useState("per-liter");
  const [bulkAmount, setBulkAmount] = useState("");
  const [cowAmount, setCowAmount] = useState("");
  const [buffaloAmount, setBuffaloAmount] = useState("");
  const [bulkDate, setBulkDate] = useState(format(new Date(), "yyyy-MM-dd"));

  useEffect(() => {
    if (selectedVlc) {
      fetchFarmers();
    } else {
      setFarmers([]);
    }
  }, [selectedVlc]);

  useEffect(() => {
    if (farmers.length === 0) return;
    setFarmers((prev) =>
      prev.map((f) => ({
        ...f,
        effectiveDate: bulkDate,
        ...(f.milkType === "Both" ? { buffaloEffectiveDate: bulkDate } : {}),
      }))
    );
  }, [bulkDate]);

  const fetchFarmers = async () => {
    setFetchingFarmers(true);
    try {
      const [farmerData, commissionRes] = await Promise.allSettled([
        userApi.getFarmers(selectedVlc),
        vlcCommissionApi.getByVlcc(selectedVlc),
      ]);

      // Build maps: farmer_id → latest record (overall, and per milk type)
      const existingMap: Record<string, SummaryRecord> = {};
      const existingMapCow: Record<string, SummaryRecord> = {};
      const existingMapBuffalo: Record<string, SummaryRecord> = {};
      const existingHistory: Record<string, SummaryRecord[]> = {};

      if (commissionRes.status === "fulfilled") {
        const records: SummaryRecord[] = commissionRes.value.data?.data ?? [];
        records.forEach((r) => {
          const key = r.farmer_id;
          if (!key) return;
          if (!existingHistory[key]) existingHistory[key] = [];
          existingHistory[key].push(r);
          // First occurrence = latest (API returns DESC)
          if (!existingMap[key]) existingMap[key] = r;
          if (r.milk_type === "Cow" && !existingMapCow[key]) existingMapCow[key] = r;
          if (r.milk_type === "Buffalo" && !existingMapBuffalo[key]) existingMapBuffalo[key] = r;
        });
      }

      const today = format(new Date(), "yyyy-MM-dd");

      if (
        farmerData.status === "fulfilled" &&
        farmerData.value.success &&
        Array.isArray(farmerData.value.data)
      ) {
        setFarmers(
          farmerData.value.data.map((f: any) => {
            if (f.milkType === "Both") {
              // For "Both" farmers, look for cow and buffalo records separately
              const cowEx = existingMapCow[f.username] ?? existingMap[f.username];
              const bufEx = existingMapBuffalo[f.username];
              return {
                username: f.username,
                fullName: f.fullName,
                mobile_number: f.mobile_number,
                milkType: f.milkType,
                commissionType: cowEx
                  ? cowEx.type === "Commission" ? "per-liter" : "fixed"
                  : "per-liter",
                commissionAmount: cowEx ? parseFloat(cowEx.amount).toFixed(2) : "",
                effectiveDate: cowEx
                  ? format(new Date(cowEx.effective_from), "yyyy-MM-dd")
                  : today,
                buffaloCommissionType: bufEx
                  ? bufEx.type === "Commission" ? "per-liter" : "fixed"
                  : "per-liter",
                buffaloCommissionAmount: bufEx ? parseFloat(bufEx.amount).toFixed(2) : "",
                buffaloEffectiveDate: bufEx
                  ? format(new Date(bufEx.effective_from), "yyyy-MM-dd")
                  : today,
                history: existingHistory[f.username] ?? [],
                historyOpen: false,
                historyLoading: false,
                saving: false,
                hasExisting: !!(cowEx || bufEx),
              };
            }

            const existing = existingMap[f.username];
            return {
              username: f.username,
              fullName: f.fullName,
              mobile_number: f.mobile_number,
              milkType: f.milkType,
              commissionType: existing
                ? existing.type === "Commission" ? "per-liter" : "fixed"
                : "per-liter",
              commissionAmount: existing ? parseFloat(existing.amount).toFixed(2) : "",
              effectiveDate: existing
                ? format(new Date(existing.effective_from), "yyyy-MM-dd")
                : today,
              buffaloCommissionType: "per-liter",
              buffaloCommissionAmount: "",
              buffaloEffectiveDate: today,
              history: existingHistory[f.username] ?? [],
              historyOpen: false,
              historyLoading: false,
              saving: false,
              hasExisting: !!existing,
            };
          })
        );
      } else {
        setFarmers([]);
      }
    } catch {
      toast.error(t("failed_to_fetch_farmers", "Failed to fetch farmers"));
      setFarmers([]);
    } finally {
      setFetchingFarmers(false);
    }
  };

  // ─── Quick Apply ──────────────────────────────────────────────────────────
  const applyBulk = (milkTypeFilter: "All" | "Cow" | "Buffalo") => {
    setFarmers((prev) =>
      prev.map((f) => {
        if (f.milkType === "Both") {
          const patch: Partial<FarmerRow> = {};
          if (milkTypeFilter === "All" || milkTypeFilter === "Cow") {
            patch.commissionType = bulkType;
            patch.commissionAmount = milkTypeFilter === "All" ? bulkAmount : cowAmount;
            patch.effectiveDate = bulkDate;
          }
          if (milkTypeFilter === "All" || milkTypeFilter === "Buffalo") {
            patch.buffaloCommissionType = bulkType;
            patch.buffaloCommissionAmount = milkTypeFilter === "All" ? bulkAmount : buffaloAmount;
            patch.buffaloEffectiveDate = bulkDate;
          }
          return { ...f, ...patch };
        }

        // Single-type farmers
        if (milkTypeFilter !== "All" && f.milkType !== milkTypeFilter) return f;
        const amount =
          milkTypeFilter === "All"
            ? bulkAmount
            : milkTypeFilter === "Cow"
            ? cowAmount
            : buffaloAmount;
        return { ...f, commissionType: bulkType, commissionAmount: amount, effectiveDate: bulkDate };
      })
    );
  };

  // ─── Per-row updaters ─────────────────────────────────────────────────────
  const updateFarmer = (username: string, patch: Partial<FarmerRow>) => {
    setFarmers((prev) =>
      prev.map((f) => (f.username === username ? { ...f, ...patch } : f))
    );
  };

  // ─── Fetch history for a single farmer ───────────────────────────────────
  const toggleHistory = async (farmer: FarmerRow) => {
    if (farmer.historyOpen) {
      updateFarmer(farmer.username, { historyOpen: false });
      return;
    }
    updateFarmer(farmer.username, { historyOpen: true, historyLoading: true });
    try {
      const res = await vlcCommissionApi.getByFarmer(selectedVlc, farmer.username);
      const records: CommissionRecord[] = res.data?.data ?? [];
      updateFarmer(farmer.username, { history: records, historyLoading: false });
    } catch {
      toast.error(`Failed to load history for ${farmer.username}`);
      updateFarmer(farmer.username, { historyLoading: false });
    }
  };

  // ─── Save single farmer ───────────────────────────────────────────────────
  const saveFarmer = async (farmer: FarmerRow) => {
    updateFarmer(farmer.username, { saving: true });
    try {
      if (farmer.milkType === "Both") {
        const hasCow = farmer.commissionAmount && parseFloat(farmer.commissionAmount) > 0 && farmer.effectiveDate;
        const hasBuffalo = farmer.buffaloCommissionAmount && parseFloat(farmer.buffaloCommissionAmount) > 0 && farmer.buffaloEffectiveDate;

        if (!hasCow && !hasBuffalo) {
          toast.error(t("enter_at_least_one_commission_amount_and_date", "Enter at least one commission amount and effective date"));
          return;
        }

        const saves: Promise<any>[] = [];
        if (hasCow) {
          saves.push(
            vlcCommissionApi.create({
              vlcc: selectedVlc,
              farmer_id: farmer.username,
              type: farmer.commissionType === "per-liter" ? "Commission" : "Fixed",
              amount: parseFloat(farmer.commissionAmount),
              effective_from: farmer.effectiveDate,
              milk_type: "Cow",
            })
          );
        }
        if (hasBuffalo) {
          saves.push(
            vlcCommissionApi.create({
              vlcc: selectedVlc,
              farmer_id: farmer.username,
              type: farmer.buffaloCommissionType === "per-liter" ? "Commission" : "Fixed",
              amount: parseFloat(farmer.buffaloCommissionAmount),
              effective_from: farmer.buffaloEffectiveDate,
              milk_type: "Buffalo",
            })
          );
        }

        await Promise.all(saves);
        toast.success(t("commission_saved_for", "Commission saved for ") + farmer.fullName);
        const histRes = await vlcCommissionApi.getByFarmer(selectedVlc, farmer.username);
        updateFarmer(farmer.username, {
          history: histRes.data?.data ?? [],
          historyOpen: true,
          commissionAmount: "",
          buffaloCommissionAmount: "",
        });
      } else {
        if (!farmer.commissionAmount || !farmer.effectiveDate) {
          toast.error(t("enter_amount_and_effective_date_before_saving", "Enter amount and effective date before saving"));
          return;
        }
        const payload = {
          vlcc: selectedVlc,
          farmer_id: farmer.username,
          type: farmer.commissionType === "per-liter" ? "Commission" : "Fixed",
          amount: parseFloat(farmer.commissionAmount),
          effective_from: farmer.effectiveDate,
        };
        const res = await vlcCommissionApi.create(payload);
        if (res.data.success) {
          toast.success(t("commission_saved_for", "Commission saved for ") + farmer.fullName);
          const histRes = await vlcCommissionApi.getByFarmer(selectedVlc, farmer.username);
          updateFarmer(farmer.username, {
            history: histRes.data?.data ?? [],
            historyOpen: true,
            commissionAmount: "",
          });
        }
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || t("failed_to_save_commission", "Failed to save commission"));
    } finally {
      updateFarmer(farmer.username, { saving: false });
    }
  };

  // ─── Save ALL that have amounts filled ────────────────────────────────────
  const saveAll = async () => {
    const toSave = farmers.filter((f) => {
      if (f.milkType === "Both") {
        return (
          (f.commissionAmount && parseFloat(f.commissionAmount) > 0) ||
          (f.buffaloCommissionAmount && parseFloat(f.buffaloCommissionAmount) > 0)
        );
      }
      return f.commissionAmount && parseFloat(f.commissionAmount) > 0;
    });
    if (toSave.length === 0) {
      toast.error(t("no_commission_amounts_filled_in", "No commission amounts filled in"));
      return;
    }
    for (const f of toSave) {
      await saveFarmer(f);
    }
  };

  // ─── Filtered list ────────────────────────────────────────────────────────
  const filtered = farmers.filter(
    (f) =>
      f.username?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      f.fullName?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const totalEntered = farmers.reduce((s, f) => {
    const cow = parseFloat(f.commissionAmount) || 0;
    const buffalo = f.milkType === "Both" ? parseFloat(f.buffaloCommissionAmount) || 0 : 0;
    return s + cow + buffalo;
  }, 0);

  const fetchSummary = async () => {
    if (!selectedVlc) {
      toast.error(t("please_select_vlc_first_report", "Please select a VLC first"));
      return;
    }
    setSummaryOpen(true);
    setSummaryLoading(true);
    setSummaryData({});
    try {
      const res = await vlcCommissionApi.getByVlcc(selectedVlc);
      const records: SummaryRecord[] = res.data?.data ?? [];
      const grouped: Record<string, SummaryRecord[]> = {};
      records.forEach((r) => {
        // The VLC's own commission is on the VLC Commission Entry screen
        const key = r.farmer_id;
        if (!key) return;
        if (!grouped[key]) grouped[key] = [];
        grouped[key].push(r);
      });
      setSummaryData(grouped);
    } catch {
      toast.error(t("failed_to_load_summary", "Failed to load summary"));
    } finally {
      setSummaryLoading(false);
    }
  };

  // ─── Reusable commission type select ─────────────────────────────────────
  const CommissionTypeSelect = ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (v: string) => void;
  }) => (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-8 border-gray-300 text-xs bg-white w-24 shrink-0">
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="bg-white">
        <SelectItem value="per-liter">{t("per_liter", "Per Liter")}</SelectItem>
        <SelectItem value="fixed">{t("fixed", "Fixed")}</SelectItem>
      </SelectContent>
    </Select>
  );

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-indigo-50 via-slate-50 to-white p-4 md:p-6 lg:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        
        {/* Header Section */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 animate-in fade-in slide-in-from-top-4 duration-700">
          <div className="flex flex-col gap-1.5 text-left">
            <h1 className="text-xl md:text-2xl font-semibold text-slate-800 tracking-tight">
              {t("farmer_commission_entry", "Farmer Commission Entry")}
            </h1>
            <p className="text-sm text-slate-500 max-w-2xl">
              {t("set_per_farmer_commission_amounts", "Set per-farmer commission amounts for a billing period")}
            </p>
          </div>
          <div className="shrink-0 w-full sm:w-auto">
            <Button
              onClick={fetchSummary}
              className="w-full sm:w-auto flex items-center justify-center gap-2 bg-white text-indigo-700 hover:bg-indigo-50 border border-indigo-200 shadow-sm transition-all"
            >
              <LayoutList className="w-4 h-4" />
              {t("summary", "Summary")}
            </Button>
          </div>
        </div>

        <Card className="bg-white/70 backdrop-blur-xl border-white/50 shadow-[0_8px_30px_rgb(0,0,0,0.04)] overflow-visible transition-all hover:shadow-[0_8px_30px_rgb(0,0,0,0.08)] rounded-2xl">
          <CardContent className="p-6 space-y-6 text-left">
          {/* ── VLC selector ─────────────────────────────── */}
          <div className="max-w-sm space-y-2 group">
            <Label className="text-sm font-semibold text-slate-700 group-hover:text-indigo-600 transition-colors">
              {t("select_vlc", "Select VLC")} <span className="text-red-500">*</span>
            </Label>
            <div className="relative">
              <VLCDropdown
                branches={branches}
                value={selectedVlc}
                onChange={(val) => setSelectedVlc(String(val))}
                valueKey="branch_id"
                placeholder={t("choose_vlc_center", "Choose a VLC center...")}
              />
            </div>
          </div>

          {selectedVlc && farmers.length > 0 && (
            <>
              {/* ── Quick Apply ──────────────────────────── */}
              <div className="bg-gradient-to-r from-indigo-50 to-purple-50 p-4 rounded-lg border-2 border-indigo-200 space-y-4">
                <h3 className="text-sm font-semibold text-gray-700">{t("quick_apply_to_all_cow_buffalo", "Quick Apply to All / Cow / Buffalo")}</h3>

                {/* Type + date row */}
                <div className="flex flex-wrap gap-6 items-end">
                  <div>
                    <Label className="text-sm font-medium mb-2 block">{t("commission_type", "Commission Type")}</Label>
                    <RadioGroup
                      value={bulkType}
                      onValueChange={setBulkType}
                      className="flex gap-4"
                    >
                      <Label
                        htmlFor="bulk-per-liter"
                        className={cn(
                          "flex items-center gap-2 px-4 py-2 rounded-lg border-2 cursor-pointer text-sm transition-all",
                          bulkType === "per-liter"
                            ? "border-indigo-500 bg-indigo-50"
                            : "border-gray-200 bg-white hover:border-gray-300"
                        )}
                      >
                        <RadioGroupItem value="per-liter" id="bulk-per-liter" />
                        {t("per_liter", "Per Liter")}
                      </Label>
                      <Label
                        htmlFor="bulk-fixed"
                        className={cn(
                          "flex items-center gap-2 px-4 py-2 rounded-lg border-2 cursor-pointer text-sm transition-all",
                          bulkType === "fixed"
                            ? "border-indigo-500 bg-indigo-50"
                            : "border-gray-200 bg-white hover:border-gray-300"
                        )}
                      >
                        <RadioGroupItem value="fixed" id="bulk-fixed" />
                        {t("fixed", "Fixed")}
                      </Label>
                    </RadioGroup>
                  </div>
                  <div>
                    <Label className="text-sm font-medium mb-2 block">{t("effective_date", "Effective Date")}</Label>
                    <Input
                      type="date"
                      value={bulkDate}
                      onChange={(e) => setBulkDate(e.target.value)}
                      className="border-gray-300 bg-white h-10 w-44"
                    />
                  </div>
                </div>

                {/* Amount row */}
                <div className="flex flex-wrap gap-4">
                  <div className="flex-1 min-w-[160px]">
                    <Label className="text-sm font-medium mb-2 block">{t("all_farmers", "All Farmers")}</Label>
                    <div className="flex gap-2">
                      <Input
                        type="number"
                        step="0.01"
                        placeholder="Amount"
                        value={bulkAmount}
                        onChange={(e) => setBulkAmount(e.target.value)}
                        className="border-gray-300 bg-white h-10"
                      />
                      <Button
                        size="sm"
                        onClick={() => applyBulk("All")}
                        className="bg-indigo-600 hover:bg-indigo-700 text-white whitespace-nowrap"
                      >
                        {t("apply", "Apply")}
                      </Button>
                    </div>
                  </div>
                  <div className="flex-1 min-w-[160px]">
                    <Label className="text-sm font-medium mb-2 block">{t("all_cow", "All Cow")}</Label>
                    <div className="flex gap-2">
                      <Input
                        type="number"
                        step="0.01"
                        placeholder="Amount"
                        value={cowAmount}
                        onChange={(e) => setCowAmount(e.target.value)}
                        className="border-gray-300 bg-white h-10"
                      />
                      <Button
                        size="sm"
                        onClick={() => applyBulk("Cow")}
                        className="bg-amber-500 hover:bg-amber-600 text-white whitespace-nowrap"
                      >
                        {t("apply", "Apply")}
                      </Button>
                    </div>
                  </div>
                  <div className="flex-1 min-w-[160px]">
                    <Label className="text-sm font-medium mb-2 block">{t("all_buffalo", "All Buffalo")}</Label>
                    <div className="flex gap-2">
                      <Input
                        type="number"
                        step="0.01"
                        placeholder="Amount"
                        value={buffaloAmount}
                        onChange={(e) => setBuffaloAmount(e.target.value)}
                        className="border-gray-300 bg-white h-10"
                      />
                      <Button
                        size="sm"
                        onClick={() => applyBulk("Buffalo")}
                        className="bg-blue-500 hover:bg-blue-600 text-white whitespace-nowrap"
                      >
                        {t("apply", "Apply")}
                      </Button>
                    </div>
                  </div>
                </div>
              </div>

              {/* ── Search + summary ─────────────────────── */}
              <div className="flex items-center justify-between gap-4">
                <div className="relative w-64">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 h-4 w-4" />
                  <Input
                    placeholder={t("search_farmers", "Search farmers...")}
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="pl-10 border-gray-300"
                  />
                </div>
                <div className="flex items-center gap-3">
                  {totalEntered > 0 && (
                    <div className="bg-indigo-50 border border-indigo-200 text-indigo-700 text-sm font-semibold px-4 py-2 rounded-lg">
                      {t("total", "Total")}: ₹{totalEntered.toFixed(2)}
                    </div>
                  )}
                  <Button
                    onClick={saveAll}
                    className="bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white font-semibold px-6"
                  >
                    {t("save_all", "Save All")}
                  </Button>
                </div>
              </div>

              {/* ── Per-farmer table ─────────────────────── */}
              <div className="border border-gray-200 rounded-lg overflow-hidden shadow-sm">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-gradient-to-r from-gray-50 to-gray-100">
                      <TableHead className="font-semibold text-gray-700">{t("farmer", "Farmer")}</TableHead>
                      <TableHead className="font-semibold text-gray-700">{t("milk", "Milk")}</TableHead>
                      <TableHead className="font-semibold text-gray-700 w-36">{t("type", "Type")}</TableHead>
                      <TableHead className="font-semibold text-gray-700 w-36">{t("amount_rs", "Amount (₹)")}</TableHead>
                      <TableHead className="font-semibold text-gray-700 w-44">{t("effective_date", "Effective Date")}</TableHead>
                      <TableHead className="font-semibold text-gray-700 text-center w-32">{t("actions", "Actions")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center text-gray-500 py-8">
                          {t("no_farmers_found", "No farmers found")}
                        </TableCell>
                      </TableRow>
                    ) : (
                      filtered.map((farmer) => (
                        <>
                          {farmer.milkType === "Both" ? (
                            /* ── Both-type: side-by-side Cow + Buffalo ── */
                            <TableRow
                              key={farmer.username}
                              className="hover:bg-gray-50 align-middle"
                            >
                              {/* Farmer name */}
                              <TableCell>
                                <div className="flex items-center gap-2">
                                  <div>
                                    <p className="font-medium text-gray-800 text-sm">{farmer.fullName}</p>
                                    <p className="text-xs text-gray-400">{farmer.username}</p>
                                  </div>
                                  {farmer.hasExisting && (
                                    <span className="text-[10px] font-bold bg-green-100 text-green-700 border border-green-200 px-1.5 py-0.5 rounded-full whitespace-nowrap">
                                      ✓ {t("existing", "Existing")}
                                    </span>
                                  )}
                                </div>
                              </TableCell>

                              {/* Milk badge */}
                              <TableCell>
                                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700">
                                  {t("both", "Both")}
                                </span>
                              </TableCell>

                              {/* Cow + Buffalo side-by-side spanning Type / Amount / Date columns */}
                              <TableCell colSpan={3} className="py-2">
                                <div className="flex gap-3 items-start">
                                  {/* Cow fields */}
                                  <div className="flex-1 space-y-1 min-w-0">
                                    <p className="text-[10px] font-bold text-amber-600 uppercase tracking-wide">
                                      🐄 {t("cow", "Cow")}
                                    </p>
                                    <div className="flex gap-1 flex-wrap">
                                      <CommissionTypeSelect
                                        value={farmer.commissionType}
                                        onChange={(v) => updateFarmer(farmer.username, { commissionType: v })}
                                      />
                                      <Input
                                        type="number"
                                        step="0.01"
                                        placeholder="0.00"
                                        value={farmer.commissionAmount}
                                        onChange={(e) =>
                                          updateFarmer(farmer.username, { commissionAmount: e.target.value })
                                        }
                                        className="h-8 border-gray-300 text-xs text-right w-20 shrink-0"
                                      />
                                      <Input
                                        type="date"
                                        value={farmer.effectiveDate}
                                        onChange={(e) =>
                                          updateFarmer(farmer.username, { effectiveDate: e.target.value })
                                        }
                                        className="h-8 border-gray-300 text-xs w-36 shrink-0"
                                      />
                                    </div>
                                  </div>

                                  {/* Divider */}
                                  <div className="w-px bg-gray-200 self-stretch mt-5" />

                                  {/* Buffalo fields */}
                                  <div className="flex-1 space-y-1 min-w-0">
                                    <p className="text-[10px] font-bold text-blue-600 uppercase tracking-wide">
                                      🐃 {t("buffalo", "Buffalo")}
                                    </p>
                                    <div className="flex gap-1 flex-wrap">
                                      <CommissionTypeSelect
                                        value={farmer.buffaloCommissionType}
                                        onChange={(v) => updateFarmer(farmer.username, { buffaloCommissionType: v })}
                                      />
                                      <Input
                                        type="number"
                                        step="0.01"
                                        placeholder="0.00"
                                        value={farmer.buffaloCommissionAmount}
                                        onChange={(e) =>
                                          updateFarmer(farmer.username, { buffaloCommissionAmount: e.target.value })
                                        }
                                        className="h-8 border-gray-300 text-xs text-right w-20 shrink-0"
                                      />
                                      <Input
                                        type="date"
                                        value={farmer.buffaloEffectiveDate}
                                        onChange={(e) =>
                                          updateFarmer(farmer.username, { buffaloEffectiveDate: e.target.value })
                                        }
                                        className="h-8 border-gray-300 text-xs w-36 shrink-0"
                                      />
                                    </div>
                                  </div>
                                </div>
                              </TableCell>

                              {/* Actions */}
                              <TableCell className="text-center">
                                <div className="flex items-center justify-center gap-1">
                                  <Button
                                    size="sm"
                                    onClick={() => saveFarmer(farmer)}
                                    disabled={farmer.saving}
                                    className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs px-3 h-8"
                                  >
                                    {farmer.saving ? "..." : t("save", "Save")}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => toggleHistory(farmer)}
                                    className="text-xs px-2 h-8 border-gray-300"
                                    title={t("view_history", "View history")}
                                  >
                                    {farmer.historyOpen ? (
                                      <ChevronDown className="w-3.5 h-3.5" />
                                    ) : (
                                      <History className="w-3.5 h-3.5" />
                                    )}
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          ) : (
                            /* ── Single-type (Cow or Buffalo) row ── */
                            <TableRow
                              key={farmer.username}
                              className="hover:bg-gray-50 align-middle"
                            >
                              {/* Farmer name */}
                              <TableCell>
                                <div className="flex items-center gap-2">
                                  <div>
                                    <p className="font-medium text-gray-800 text-sm">{farmer.fullName}</p>
                                    <p className="text-xs text-gray-400">{farmer.username}</p>
                                  </div>
                                  {farmer.hasExisting && (
                                    <span className="text-[10px] font-bold bg-green-100 text-green-700 border border-green-200 px-1.5 py-0.5 rounded-full whitespace-nowrap">
                                      ✓ Existing
                                    </span>
                                  )}
                                </div>
                              </TableCell>

                              {/* Milk type badge */}
                              <TableCell>
                                <span
                                  className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                                    farmer.milkType === "Cow"
                                      ? "bg-amber-100 text-amber-700"
                                      : farmer.milkType === "Buffalo"
                                      ? "bg-blue-100 text-blue-700"
                                      : "bg-gray-100 text-gray-600"
                                  }`}
                                >
                                  {farmer.milkType}
                                </span>
                              </TableCell>

                              {/* Commission type */}
                              <TableCell>
                                <Select
                                  value={farmer.commissionType}
                                  onValueChange={(v) =>
                                    updateFarmer(farmer.username, { commissionType: v })
                                  }
                                >
                                  <SelectTrigger className="h-9 border-gray-300 text-xs bg-white">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent className="bg-white">
                                    <SelectItem value="per-liter">Per Liter</SelectItem>
                                    <SelectItem value="fixed">Fixed</SelectItem>
                                  </SelectContent>
                                </Select>
                              </TableCell>

                              {/* Amount */}
                              <TableCell>
                                <Input
                                  type="number"
                                  step="0.01"
                                  placeholder="0.00"
                                  value={farmer.commissionAmount}
                                  onChange={(e) =>
                                    updateFarmer(farmer.username, {
                                      commissionAmount: e.target.value,
                                    })
                                  }
                                  className="h-9 border-gray-300 text-sm text-right w-full"
                                />
                              </TableCell>

                              {/* Effective date */}
                              <TableCell>
                                <Input
                                  type="date"
                                  value={farmer.effectiveDate}
                                  onChange={(e) =>
                                    updateFarmer(farmer.username, {
                                      effectiveDate: e.target.value,
                                    })
                                  }
                                  className="h-9 border-gray-300 text-sm w-full"
                                />
                              </TableCell>

                              {/* Actions */}
                              <TableCell className="text-center">
                                <div className="flex items-center justify-center gap-1">
                                  <Button
                                    size="sm"
                                    onClick={() => saveFarmer(farmer)}
                                    disabled={farmer.saving}
                                    className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs px-3 h-8"
                                  >
                                    {farmer.saving ? "..." : t("save", "Save")}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => toggleHistory(farmer)}
                                    className="text-xs px-2 h-8 border-gray-300"
                                    title={t("view_history", "View history")}
                                  >
                                    {farmer.historyOpen ? (
                                      <ChevronDown className="w-3.5 h-3.5" />
                                    ) : (
                                      <History className="w-3.5 h-3.5" />
                                    )}
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          )}

                          {/* History sub-row */}
                          {farmer.historyOpen && (
                            <TableRow key={`${farmer.username}-history`} className="bg-indigo-50/50">
                              <TableCell colSpan={6} className="py-3 px-6">
                                {farmer.historyLoading ? (
                                  <p className="text-sm text-gray-500">{t("loading_history", "Loading history…")}</p>
                                ) : farmer.history.length === 0 ? (
                                  <p className="text-sm text-gray-400">{t("no_commission_history_found", "No commission history found.")}</p>
                                ) : (
                                  <div className="flex flex-wrap gap-2">
                                    {farmer.history.map((h, idx) => {
                                      const isActive = idx === 0;
                                      const effectiveFrom = new Date(h.effective_from);
                                      const endDate =
                                        !isActive && farmer.history[idx - 1]
                                          ? subDays(
                                              new Date(farmer.history[idx - 1].effective_from),
                                              1
                                            )
                                          : null;
                                      return (
                                        <div
                                          key={h.id}
                                          className={cn(
                                            "text-xs rounded-lg border px-3 py-2 min-w-[160px]",
                                            isActive
                                              ? "border-green-300 bg-green-50"
                                              : "border-purple-200 bg-white"
                                          )}
                                        >
                                          {isActive && (
                                            <span className="block text-[10px] font-bold text-green-700 mb-1 uppercase tracking-wide">
                                              {t("active", "Active")}
                                            </span>
                                          )}
                                          {h.milk_type && (
                                            <span
                                              className={cn(
                                                "block text-[10px] font-semibold mb-0.5",
                                                h.milk_type === "Cow" ? "text-amber-600" : "text-blue-600"
                                              )}
                                            >
                                              {h.milk_type === "Cow" ? "🐄" : "🐃"} {h.milk_type}
                                            </span>
                                          )}
                                          <p className="font-semibold text-gray-700">
                                            {h.type === "Commission" ? t("per_liter", "Per Liter") : t("fixed", "Fixed")} — ₹
                                            {parseFloat(h.amount).toFixed(2)}
                                          </p>
                                          <p className="text-gray-500 mt-0.5">
                                            {isActive
                                              ? `${t("from", "From")} ${format(effectiveFrom, "dd-MM-yyyy")}`
                                              : endDate
                                              ? `${format(effectiveFrom, "dd-MM-yyyy")} → ${format(endDate, "dd-MM-yyyy")}`
                                              : format(effectiveFrom, "dd-MM-yyyy")}
                                          </p>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </TableCell>
                            </TableRow>
                          )}
                        </>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </>
          )}

          {/* Empty states */}
          {selectedVlc && !fetchingFarmers && farmers.length === 0 && (
            <div className="text-center py-10 text-gray-500">{t("no_farmers_found_for_vlc", "No farmers found for this VLC")}</div>
          )}
          {fetchingFarmers && (
            <div className="text-center py-10 text-gray-400 animate-pulse">{t("loading_farmers", "Loading farmers…")}</div>
          )}
          {!selectedVlc && (
            <div className="text-center py-16 text-gray-400">
              <div className="text-5xl mb-3">💰</div>
              <p className="text-base font-medium">{t("select_vlc_to_load_farmers", "Select a VLC to load farmers")}</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Summary Dialog ───────────────────────────────── */}
      <Dialog open={summaryOpen} onOpenChange={setSummaryOpen}>
        <DialogContent className="bg-white max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-gray-800">
              {t("farmer_commission_summary", "Farmer Commission Summary")}
            </DialogTitle>
            <p className="text-sm text-gray-500">
              {t("active_commissions_farmer_wise", "Active commissions — farmer wise")}
            </p>
          </DialogHeader>

          {summaryLoading ? (
            <div className="flex items-center justify-center py-16 text-gray-400">
              <Loader2 className="w-6 h-6 animate-spin mr-2" />
              {t("loading", "Loading…")}
            </div>
          ) : Object.keys(summaryData).length === 0 ? (
            <div className="text-center py-12 text-gray-400">
              <div className="text-4xl mb-3">📭</div>
              <p className="text-sm">{t("no_commissions_found_for_vlc", "No commissions found for this VLC")}</p>
            </div>
          ) : (
            <div className="mt-2 border border-gray-200 rounded-xl overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="bg-gradient-to-r from-indigo-50 to-purple-50">
                    <TableHead className="font-semibold text-gray-700">{t("farmer_id", "Farmer ID")}</TableHead>
                    <TableHead className="font-semibold text-gray-700">{t("type", "Type")}</TableHead>
                    <TableHead className="font-semibold text-gray-700 text-right">{t("amount", "Amount")}</TableHead>
                    <TableHead className="font-semibold text-gray-700">{t("effective_from", "Effective From")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {Object.entries(summaryData).map(([farmerId, records]) => {
                    const latest = records[0];
                    return (
                      <>
                        <TableRow
                          key={farmerId}
                          className="hover:bg-gray-50 cursor-pointer"
                          onClick={() =>
                            setSummaryData((prev) => {
                              const updated = { ...prev };
                              (updated[farmerId] as any)._open = !(updated[farmerId] as any)._open;
                              return updated;
                            })
                          }
                        >
                          <TableCell className="font-semibold text-gray-800">
                            {farmerId}
                          </TableCell>
                          <TableCell>
                            <span
                              className={cn(
                                "text-xs font-semibold px-2 py-0.5 rounded-full",
                                latest.type === "Commission"
                                  ? "bg-indigo-100 text-indigo-700"
                                  : "bg-purple-100 text-purple-700"
                              )}
                            >
                              {latest.type === "Commission" ? t("per_liter", "Per Liter") : t("fixed", "Fixed")}
                            </span>
                          </TableCell>
                          <TableCell className="text-right font-bold text-green-600">
                            ₹{parseFloat(latest.amount).toFixed(2)}
                          </TableCell>
                          <TableCell className="text-gray-600 text-sm">
                            {format(new Date(latest.effective_from), "dd-MM-yyyy")}
                          </TableCell>
                        </TableRow>

                        {/* Expanded history rows */}
                        {(records as any)._open &&
                          records.slice(1).map((r, idx) => {
                            const effectiveFrom = new Date(r.effective_from);
                            const endDate = subDays(
                              new Date(records[idx].effective_from),
                              1
                            );
                            return (
                              <TableRow
                                key={r.id}
                                className="bg-gray-50 border-l-2 border-indigo-200"
                              >
                                <TableCell className="text-gray-400 text-xs pl-8">
                                  {t("prev_arrow", "↳ prev")}
                                </TableCell>
                                <TableCell>
                                  <span className="text-xs text-gray-500">
                                    {r.type === "Commission" ? t("per_liter", "Per Liter") : t("fixed", "Fixed")}
                                  </span>
                                </TableCell>
                                <TableCell className="text-right text-xs text-gray-600 font-medium">
                                  ₹{parseFloat(r.amount).toFixed(2)}
                                </TableCell>
                                <TableCell className="text-xs text-gray-400">
                                  {format(effectiveFrom, "dd-MM-yyyy")} →{" "}
                                  {format(endDate, "dd-MM-yyyy")}
                                </TableCell>
                                <TableCell />
                              </TableRow>
                            );
                          })}
                      </>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </DialogContent>
      </Dialog>
      </div>
    </div>
  );
};

export default FarmerCommissionEntry;
