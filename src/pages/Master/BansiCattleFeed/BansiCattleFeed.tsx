import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { ClipboardList, Package, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAppSelector } from "@/redux/store";
import { ROUTES } from "@/constatnts/routesConstants";
import { bansiApi, bansiError, type BansiOverview } from "@/services/bansiCattleFeedApi";
import { VlcStockTab } from "./VlcStockTab";
import { RequestsTab } from "./RequestsTab";
import { ProductsTab } from "./ProductsTab";
import { PurchasesTab } from "./PurchasesTab";
import { AllotmentsTab } from "./AllotmentsTab";
import { bagsText, money } from "./bansiFigures";

/**
 * Bansi Cattle Feed (Master): the admin buys bags into central stock, allots whole
 * bags to VLCs (directly or on their app requests), and freezes a VLC per bill
 * cycle. VLCs sell by the kg to farmers in the app; each sale is a cattle feed
 * deduction on the farmer's bill. Rules: bk/utils/bansiRules.js.
 */
const BansiCattleFeed = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const userId = Number(useAppSelector((state: any) => state.authData)?.userData?.id) || 0;
  const [overview, setOverview] = useState<BansiOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState("stock");

  const reload = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      setOverview(await bansiApi.overview(userId));
    } catch (error) {
      toast.error(bansiError(error, t("bansi_load_failed", "Could not load Bansi Cattle Feed")));
    } finally {
      setLoading(false);
    }
  }, [userId, t]);

  useEffect(() => {
    reload();
  }, [reload]);

  const products = overview?.products ?? [];
  const vlcs = overview?.vlcs ?? [];
  const frozenCount = vlcs.filter((v) => v.frozen).length;
  const withStock = vlcs.filter((v) => v.balance_kg > 0);
  const vlcStockValue = vlcs.reduce((a, v) => a + v.stock_value, 0);
  const pending = overview?.pending_requests ?? 0;

  const tiles = [
    {
      label: t("bansi_central_stock", "Central stock"),
      value: products.length ? products.filter((p) => p.central_stock_kg > 0).map((p) => `${p.name}: ${bagsText(p.central_stock_kg, p.bag_weight_kg)}`).join(" · ") || "0 kg" : "—",
    },
    { label: t("bansi_vlcs_holding_stock", "VLCs holding stock"), value: `${withStock.length} / ${vlcs.length} · ${money(vlcStockValue)}` },
    { label: t("bansi_frozen_this_cycle", "Frozen this cycle"), value: `${frozenCount} / ${vlcs.length}` },
    { label: t("bansi_pending_requests", "Pending requests"), value: String(pending), alert: pending > 0 },
  ];

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
              <Package className="w-6 h-6 text-emerald-600" />
              {t("bansi_cattle_feed", "Bansi Cattle Feed")}
            </h1>
            <p className="text-sm text-slate-500">
              {t("bansi_subtitle", "Buy bags, allot them to VLCs, and freeze each VLC per bill cycle. VLCs sell by the kg in the app; sales are deducted from farmer bills as cattle feed.")}
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={reload} disabled={loading} className="bg-white">
              <RefreshCw className={`w-4 h-4 mr-2 ${loading ? "animate-spin" : ""}`} />
              {t("refresh", "Refresh")}
            </Button>
            <Button variant="outline" onClick={() => navigate(ROUTES.REPORTS.BANSI_CATTLE_FEED_REPORT)} className="bg-white">
              <ClipboardList className="w-4 h-4 mr-2 text-indigo-600" />
              {t("bansi_cattle_feed_report", "Bansi Cattle Feed Report")}
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {tiles.map((tile) => (
            <div
              key={tile.label}
              className={`rounded-xl border bg-white px-4 py-3 ${tile.alert ? "border-amber-300 bg-amber-50" : "border-slate-200"}`}
            >
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{tile.label}</div>
              <div className="mt-1 text-sm font-semibold text-slate-900 break-words">{tile.value}</div>
            </div>
          ))}
        </div>

        <Card className="border-none shadow-[0_8px_30px_rgb(0,0,0,0.04)] bg-white overflow-hidden rounded-2xl py-0 gap-0">
          <CardContent className="p-0">
            <Tabs value={tab} onValueChange={setTab} className="w-full">
              <TabsList className="flex w-full flex-wrap h-auto bg-slate-50/50 p-1 rounded-none border-b border-slate-100">
                <TabsTrigger value="stock" className="font-bold py-2.5">{t("bansi_tab_vlc_stock", "VLC Stock & Freeze")}</TabsTrigger>
                <TabsTrigger value="requests" className="font-bold py-2.5">
                  {t("bansi_tab_requests", "Requests")}
                  {pending > 0 && <span className="ml-2 rounded-full bg-amber-500 px-2 text-[11px] text-white">{pending}</span>}
                </TabsTrigger>
                <TabsTrigger value="products" className="font-bold py-2.5">{t("bansi_tab_products", "Products & Rates")}</TabsTrigger>
                <TabsTrigger value="purchases" className="font-bold py-2.5">{t("bansi_tab_purchases", "Purchases")}</TabsTrigger>
                <TabsTrigger value="allotments" className="font-bold py-2.5">{t("bansi_tab_allotments", "Allotments & Take-backs")}</TabsTrigger>
              </TabsList>

              <TabsContent value="stock" className="p-4 md:p-6 m-0">
                <VlcStockTab userId={userId} overview={overview} loading={loading} onChanged={reload} />
              </TabsContent>
              <TabsContent value="requests" className="p-4 md:p-6 m-0">
                <RequestsTab userId={userId} active={tab === "requests"} onChanged={reload} />
              </TabsContent>
              <TabsContent value="products" className="p-4 md:p-6 m-0">
                <ProductsTab userId={userId} products={products} onChanged={reload} />
              </TabsContent>
              <TabsContent value="purchases" className="p-4 md:p-6 m-0">
                <PurchasesTab userId={userId} products={products} active={tab === "purchases"} onChanged={reload} />
              </TabsContent>
              <TabsContent value="allotments" className="p-4 md:p-6 m-0">
                <AllotmentsTab userId={userId} vlcs={vlcs} active={tab === "allotments"} onChanged={reload} />
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default BansiCattleFeed;
