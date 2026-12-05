import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { format } from "date-fns";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import { toast } from "react-toastify";
import { ChevronLeft, Download, FileSpreadsheet, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { VLCDropdown } from "@/components/ui/vlc-dropdown";
import { useAppSelector } from "@/redux/store";
import { ROUTES } from "@/constatnts/routesConstants";
import { registerDevanagariFont } from "@/utils/pdfFonts";
import {
  bansiApi,
  bansiError,
  type BansiProduct,
  type BansiPurchaseReport,
  type BansiSalesReport,
  type BansiStockReport,
} from "@/services/bansiCattleFeedApi";
import { ddmmyyyy, money, monthStart } from "@/pages/Master/BansiCattleFeed/bansiFigures";

type TabKey = "sales" | "purchase" | "stock";

/** One printable table: what both the PDF and the Excel export write. */
interface Sheet {
  title: string;
  head: string[];
  body: (string | number)[][];
}

const kg = (n: number) => Number((Number(n) || 0).toFixed(3));
const rs = (n: number) => Number((Number(n) || 0).toFixed(2));
const head = "font-bold text-slate-600 uppercase text-xs";

/**
 * Bansi Cattle Feed Report: what was sold to farmers (who, how much, at what
 * rate), what the admin bought, and how stock moved through central stock and
 * each VLC in the period.
 */
const BansiCattleFeedReport = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const userId = Number(useAppSelector((state: any) => state.authData)?.userData?.id) || 0;
  const { branches } = useAppSelector((state: any) => state.branch);
  const today = format(new Date(), "yyyy-MM-dd");

  const [tab, setTab] = useState<TabKey>("sales");
  const [from, setFrom] = useState(monthStart(today));
  const [to, setTo] = useState(today);
  const [vlc, setVlc] = useState("");
  const [productId, setProductId] = useState("all");
  const [products, setProducts] = useState<BansiProduct[]>([]);
  const [loading, setLoading] = useState(false);
  const [sales, setSales] = useState<BansiSalesReport | null>(null);
  const [purchases, setPurchases] = useState<BansiPurchaseReport | null>(null);
  const [stock, setStock] = useState<BansiStockReport | null>(null);

  useEffect(() => {
    if (userId) bansiApi.products(userId).then(setProducts).catch(() => setProducts([]));
  }, [userId]);

  const load = useCallback(async () => {
    if (!userId) return;
    if (from > to) {
      toast.error(t("from_after_to", "From date must not be after To date"));
      return;
    }
    setLoading(true);
    const range = { from, to };
    const product = productId === "all" ? undefined : Number(productId);
    try {
      if (tab === "sales") setSales(await bansiApi.salesReport(userId, range, vlc ? Number(vlc) : undefined, product));
      if (tab === "purchase") setPurchases(await bansiApi.purchases(userId, range, product));
      if (tab === "stock") setStock(await bansiApi.stockReport(userId, range));
    } catch (error) {
      toast.error(bansiError(error, t("failed_to_load_report", "Failed to load report")));
    } finally {
      setLoading(false);
    }
  }, [userId, from, to, vlc, productId, tab, t]);

  useEffect(() => {
    load();
    // Reload when the tab changes; filters apply on Search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, userId]);

  // ------------------------------------------------------------ sheets (screen, PDF and Excel share them)

  const sheets = useMemo((): Sheet[] => {
    if (tab === "sales" && sales) {
      return [
        {
          title: t("bansi_sales_by_vlc", "Sales by VLC"),
          head: ["VLC", "Sales", "Farmers", "Kg", "Amount (₹)"],
          body: [
            ...sales.by_vlc.map((g) => [`${g.dairy_id} · ${g.dairy_name ?? ""}`, g.sales, g.farmers, kg(g.qty_kg), rs(g.amount)]),
            ["Total", sales.totals.sales, sales.totals.farmers, kg(sales.totals.qty_kg), rs(sales.totals.amount)],
          ],
        },
        {
          title: t("bansi_sales_by_product", "Sales by product"),
          head: ["Product", "Sales", "Farmers", "Kg", "Amount (₹)"],
          body: sales.by_product.map((g) => [g.product_name, g.sales, g.farmers, kg(g.qty_kg), rs(g.amount)]),
        },
        {
          title: t("bansi_sales_detail", "Every sale"),
          head: ["Date", "VLC", "Farmer", "Name", "Product", "Kg", "Rate/kg (₹)", "Amount (₹)"],
          body: sales.data.map((s) => [
            ddmmyyyy(s.sale_date), `${s.dairy_id} · ${s.dairy_name ?? ""}`, s.farmer_id, s.farmer_name ?? "", s.product_name, kg(s.qty_kg), rs(s.rate_per_kg), rs(s.amount),
          ]),
        },
      ];
    }
    if (tab === "purchase" && purchases) {
      return [
        {
          title: t("bansi_purchase_by_product", "Purchases by product"),
          head: ["Product", "Bags", "Kg", "Amount (₹)"],
          body: [
            ...purchases.summary.map((s) => [s.product_name, s.bags, kg(s.qty_kg), rs(s.amount)]),
            ["Total", purchases.totals.bags, kg(purchases.totals.qty_kg), rs(purchases.totals.amount)],
          ],
        },
        {
          title: t("bansi_purchase_detail", "Every purchase"),
          head: ["Date", "Product", "Bags", "Bag kg", "Kg", "Rate/bag (₹)", "Amount (₹)", "Supplier", "Bill no."],
          body: purchases.data.map((p) => [
            ddmmyyyy(p.purchase_date), p.product_name, p.bags, p.bag_weight_kg, kg(p.qty_kg), rs(p.rate_per_bag), rs(p.amount), p.supplier ?? "", p.bill_no ?? "",
          ]),
        },
      ];
    }
    if (tab === "stock" && stock) {
      return [
        {
          title: t("bansi_central_movement", "Central stock (kg)"),
          head: ["Product", "Opening", "Purchased", "Allotted to VLCs", "Taken back", "Closing"],
          body: stock.data.central.map((c) => [c.product_name, kg(c.opening_kg), kg(c.purchased_kg), kg(c.allotted_kg), kg(c.taken_back_kg), kg(c.closing_kg)]),
        },
        {
          title: t("bansi_vlc_movement", "VLC stock (kg)"),
          head: ["VLC", "Product", "Opening", "Allotted", "Sold", "Sold (₹)", "Taken back", "Written off", "Closing"],
          body: stock.data.vlc.map((v) => [
            `${v.dairy_id} · ${v.dairy_name}`, v.product_name, kg(v.opening_kg), kg(v.allotted_kg), kg(v.sold_kg), rs(v.sold_amount), kg(v.taken_back_kg), kg(v.written_off_kg), kg(v.closing_kg),
          ]),
        },
      ];
    }
    return [];
  }, [tab, sales, purchases, stock, t]);

  const reportTitle = {
    sales: t("bansi_sales_report", "Bansi Cattle Feed Sales Report"),
    purchase: t("bansi_purchase_report", "Bansi Cattle Feed Purchase Report"),
    stock: t("bansi_stock_report", "Bansi Cattle Feed Stock Movement"),
  }[tab];
  const period = `${ddmmyyyy(from)} to ${ddmmyyyy(to)}`;
  const fileBase = `${reportTitle.replace(/\s+/g, "_")}_${from}_to_${to}`;
  const hasRows = sheets.some((s) => s.body.length > 0);

  const exportPdf = async () => {
    if (!hasRows) return toast.error(t("no_data_available", "No data available"));
    const doc = new jsPDF({ orientation: tab === "purchase" ? "portrait" : "landscape" });
    const font = await registerDevanagariFont(doc); // farmer and VLC names are often Marathi
    doc.setFont(font, "normal");
    doc.setFontSize(15);
    doc.text(reportTitle, 14, 15);
    doc.setFontSize(10);
    doc.text(`${period} · Generated ${format(new Date(), "dd-MM-yyyy HH:mm")}`, 14, 22);
    let y = 28;
    sheets.forEach((sheet) => {
      if (!sheet.body.length) return;
      doc.setFontSize(11);
      doc.text(sheet.title, 14, y + 4);
      autoTable(doc, {
        startY: y + 7,
        head: [sheet.head],
        body: sheet.body.map((row) => row.map(String)),
        theme: "grid",
        styles: { font, fontSize: 8 },
        headStyles: { font, fillColor: [16, 122, 87] },
        didParseCell: (data) => {
          if (data.section === "body" && String(sheet.body[data.row.index]?.[0]) === "Total") data.cell.styles.fontStyle = "bold";
        },
      });
      y = (doc as any).lastAutoTable.finalY + 6;
    });
    doc.save(`${fileBase}.pdf`);
  };

  const exportExcel = () => {
    if (!hasRows) return toast.error(t("no_data_available", "No data available"));
    const wb = XLSX.utils.book_new();
    sheets.forEach((sheet) => {
      const ws = XLSX.utils.aoa_to_sheet([[reportTitle], [period], [], sheet.head, ...sheet.body]);
      XLSX.utils.book_append_sheet(wb, ws, sheet.title.slice(0, 31));
    });
    XLSX.writeFile(wb, `${fileBase}.xlsx`);
  };

  const tiles =
    tab === "sales" && sales
      ? [
          [t("bansi_total_sold", "Sold"), `${kg(sales.totals.qty_kg)} kg`],
          [t("amount", "Amount"), money(sales.totals.amount)],
          [t("bansi_farmers", "Farmers"), String(sales.totals.farmers)],
          [t("bansi_sales_count", "Sales"), String(sales.totals.sales)],
        ]
      : tab === "purchase" && purchases
        ? [
            [t("bags", "Bags"), String(purchases.totals.bags)],
            [t("bansi_kg", "Kg"), `${kg(purchases.totals.qty_kg)} kg`],
            [t("amount", "Amount"), money(purchases.totals.amount)],
            [t("bansi_entries", "Entries"), String(purchases.totals.entries)],
          ]
        : [];

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => navigate(ROUTES.MASTER.BANSI_CATTLE_FEED)}>
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <div>
              <h1 className="text-2xl font-extrabold text-slate-900">{t("bansi_cattle_feed_report", "Bansi Cattle Feed Report")}</h1>
              <p className="text-sm text-slate-500">{period}</p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={exportExcel} disabled={!hasRows} className="bg-white">
              <FileSpreadsheet className="w-4 h-4 mr-2 text-emerald-600" />
              Excel
            </Button>
            <Button onClick={exportPdf} disabled={!hasRows} className="bg-emerald-700 hover:bg-emerald-800 text-white">
              <Download className="w-4 h-4 mr-2" />
              PDF
            </Button>
          </div>
        </div>

        <Card className="border-none shadow-[0_8px_30px_rgb(0,0,0,0.04)] bg-white rounded-2xl py-0 gap-0 overflow-hidden">
          <CardContent className="p-0">
            <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)}>
              <TabsList className="flex w-full flex-wrap h-auto bg-slate-50/50 p-1 rounded-none border-b border-slate-100">
                <TabsTrigger value="sales" className="font-bold py-2.5">{t("bansi_tab_sales", "Sales to farmers")}</TabsTrigger>
                <TabsTrigger value="purchase" className="font-bold py-2.5">{t("bansi_tab_purchases", "Purchases")}</TabsTrigger>
                <TabsTrigger value="stock" className="font-bold py-2.5">{t("bansi_tab_stock", "Stock movement")}</TabsTrigger>
              </TabsList>

              <div className="p-4 md:p-6 border-b border-slate-100 grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
                <div className="space-y-1.5">
                  <Label>{t("from", "From")}</Label>
                  <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>{t("to", "To")}</Label>
                  <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
                </div>
                {tab === "sales" && (
                  <div className="space-y-1.5">
                    <Label>{t("vlc", "VLC")}</Label>
                    <VLCDropdown branches={branches || []} value={vlc} onChange={setVlc} valueKey="branch_id" placeholder={t("all_vlcs", "All VLCs")} />
                  </div>
                )}
                {tab !== "stock" && (
                  <div className="space-y-1.5">
                    <Label>{t("product", "Product")}</Label>
                    <Select value={productId} onValueChange={setProductId}>
                      <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent className="bg-white">
                        <SelectItem value="all">{t("all_products", "All products")}</SelectItem>
                        {products.map((p) => <SelectItem key={p.id} value={String(p.id)}>{p.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <div className="flex gap-2">
                  <Button onClick={load} disabled={loading} className="bg-slate-900 text-white">
                    <Search className="w-4 h-4 mr-2" />
                    {loading ? t("loading", "Loading...") : t("search", "Search")}
                  </Button>
                  {tab === "sales" && vlc && (
                    <Button variant="ghost" onClick={() => setVlc("")}>{t("clear", "Clear")}</Button>
                  )}
                </div>
              </div>

              {(["sales", "purchase", "stock"] as TabKey[]).map((key) => (
                <TabsContent key={key} value={key} className="p-4 md:p-6 m-0 space-y-6">
                  {tiles.length > 0 && (
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                      {tiles.map(([label, value]) => (
                        <div key={label} className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{label}</div>
                          <div className="mt-1 text-lg font-bold text-slate-900">{value}</div>
                        </div>
                      ))}
                    </div>
                  )}
                  {sheets.map((sheet) => (
                    <section key={sheet.title} className="space-y-2">
                      <h3 className="font-bold text-slate-800">{sheet.title}</h3>
                      <div className="border border-slate-100 rounded-2xl overflow-x-auto bg-white max-h-[560px] overflow-y-auto">
                        <Table>
                          <TableHeader className="bg-slate-50 sticky top-0">
                            <TableRow>
                              {sheet.head.map((h, i) => (
                                <TableHead key={h} className={`${head} ${i > 0 && typeof sheet.body[0]?.[i] === "number" ? "text-right" : ""}`}>{h}</TableHead>
                              ))}
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {sheet.body.map((row, r) => (
                              <TableRow key={r} className={row[0] === "Total" ? "font-bold bg-slate-50" : ""}>
                                {row.map((cell, c) => (
                                  <TableCell key={c} className={typeof cell === "number" ? "text-right tabular-nums" : ""}>
                                    {typeof cell === "number" ? cell.toLocaleString("en-IN") : cell}
                                  </TableCell>
                                ))}
                              </TableRow>
                            ))}
                            {!sheet.body.length && (
                              <TableRow>
                                <TableCell colSpan={sheet.head.length} className="py-8 text-center text-slate-500">
                                  {t("no_data_available", "No data available")}
                                </TableCell>
                              </TableRow>
                            )}
                          </TableBody>
                        </Table>
                      </div>
                    </section>
                  ))}
                  {!sheets.length && (
                    <p className="py-12 text-center text-slate-500">{loading ? t("loading", "Loading...") : t("no_data_available", "No data available")}</p>
                  )}
                </TabsContent>
              ))}
            </Tabs>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default BansiCattleFeedReport;
