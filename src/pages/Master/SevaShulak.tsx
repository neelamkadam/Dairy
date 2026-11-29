import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { format } from "date-fns";
import { toast } from "react-toastify";
import { HandCoins, Save, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { VLCDropdown } from "@/components/ui/vlc-dropdown";
import { useAppSelector } from "@/redux/store";
import { userApi } from "@/services/reportsApi";
import { billHeadsApi } from "@/services/billHeadsApi";
import { headLabel, parseBillHeadConfig, type BillHeadConfig } from "@/utils/billHeads";
import { MAX_SEVA_AMOUNT, overrideEntries, overridesByFarmer, type SevaOverrideRow } from "./sevaShulakFigures";

const money = (v: unknown) => `₹${(Number(v) || 0).toFixed(2)}`;
const errorMessage = (error: unknown) =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message;

/**
 * Seva Shulak per farmer: the VLC's amount per bill (General Settings -> Bill Heads)
 * applies to every farmer unless the farmer has an own amount here, from its
 * effective date. 0 = the farmer pays no Seva Shulak.
 */
const SevaShulak = () => {
  const { t, i18n } = useTranslation();
  const { branches } = useAppSelector((state) => state.branch);
  const [selectedVlc, setSelectedVlc] = useState("");
  const [farmers, setFarmers] = useState<any[]>([]);
  const [overrides, setOverrides] = useState<SevaOverrideRow[]>([]);
  const [config, setConfig] = useState<BillHeadConfig>(parseBillHeadConfig(null));
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [bulkAmount, setBulkAmount] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState("set");

  const seva = config.heads.seva_shulak;
  const title = headLabel(config, "seva_shulak", i18n.language);
  const today = format(new Date(), "yyyy-MM-dd");
  const byFarmer = useMemo(() => overridesByFarmer(overrides, today), [overrides, today]);
  const farmerName = (id: string) => farmers.find((f) => String(f.username) === String(id))?.fullName || "";

  const load = async (vlc: string) => {
    setLoading(true);
    try {
      const [farmerData, headConfig, overrideResponse] = await Promise.all([
        userApi.getFarmers(vlc).catch(() => null),
        billHeadsApi.get(vlc),
        billHeadsApi.getSevaOverrides(vlc).catch(() => null),
      ]);
      setFarmers(farmerData?.success && Array.isArray(farmerData.data) ? farmerData.data : []);
      setConfig(headConfig);
      setOverrides(Array.isArray(overrideResponse?.data?.data) ? overrideResponse!.data.data : []);
      if (!farmerData?.success) toast.error(t("failed_to_fetch_farmers", "Failed to fetch farmers"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setAmounts({});
    setBulkAmount("");
    if (selectedVlc) load(selectedVlc);
    else {
      setFarmers([]);
      setOverrides([]);
      setConfig(parseBillHeadConfig(null));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedVlc]);

  const handleBulkAmountChange = (value: string) => {
    setBulkAmount(value);
    const next: Record<string, string> = {};
    farmers.forEach((f) => { next[f.username] = value; });
    setAmounts(next);
  };

  const { entries } = overrideEntries(amounts);

  const handleSave = async () => {
    if (!selectedVlc) {
      toast.error(t("please_select_vlc", "Please select a VLC"));
      return;
    }
    if (!effectiveFrom) {
      toast.error(t("please_select_effective_date", "Please select effective date"));
      return;
    }
    const checked = overrideEntries(amounts);
    if (checked.error) {
      toast.error(checked.error);
      return;
    }
    if (checked.entries.length === 0) {
      toast.error(t("enter_amount_for_one_farmer", "Please enter an amount for at least one farmer"));
      return;
    }
    setSaving(true);
    try {
      await billHeadsApi.createSevaOverrides(selectedVlc, effectiveFrom, checked.entries);
      toast.success(t("seva_shulak_saved_for", { count: checked.entries.length, defaultValue: "Saved for {{count}} farmer(s)" }));
      setAmounts({});
      setBulkAmount("");
      await load(selectedVlc);
    } catch (error) {
      toast.error(errorMessage(error) || t("failed_to_save", "Failed to save"));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (row: SevaOverrideRow) => {
    if (!window.confirm(t("delete_seva_override_confirm", {
      farmer: row.farmer_id,
      date: row.effective_from,
      defaultValue: "Delete the amount for farmer {{farmer}} from {{date}}? Bills not yet finalized will use the farmer's earlier amount, or the VLC's amount.",
    }))) return;
    try {
      await billHeadsApi.deleteSevaOverride(row.id);
      toast.success(t("deleted", "Deleted"));
      await load(selectedVlc);
    } catch (error) {
      toast.error(errorMessage(error) || t("failed_to_delete", "Failed to delete"));
    }
  };

  const handleTableEnter = (e: React.KeyboardEvent, index: number) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    document.getElementById(`seva-input-${index + 1}`)?.focus();
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] p-2 md:p-4">
      <div className="max-w-7xl mx-auto space-y-4 md:space-y-6">
        <div className="flex items-center gap-3 bg-white p-5 rounded-2xl shadow-sm border border-gray-100">
          <div className="p-2.5 bg-blue-50 text-blue-600 rounded-xl">
            <HandCoins className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl md:text-2xl font-bold text-gray-800">{title}</h1>
            <p className="text-sm text-slate-500">
              {t("seva_shulak_page_hint", "A fixed amount taken on every bill with milk. Set a farmer's own amount here; everyone else pays the VLC's amount.")}
            </p>
          </div>
        </div>

        <Card className="border-none shadow-[0_8px_30px_rgb(0,0,0,0.04)] bg-white overflow-hidden rounded-2xl py-0 gap-0">
          <div className="bg-gradient-to-r from-slate-50 to-slate-100 p-6 border-b border-slate-100">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-end">
              <div className="space-y-2">
                <Label className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  {t("select_vlc", "Select VLC")} <span className="text-red-500">*</span>
                </Label>
                <VLCDropdown
                  branches={branches || []}
                  value={selectedVlc}
                  onChange={setSelectedVlc}
                  placeholder={t("search_and_select_vlc", "Search and select VLC...")}
                  className="h-11 bg-white shadow-sm"
                  valueKey="branch_id"
                />
              </div>
              <div className="space-y-2">
                <Label className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  {t("effective_date", "Effective Date")} <span className="text-red-500">*</span>
                </Label>
                <Input
                  type="date" value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                  className="w-full md:max-w-[250px] h-11 rounded-xl border-slate-200 bg-white"
                />
              </div>
              {selectedVlc && (
                <div className={`rounded-xl border px-4 py-3 text-sm ${seva.enabled ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                  {seva.enabled
                    ? t("seva_shulak_vlc_amount", { amount: money(seva.default_amount), defaultValue: "On for this VLC: {{amount}} per bill" })
                    : t("seva_shulak_switched_off", "Switched off for this VLC (General Settings → Bill Heads). Amounts saved here apply once it is on.")}
                </div>
              )}
            </div>
          </div>

          <CardContent className="p-0">
            <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
              <TabsList className="grid w-full grid-cols-2 bg-slate-50/50 p-1 rounded-none border-b border-slate-100">
                <TabsTrigger value="set" className="font-bold py-3">{t("set_farmer_amounts", "Set Farmer Amounts")}</TabsTrigger>
                <TabsTrigger value="saved" className="font-bold py-3">
                  {t("saved_amounts", "Saved Amounts")} ({overrides.length})
                </TabsTrigger>
              </TabsList>

              <TabsContent value="set" className="p-6 space-y-6 m-0">
                {selectedVlc && farmers.length > 0 ? (
                  <>
                    <div className="bg-gradient-to-br from-blue-50 to-indigo-50/50 p-5 rounded-2xl border border-blue-100/50 grid grid-cols-1 md:grid-cols-3 gap-5 items-end">
                      <div className="space-y-2">
                        <Label htmlFor="seva-bulk" className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1">
                          <Users className="w-3 h-3" /> {t("all_farmers", "All Farmers")}
                        </Label>
                        <Input
                          id="seva-bulk" type="number" min={0} max={MAX_SEVA_AMOUNT} step="0.01" placeholder="0.00"
                          value={bulkAmount} onChange={(e) => handleBulkAmountChange(e.target.value)}
                          className="h-11 rounded-xl bg-white font-bold"
                        />
                      </div>
                      <p className="md:col-span-2 text-xs text-slate-500">
                        {t("seva_amount_blank_hint", "Leave a farmer blank to keep what they have now. 0 means the farmer pays no Seva Shulak.")}
                      </p>
                    </div>

                    <div className="border border-slate-100 rounded-2xl overflow-hidden bg-white">
                      <div className="max-h-[500px] overflow-y-auto">
                        <Table>
                          <TableHeader className="bg-slate-50 sticky top-0 z-10">
                            <TableRow>
                              <TableHead className="font-bold text-slate-600 uppercase text-xs">{t("farmer_id", "Farmer ID")}</TableHead>
                              <TableHead className="font-bold text-slate-600 uppercase text-xs">{t("name", "Name")}</TableHead>
                              <TableHead className="font-bold text-slate-600 uppercase text-xs">{t("now_pays", "Now Pays")}</TableHead>
                              <TableHead className="font-bold text-slate-600 uppercase text-xs">{t("upcoming", "Upcoming")}</TableHead>
                              <TableHead className="text-right font-bold text-slate-600 uppercase text-xs">{t("new_amount", "New Amount")}</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {farmers.map((farmer, idx) => {
                              const { current, upcoming } = byFarmer.of(farmer.username);
                              return (
                                <TableRow key={farmer.username} className="hover:bg-blue-50/50">
                                  <TableCell className="font-bold text-slate-700">{farmer.username}</TableCell>
                                  <TableCell className="text-slate-900">{farmer.fullName}</TableCell>
                                  <TableCell className="text-sm">
                                    {current ? (
                                      <span>
                                        <span className="font-semibold">{money(current.amount)}</span>
                                        <span className="text-xs text-slate-500"> · {t("own_from", "own, from")} {current.effective_from}</span>
                                      </span>
                                    ) : (
                                      <span className="text-slate-500">{money(seva.default_amount)} · {t("vlc_amount", "VLC amount")}</span>
                                    )}
                                  </TableCell>
                                  <TableCell className="text-sm text-slate-600">
                                    {upcoming ? `${money(upcoming.amount)} ${t("from", "from")} ${upcoming.effective_from}` : "-"}
                                  </TableCell>
                                  <TableCell className="text-right">
                                    <div className="flex justify-end">
                                      <Input
                                        id={`seva-input-${idx}`} type="number" min={0} max={MAX_SEVA_AMOUNT} step="0.01" placeholder="—"
                                        value={amounts[farmer.username] ?? ""}
                                        onChange={(e) => setAmounts((prev) => ({ ...prev, [farmer.username]: e.target.value }))}
                                        onKeyDown={(e) => handleTableEnter(e, idx)}
                                        className="w-32 text-right font-bold text-blue-700 h-10 rounded-xl bg-slate-50"
                                      />
                                    </div>
                                  </TableCell>
                                </TableRow>
                              );
                            })}
                          </TableBody>
                        </Table>
                      </div>
                    </div>

                    <Button
                      onClick={handleSave} disabled={saving || loading}
                      className="w-full bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white h-14 rounded-2xl text-base font-bold"
                    >
                      <Save className="w-5 h-5 mr-2" />
                      {saving
                        ? t("saving", "Saving...")
                        : t("save_for_farmers", { count: entries.length, defaultValue: "Save for {{count}} Farmers" })}
                    </Button>
                  </>
                ) : (
                  <div className="flex flex-col items-center justify-center py-20 text-center border-2 border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
                    <Users className="w-8 h-8 text-slate-300 mb-3" />
                    <h3 className="text-lg font-bold text-slate-800">
                      {loading ? t("loading", "Loading...") : selectedVlc ? t("no_farmers_found", "No Farmers Found") : t("select_vlc_branch", "Select a VLC Branch")}
                    </h3>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="saved" className="p-6 m-0">
                {overrides.length === 0 ? (
                  <p className="text-center text-slate-500 py-12">{t("no_saved_amounts", "No farmer has an own amount.")}</p>
                ) : (
                  <div className="border border-slate-100 rounded-2xl overflow-hidden bg-white">
                    <Table>
                      <TableHeader className="bg-slate-50">
                        <TableRow>
                          <TableHead className="font-bold text-slate-600 uppercase text-xs">{t("farmer_id", "Farmer ID")}</TableHead>
                          <TableHead className="font-bold text-slate-600 uppercase text-xs">{t("name", "Name")}</TableHead>
                          <TableHead className="font-bold text-slate-600 uppercase text-xs">{t("amount", "Amount")}</TableHead>
                          <TableHead className="font-bold text-slate-600 uppercase text-xs">{t("effective_date", "Effective Date")}</TableHead>
                          <TableHead className="text-right font-bold text-slate-600 uppercase text-xs">{t("action", "Action")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {overrides.map((row) => (
                          <TableRow key={row.id}>
                            <TableCell className="font-bold text-slate-700">{row.farmer_id}</TableCell>
                            <TableCell>{farmerName(row.farmer_id)}</TableCell>
                            <TableCell className="font-semibold">{money(row.amount)}</TableCell>
                            <TableCell>{row.effective_from}</TableCell>
                            <TableCell className="text-right">
                              <Button size="sm" variant="outline" className="text-rose-600 border-rose-200" onClick={() => handleDelete(row)}>
                                <Trash2 className="w-4 h-4" />
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default SevaShulak;
