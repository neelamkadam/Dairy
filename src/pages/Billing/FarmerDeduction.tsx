import { Fragment, useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Filter, Search, CalendarIcon, Settings, ArrowUp, ArrowDown, GripVertical, Loader2, CircleUserRound, Receipt } from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import SummaryCards from "@/components/SummaryCards";
import Pagination from "@/components/Pagination";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { VLCDropdown } from "@/components/ui/vlc-dropdown";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { deductionApi } from "@/services/deductionApi";
import { bonusApi } from "@/services/bonusApi";
import { billHeadsApi } from "@/services/billHeadsApi";
import { vlcCommissionApi } from "@/services/vlcCommissionApi";
import { buildCommissionLookup, travelCommissionOnBill } from "@/utils/travelCommission";
import { useAppSelector } from "@/redux/store";
import { toast } from "react-toastify";
import { HEAD_FIELDS, applyReceivedToDebts, savedDeductionAfterReceived } from "./vlcBill";
import {
  DEBT_HEADS,
  DEFAULT_PRIORITY,
  NEW_DEBT_HEADS,
  bonusEntryForBill,
  headLabel,
  normalizePriority,
  parseBillHeadConfig,
  type BillHeadConfig,
  type DebtHead,
} from "@/utils/billHeads";
import {
  allocatedDeductions,
  billSaveFigures,
  chargesOf,
  finalAmountOf,
  maxDeductionFor,
  num,
  storedChargesOf,
} from "./farmerDeductionFigures";

const FarmerDeduction = () => {
  const { t, i18n } = useTranslation();
  const { branches } = useAppSelector((state) => state.branch);
  const [searchTerm, setSearchTerm] = useState("");
  const [vlcName, setVlcName] = useState("");
  const selectedVlc = branches.find(b => b.branch_id.toString() === vlcName);

  const calculateDateRange = (dateStr: string) => {
    const [year, month, day] = dateStr.split('-').map(Number);
    const cycleDays = selectedVlc?.days || 10;
    const lastDayOfMonth = new Date(year, month, 0).getDate();
    
    let startDay: number, endDay: number;
    
    if (cycleDays === 15) {
      if (day >= 1 && day <= 15) {
        startDay = 1;
        endDay = 15;
      } else {
        startDay = 16;
        endDay = lastDayOfMonth;
      }
    } else if (cycleDays >= 28) {
      startDay = 1;
      endDay = lastDayOfMonth;
    } else {
      // Default to 10 days logic
      if (day >= 1 && day <= 10) {
        startDay = 1;
        endDay = 10;
      } else if (day >= 11 && day <= 20) {
        startDay = 11;
        endDay = 20;
      } else {
        startDay = 21;
        endDay = lastDayOfMonth;
      }
    }
    
    return {
      from: new Date(year, month - 1, startDay),
      to: new Date(year, month - 1, endDay)
    };
  };

  const [startDate, setStartDate] = useState<Date | undefined>(new Date());
  const [endDate, setEndDate] = useState<Date | undefined>(new Date());
  
  const handleStartDateChange = (date: Date | undefined) => {
    if (date) {
      const dateStr = format(date, 'yyyy-MM-dd');
      const dates = calculateDateRange(dateStr);
      setStartDate(dates.from);
      setEndDate(dates.to);
    }
  };
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [farmerData, setFarmerData] = useState<any[]>([]);
  const [priorityOpen, setPriorityOpen] = useState(false);
  const [previousRemainingOpen, setPreviousRemainingOpen] = useState(false);
  // The VLC's deduction order (one order per VLC, shared with the app and Generate Bill).
  // Bonus, fixed and Seva Shulak are always taken first, before any of these.
  const [priority, setPriority] = useState<string[]>([...DEFAULT_PRIORITY]);
  const [billHeads, setBillHeads] = useState<BillHeadConfig>(parseBillHeadConfig(null));
  const priorityLabel = (item: string) => {
    if (item === "cattlefeed") return t("cattle_feed", "Cattle Feed");
    if (item === "advance") return t("advance", "Advance");
    if (item === "other1") return t("other_1", "Other 1");
    if (item === "other2") return t("other_2", "Other 2");
    if ((NEW_DEBT_HEADS as string[]).includes(item)) return newHeadLabel(item as DebtHead);
    return item;
  };
  // The VLC's own name for Other3 / Awshad / Pashu Vima, in the page's language
  function newHeadLabel(head: DebtHead) {
    return headLabel(billHeads, head as "other3", i18n.language);
  }
  // New heads with columns on this page, in their fixed order
  const visibleNewHeads = () => NEW_DEBT_HEADS.filter((head) => shouldShowNewHead(head));
  const previousNewHeads = () =>
    NEW_DEBT_HEADS.filter((head) => farmerData.some((f) => num(f.previousBillDetails?.[head]) > 0));
  // New heads get columns when the VLC has them on or any farmer has money on them
  const shouldShowNewHead = (head: DebtHead) =>
    !!billHeads.heads[head as "other3"]?.enabled ||
    farmerData.some((f) => num(f[HEAD_FIELDS[head].owed]) > 0 || num(f[HEAD_FIELDS[head].deduction]) > 0);
  const shouldShowSeva = () =>
    billHeads.heads.seva_shulak.enabled || farmerData.some((f) => num(f.sevaShulakAmount) > 0);
  const [isBillFinalized, setIsBillFinalized] = useState(false);
  const [fetchLoading, setFetchLoading] = useState(false);

  // Helper functions to check if columns should be shown
  const shouldShowAdvance = () => farmerData.some(f => f.advance > 0 || f.advanceDeduction > 0);
  const shouldShowCattleFeed = () => farmerData.some(f => f.cattleFeedAmount > 0 || f.cattleFeedDeduction > 0);
  const shouldShowOther1 = () => farmerData.some(f => f.other1Amount > 0 || f.other1Deduction > 0);
  const shouldShowOther2 = () => farmerData.some(f => f.other2Amount > 0 || f.other2Deduction > 0);
  const shouldShowBonus = () => farmerData.some(f => f.bonusAmount > 0 || f.bonusRate > 0);
  const shouldShowFixed = () => farmerData.some(f => f.fixedAmount > 0);
  const shouldShowTravelCommission = () => farmerData.some(f => (f.travelCommissionAmount || 0) > 0);

  useEffect(() => {
    if (branches.length > 0 && !vlcName) {
      setVlcName(branches[0].branch_id.toString());
    }
  }, [branches]);

  useEffect(() => {
    if (vlcName && startDate) {
      const dateStr = format(startDate, 'yyyy-MM-dd');
      const dates = calculateDateRange(dateStr);
      setStartDate(dates.from);
      setEndDate(dates.to);
    }
  }, [vlcName, branches]);

  useEffect(() => {
    if (vlcName) {
      fetchPriority();
    }
  }, [vlcName]);

  // The VLC's bill heads: switches, names of the new heads and the deduction order
  const fetchPriority = async () => {
    const config = await billHeadsApi.get(vlcName);
    setBillHeads(config);
    setPriority(config.priority);
  };

  const savePriority = async (newPriority: string[]) => {
    const order = normalizePriority(newPriority);
    setPriority(order);
    try {
      const config = await billHeadsApi.save(vlcName, { priority: order });
      setBillHeads(config);
      setPriority(config.priority);
      toast.success(t("priority_updated", "Priority updated"));
    } catch (error) {
      console.error('❌ [API ERROR] updatePriority:', error);
      toast.error(t("failed_to_update_priority", "Failed to update priority"));
    }
  };

  const fetchDeductions = async () => {
    if (!startDate || !endDate || !vlcName) {
      toast.error(t("please_select_vlc_and_date_range", "Please select VLC and date range"));
      return;
    }

    setFetchLoading(true);
    try {
      const { data } = await deductionApi.getAllFarmersBalance(
        parseInt(vlcName),
        format(startDate, "yyyy-MM-dd"),
        format(endDate, "yyyy-MM-dd")
      );
      console.log('📤 [DEDUCTION API] getAllFarmersBalance - Response:', data);

      const farmerMap = new Map();
      
      (data.data || []).forEach((dateEntry: any) => {
        dateEntry.farmers.forEach((farmer: any) => {
          const farmerId = farmer.farmer_id;
          
          // Debug: Check what quantity value is coming from API
          
          if (farmerMap.has(farmerId)) {
            const existing = farmerMap.get(farmerId);
            const beforeQty = existing.quantity;
            existing.billAmount += farmer.milk_total || 0;
            existing.quantity += farmer.quantity || 0;
            existing.cowQuantity += farmer.qty_breakup?.cow || 0;
            existing.buffaloQuantity += farmer.qty_breakup?.buffalo || 0;
            existing.advance += farmer.deductions?.advance || 0;
            existing.cattleFeedAmount += farmer.deductions?.cattle_feed || 0;
            existing.other1Amount += farmer.deductions?.other1 || 0;
            existing.other2Amount += farmer.deductions?.other2 || 0;
            existing.receivedAmount += (farmer.total_received || 0) + (farmer.received?.cattle_feed || 0);
            existing.receivedAdvance += farmer.received?.advance || 0;
            existing.receivedCattleFeed += farmer.received?.cattle_feed || 0;
            existing.receivedOther1 += farmer.received?.other1 || 0;
            existing.receivedOther2 += farmer.received?.other2 || 0;
            existing.finalAmount += farmer.net_payable || 0;
            for (const head of NEW_DEBT_HEADS) {
              const f = HEAD_FIELDS[head];
              existing[f.owed] += num(farmer.deductions?.[f.summary]);
              existing[f.received] += num(farmer.received?.[f.summary]);
            }
            if (!existing.sevaShulakInfo && farmer.seva_shulak_info) existing.sevaShulakInfo = farmer.seva_shulak_info;

          } else {
            const initQuantity = farmer.quantity || 0;

            farmerMap.set(farmerId, {
              farmer_id: farmerId,
              name: `${farmerId} - ${farmer.farmer_name || `Farmer ${farmerId}`}`,
              billAmount: farmer.milk_total || 0,
              quantity: initQuantity,
              cowQuantity: farmer.qty_breakup?.cow || 0,
              buffaloQuantity: farmer.qty_breakup?.buffalo || 0,
              dateRange: `${format(startDate, "dd-MM-yyyy")} - ${format(endDate, "dd-MM-yyyy")}`,
              bonusRate: 0,
              bonusAmount: 0,
              fixedAmount: 0,
              effectiveFrom: null,
              from_bills: farmer.from_bills || null,
              advance: (farmer.deductions?.advance || 0) + parseFloat(farmer.previous_bill?.advance_remaining || 0),
              advanceDeduction: 0,
              cattleFeedAmount: (farmer.deductions?.cattle_feed || 0) + parseFloat(farmer.previous_bill?.cattlefeed_remaining || 0),
              cattleFeedDeduction: 0,
              other1Amount: (farmer.deductions?.other1 || 0) + parseFloat(farmer.previous_bill?.other1_remaining || 0),
              other1Deduction: 0,
              other2Amount: (farmer.deductions?.other2 || 0) + parseFloat(farmer.previous_bill?.other2_remaining || 0),
              other2Deduction: 0,
              receivedAmount: (farmer.total_received || 0) + (farmer.received?.cattle_feed || 0),
              receivedAdvance: farmer.received?.advance || 0,
              receivedCattleFeed: farmer.received?.cattle_feed || 0,
              receivedOther1: farmer.received?.other1 || 0,
              receivedOther2: farmer.received?.other2 || 0,
              finalAmount: farmer.net_payable || 0,
              previousRemaining: (
                parseFloat(farmer.previous_bill?.advance_remaining || 0) +
                parseFloat(farmer.previous_bill?.cattlefeed_remaining || 0) +
                parseFloat(farmer.previous_bill?.other1_remaining || 0) +
                parseFloat(farmer.previous_bill?.other2_remaining || 0) +
                NEW_DEBT_HEADS.reduce((sum, head) => sum + num(farmer.previous_bill?.[`${head}_remaining`]), 0)
              ),
              previousBillDetails: {
                advance: parseFloat(farmer.previous_bill?.advance_remaining || 0),
                cattleFeed: parseFloat(farmer.previous_bill?.cattlefeed_remaining || 0),
                other1: parseFloat(farmer.previous_bill?.other1_remaining || 0),
                other2: parseFloat(farmer.previous_bill?.other2_remaining || 0),
                ...Object.fromEntries(NEW_DEBT_HEADS.map((head) => [head, num(farmer.previous_bill?.[`${head}_remaining`])]))
              },
              // Other3 / Awshad / Pashu Vima: owed = this cycle's + the previous bill's remaining
              ...Object.fromEntries(NEW_DEBT_HEADS.flatMap((head) => {
                const f = HEAD_FIELDS[head];
                return [
                  [f.owed, num(farmer.deductions?.[f.summary]) + num(farmer.previous_bill?.[`${head}_remaining`])],
                  [f.deduction, 0],
                  [f.received, num(farmer.received?.[f.summary])],
                ];
              })),
              bonusFixedRate: 0,
              sevaShulakInfo: farmer.seva_shulak_info || null,
              hasBill: false,
            });
          }
        });
      });
      
      const processedData = Array.from(farmerMap.values());
      
      // Debug: Check final aggregated quantities
      processedData.forEach(farmer => {
        // console.log(`  ${farmer.farmer_id}: quantity=${farmer.quantity}, billAmount=${farmer.billAmount}`);
      });

      // Fetch bonus/fixed deductions
      if (processedData.length > 0) {
        try {
          const bonusResponse = await bonusApi.getBonusDeductions({
            dairy_id: parseInt(vlcName),
            start_date: format(startDate, "yyyy-MM-dd"),
            end_date: format(endDate, "yyyy-MM-dd")
          });

          // The farmer's newest bonus entry (highest id) in effect by the bill's last day --
          // the same rule as Generate Bill, the app and the server. The amounts are worked
          // out with the other charges once travel commission is known (chargesOf).
          const bonusEntries: any[] = bonusResponse.data.data || [];
          processedData.forEach(farmer => {
            const bonusEntry = bonusEntryForBill(bonusEntries, farmer.farmer_id, format(endDate, "yyyy-MM-dd"));
            farmer.bonusRate = bonusEntry ? num(bonusEntry.bonus_deduction) : 0;
            farmer.bonusFixedRate = bonusEntry ? num(bonusEntry.fixed_deduction) : 0;
            farmer.effectiveFrom = bonusEntry?.effective_from ?? null;
          });
        } catch (error) {
          console.error('❌ [BONUS API ERROR]:', error);
        }
      }

      if (processedData.length > 0) {
        const farmerIds = processedData.map(f => f.farmer_id);
        
        const billDetailsResponse = await deductionApi.getBillDetailsByFarmers(
          parseInt(vlcName),
          farmerIds,
          format(startDate, "yyyy-MM-dd"),
          format(endDate, "yyyy-MM-dd")
        );
        console.log('📤 [DEDUCTION API] getBillDetailsByFarmers - Response:', billDetailsResponse.data);

        const billDetailsMap = new Map(
          (billDetailsResponse.data.data || []).map((detail: any) => [
            detail.farmer_id,
            detail
          ])
        );
        
        // Check if bills are finalized from EITHER source
        const hasFinalized = processedData.some(farmer => {
          // Source 1: Check from_bills for finalized status
          if (farmer.from_bills && farmer.from_bills.is_finalized === 1) {
            console.log(`✅ Farmer ${farmer.farmer_id} has finalized bill in from_bills`);
            return true;
          }
          
          // Source 2: Check if farmer has finalized bills from detailed API data
          const billDetail = billDetailsMap.get(farmer.farmer_id);
          if (billDetail && (billDetail as any).is_finalized === 1) {
            return true;
          }
          
          return false;
        });

        setIsBillFinalized(hasFinalized);

        processedData.forEach(farmer => {
          const billDetail = billDetailsMap.get(farmer.farmer_id);

          // A finalized bill stays as it was issued
          const isFarmerFinalized = farmer.from_bills?.is_finalized === 1 || (billDetail as any)?.is_finalized === 1;
          if (!isFarmerFinalized) applyReceivedToDebts(farmer);
          if (isFarmerFinalized) farmer.savedCharges = storedChargesOf(billDetail) || storedChargesOf(farmer.from_bills);

          if (billDetail) {
            const advTotal = parseFloat((billDetail as any).advance_total || 0);
            const advRemaining = parseFloat((billDetail as any).advance_remaining || 0);
            const cfTotal = parseFloat((billDetail as any).cattlefeed_total || 0);
            const cfRemaining = parseFloat((billDetail as any).cattlefeed_remaining || 0);
            const o1Total = parseFloat((billDetail as any).other1_total || 0);
            const o1Remaining = parseFloat((billDetail as any).other1_remaining || 0);
            const o2Total = parseFloat((billDetail as any).other2_total || 0);
            const o2Remaining = parseFloat((billDetail as any).other2_remaining || 0);
            // Other3 / Awshad / Pashu Vima on the saved bill
            const newTotals: Record<string, number> = {};
            for (const head of NEW_DEBT_HEADS) newTotals[head] = num((billDetail as any)[`${head}_total`]);
            const newHeadOnBill = NEW_DEBT_HEADS.some((head) =>
              newTotals[head] > 0 || num((billDetail as any)[`${head}_remaining`]) > 0);

            const hasData = advTotal > 0 || advRemaining > 0 || cfTotal > 0 || cfRemaining > 0 ||
                           o1Total > 0 || o1Remaining > 0 || o2Total > 0 || o2Remaining > 0 || newHeadOnBill;

            if (hasData) {
              // Keep aggregated amounts — they correctly include new daily advances/deductions
              // given after the bill was last saved. Only pull the deduction amounts from the
              // saved bill so the UI shows what was already processed.
              farmer.advanceDeduction = isFarmerFinalized ? advTotal : savedDeductionAfterReceived(advTotal, farmer.advance, farmer.receivedAdvance);
              farmer.cattleFeedDeduction = isFarmerFinalized ? cfTotal : savedDeductionAfterReceived(cfTotal, farmer.cattleFeedAmount, farmer.receivedCattleFeed);
              farmer.other1Deduction = isFarmerFinalized ? o1Total : savedDeductionAfterReceived(o1Total, farmer.other1Amount, farmer.receivedOther1);
              farmer.other2Deduction = isFarmerFinalized ? o2Total : savedDeductionAfterReceived(o2Total, farmer.other2Amount, farmer.receivedOther2);
              for (const head of NEW_DEBT_HEADS) {
                const f = HEAD_FIELDS[head];
                farmer[f.deduction] = isFarmerFinalized ? newTotals[head] : savedDeductionAfterReceived(newTotals[head], farmer[f.owed], farmer[f.received]);
              }
              farmer.hasBill = true;
              // A repayment lowered a saved deduction, so Save has to write it back
              if (farmer.advanceDeduction !== advTotal || farmer.cattleFeedDeduction !== cfTotal ||
                  farmer.other1Deduction !== o1Total || farmer.other2Deduction !== o2Total ||
                  NEW_DEBT_HEADS.some((head) => farmer[HEAD_FIELDS[head].deduction] !== newTotals[head])) {
                farmer.modified = true;
              }
            }
          }
        });
      }

      // Fetch travel commissions with cow/buffalo split
      if (processedData.length > 0) {
        try {
          const commResponse = await vlcCommissionApi.getByVlcc(vlcName);
          const lookup = buildCommissionLookup(commResponse.data?.data ?? []);

          processedData.forEach(farmer => {
            farmer.travelCommissionAmount = travelCommissionOnBill(
              lookup,
              farmer.farmer_id,
              { cow: farmer.cowQuantity, buffalo: farmer.buffaloQuantity, total: farmer.quantity },
              endDate,
              // A finalized bill keeps the commission it was issued with
              farmer.from_bills?.is_finalized === 1 ? farmer.from_bills : null
            ).amount;
          });
        } catch (error) {
          console.error('❌ [COMMISSION API ERROR]:', error);
          processedData.forEach(farmer => { farmer.travelCommissionAmount = 0; });
        }
      }

      // The charges come first (bonus per litre, fixed, Seva Shulak; none without milk)
      processedData.forEach(farmer => {
        const charges = chargesOf(farmer);
        farmer.bonusAmount = charges.bonus;
        farmer.fixedAmount = charges.fixed;
        farmer.sevaShulakAmount = charges.seva_shulak;
        farmer.chargeOverflow = charges.overflow;
      });

      // Without a saved bill, the debts are deducted in the VLC's order out of what
      // milk + travel commission leaves after the charges.
      const adjustedData = processedData.map(farmer => {
        if (farmer.hasBill) return farmer;

        return { ...farmer, ...allocatedDeductions(farmer, priority), modified: true };
      });

      setFarmerData(adjustedData);
    } catch (error: any) {
      console.error('❌ [API ERROR] fetchDeductions:', error);
      toast.error(error?.response?.data?.message || t("failed_to_fetch_deductions", "Failed to fetch deductions"));
    } finally {
      setFetchLoading(false);
    }
  };



  const handleDeductionChange = (farmerId: string, field: string, value: string) => {
    let numValue = parseFloat(value) || 0;
    
    setFarmerData(prev => prev.map(farmer => {
      if (farmer.farmer_id === farmerId) {
        // Milk + travel commission, less the charges and the other debts deducted
        const maxAllowed = maxDeductionFor(farmer, field);

        if (numValue > maxAllowed) {
          const correctedValue = maxAllowed;
          toast.warning(t("value_auto_corrected_to", "Value auto-corrected to ") + `${correctedValue.toFixed(2)}` + t("total_deductions_cannot_exceed", ". Total deductions cannot exceed bill amount + travel commission."));
          numValue = correctedValue;
        }
        if (numValue < 0) numValue = 0;

        return { ...farmer, [field]: numValue, modified: true };
      }
      return farmer;
    }));
  };

  const movePriority = async (index: number, direction: 'up' | 'down') => {
    const newPriority = [...priority];
    const swapIndex = direction === 'up' ? index - 1 : index + 1;
    [newPriority[index], newPriority[swapIndex]] = [newPriority[swapIndex], newPriority[index]];
    await savePriority(newPriority);
  };

  const handleDragStart = (e: React.DragEvent, index: number) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', index.toString());
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = async (e: React.DragEvent, dropIndex: number) => {
    e.preventDefault();
    const dragIndex = parseInt(e.dataTransfer.getData('text/plain'));
    
    if (dragIndex === dropIndex) return;
    
    const newPriority = [...priority];
    const [removed] = newPriority.splice(dragIndex, 1);
    newPriority.splice(dropIndex, 0, removed);
    await savePriority(newPriority);
  };

  const handleClearAdvanceDeductions = () => {
    setFarmerData(prev => prev.map(farmer => ({
      ...farmer,
      advanceDeduction: 0
    })));
    toast.success(t("all_advance_deductions_cleared", "All advance deductions cleared"));
  };

  const handleSave = async () => {
    if (!startDate || !endDate || !vlcName) {
      toast.error(t("please_select_vlc_and_date_range", "Please select VLC and date range"));
      return;
    }

    try {
      const modifiedFarmers = farmerData.filter(f => f.modified);
      
      if (modifiedFarmers.length === 0) {
        toast.info(t("no_changes_to_save", "No changes to save"));
        return;
      }

      let successCount = 0;
      let errorCount = 0;

      for (const farmer of modifiedFarmers) {
        try {
          // The figures (bonus = litres x rate; it used to send the per-litre rate as the amount)
          const figures = billSaveFigures(farmer);
          const bonusAmount = figures.bonus_amount;
          const fixedAmount = figures.fixed_amount;

          const billData = {
            farmer_id: farmer.farmer_id,
            dairy_id: parseInt(vlcName),
            period_start: format(startDate, "yyyy-MM-dd"),
            period_end: format(endDate, "yyyy-MM-dd"),
            ...figures,
          };

          await deductionApi.updateFarmerBillWeb(billData);
          
          // Create bonus/fixed deduction log
          if (bonusAmount > 0 || fixedAmount > 0) {
            try {
              const logData = {
                farmer_id: farmer.farmer_id,
                dairy_id: parseInt(vlcName),
                bonus_deduction: bonusAmount,
                fixed_deduction: fixedAmount,
                start_date: format(startDate, "yyyy-MM-dd"),
                end_date: format(endDate, "yyyy-MM-dd")
              };
              await bonusApi.createBonusDeductionLog(logData);
            } catch (logError) {
              console.error(`❌ [BONUS LOG ERROR] Farmer ${farmer.farmer_id}:`, logError);
            }
          }
          
          successCount++;
        } catch (error) {
          console.error(`❌ [API ERROR] updateFarmerBillWeb - Farmer ${farmer.farmer_id}:`, error);
          errorCount++;
        }
      }

      if (successCount > 0) {
        toast.success(t("successfully_updated", "Successfully updated ") + successCount + t("farmer_bills", " farmer bill(s)"));
        fetchDeductions();
      }
      if (errorCount > 0) {
        toast.error(t("failed_to_update", "Failed to update ") + errorCount + t("farmer_bills", " farmer bill(s)"));
      }
    } catch (error: any) {
      console.error('❌ [API ERROR] handleSave:', error);
      toast.error(error?.response?.data?.message || t("failed_to_update_deductions", "Failed to update deductions"));
    }
  };

  const filteredData = farmerData.filter((farmer) =>
    farmer.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  // Pagination logic
  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = startIndex + itemsPerPage;
  const paginatedData = filteredData.slice(startIndex, endIndex);

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-indigo-50 via-slate-50 to-white p-2 md:p-4">
      <div className="max-w-7xl mx-auto space-y-4">
        {/* Header */}
        <div className="flex flex-col items-start text-left gap-1.5 animate-in fade-in slide-in-from-top-4 duration-700">
          <h1 className="text-xl font-extrabold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-slate-900 to-slate-600">
            {t("farmer_deduction", "Farmer Deduction")}
          </h1>
          <p className="text-sm font-medium text-slate-500">
            {t("manage_auto_deductions_for_farmers", "Manage auto-deductions for farmers per billing cycle efficiently.")}
          </p>
        </div>

        {/* Top Filter Card */}
        <Card className="bg-white/70 backdrop-blur-xl border-white/50 shadow-[0_8px_30px_rgb(0,0,0,0.04)] overflow-visible transition-all hover:shadow-[0_8px_30px_rgb(0,0,0,0.08)] rounded-2xl py-0 gap-0">
          <CardHeader className="px-4 py-3 !pb-3 border-b border-slate-100/50 bg-white/50">
            <div className="flex items-center justify-between">
              <CardTitle className="text-lg font-semibold text-slate-800 flex items-center gap-2">
                <Receipt className="w-5 h-5 text-indigo-500" />
                {t("filter_configuration", "Filter & Configuration")}
              </CardTitle>
              <div className="flex items-center gap-3">
                {farmerData.length > 0 && (
                  <div className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shadow-sm border ${
                    isBillFinalized 
                      ? 'bg-gray-100 text-gray-700 border-gray-200' 
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  }`}>
                    {isBillFinalized ? '🔒 ' + t("bills_finalized", "Bills Finalized") : '✅ ' + t("bills_not_finalized", "Bills Not Finalized")}
                  </div>
                )}
                
                <Dialog open={priorityOpen} onOpenChange={setPriorityOpen}>
                  <DialogTrigger asChild>
                    <Button variant="outline" className="h-8 px-3 text-xs flex items-center gap-2 border-gray-200 shadow-sm">
                      <Settings className="h-3.5 w-3.5" />
                      {t("priority", "Priority")}
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="bg-white">
                    <DialogHeader>
                      <DialogTitle>{t("set_deduction_priority", "Set Deduction Priority")}</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-2 mt-4">
                      {priority.map((item, index) => (
                        <div 
                          key={item} 
                          draggable
                          onDragStart={(e) => handleDragStart(e, index)}
                          onDragOver={handleDragOver}
                          onDrop={(e) => handleDrop(e, index)}
                          className="flex items-center justify-between p-3 bg-gray-50 rounded cursor-move hover:bg-gray-100 transition-colors"
                        >
                          <div className="flex items-center gap-2">
                            <GripVertical className="h-4 w-4 text-gray-400" />
                            <span className="capitalize">{priorityLabel(item)}</span>
                          </div>
                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={index === 0}
                              onClick={() => movePriority(index, 'up')}
                            >
                              <ArrowUp className="h-4 w-4" />
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={index === priority.length - 1}
                              onClick={() => movePriority(index, 'down')}
                            >
                              <ArrowDown className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </DialogContent>
                </Dialog>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 items-end">
              <div className="space-y-1.5 group lg:col-span-1">
                <Label className="text-sm font-medium text-gray-700">{t("select_vlc", "Select VLC")}</Label>
                <VLCDropdown
                  branches={branches}
                  value={vlcName}
                  onChange={setVlcName}
                  valueKey="branch_id"
                  placeholder={t("select_vlc", "Select VLC")}
                />
              </div>

              <div className="space-y-1.5 group lg:col-span-1">
                <Label className="text-sm font-medium text-gray-700">{t("start_date", "Start Date")}</Label>
                <Input
                  type="date"
                  value={startDate ? format(startDate, "yyyy-MM-dd") : ""}
                  onChange={(e) => {
                    const newDateStr = e.target.value;
                    if (newDateStr) {
                      handleStartDateChange(new Date(newDateStr));
                    }
                  }}
                  className="w-full h-10 border-gray-200"
                />
              </div>

              <div className="space-y-1.5 group lg:col-span-1">
                <Label className="text-sm font-medium text-gray-700">{t("end_date", "End Date")}</Label>
                <Input
                  type="date"
                  value={endDate ? format(endDate, "yyyy-MM-dd") : ""}
                  disabled
                  className="w-full h-10 border-gray-200 bg-gray-50 cursor-not-allowed text-gray-500"
                />
              </div>
              
              <div className="space-y-1.5 group lg:col-span-1">
                <Label className="text-sm font-medium text-gray-700">{t("search", "Search")}</Label>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4" />
                  <Input
                    placeholder={t("search_farmers", "Search farmers...")}
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="pl-9 h-10 border-gray-200 w-full"
                  />
                </div>
              </div>

              <div className="space-y-1.5 group lg:col-span-1">
                <Button
                  onClick={fetchDeductions}
                  disabled={fetchLoading}
                  className="w-full bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white shadow-md hover:shadow-indigo-500/20 transition-all active:scale-[0.98] h-10"
                >
                  {fetchLoading ? (
                    <div className="flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>{t("fetching", "Fetching...")}</span>
                    </div>
                  ) : (
                    t("fetch_data", "Fetch Data")
                  )}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Summary Cards */}
        <SummaryCards 
          className="p-4 w-[75%]"
          data={{
            totalBillAmount: farmerData.reduce((sum, farmer) => sum + farmer.billAmount, 0),
            totalDeductions: farmerData.reduce((sum, farmer) =>
              sum + chargesOf(farmer).total +
              DEBT_HEADS.reduce((owed, head) => owed + num(farmer[HEAD_FIELDS[head].owed]), 0), 0),
            totalFinalAmount: farmerData.reduce((sum, farmer) => sum + finalAmountOf(farmer), 0),
            remainingBalance: farmerData.reduce((sum, farmer) => sum + farmer.previousRemaining, 0)
          }}
        />

        {/* Save Button */}
        {farmerData.length > 0 && (
          <div className="animate-in slide-in-from-bottom-4 fade-in duration-500 space-y-4">
            {/* Action Buttons */}
            <div className="flex justify-end gap-3 items-center px-2">
              <Dialog open={previousRemainingOpen} onOpenChange={setPreviousRemainingOpen}>
                <DialogTrigger asChild>
                  <Button variant="outline" className="h-10 px-5 border-gray-200 shadow-sm font-medium text-slate-700 hover:text-slate-900">
                    {t("previous_remaining", "Previous Remaining")}
                  </Button>
                </DialogTrigger>
                <DialogContent className="bg-white max-w-4xl max-h-[80vh] overflow-y-auto rounded-2xl">
                  <DialogHeader>
                    <DialogTitle className="text-xl font-bold">{t("previous_remaining_balances", "Previous Remaining Balances")}</DialogTitle>
                  </DialogHeader>
                  <div className="mt-4">
                    <Table>
                      <TableHeader className="bg-gray-50/80">
                        <TableRow>
                          <TableHead className="font-semibold text-slate-700">{t("farmer_name", "Farmer Name")}</TableHead>
                          <TableHead className="font-semibold text-slate-700">{t("advance", "Advance")}</TableHead>
                          <TableHead className="font-semibold text-slate-700">{t("cattle_feed", "Cattle Feed")}</TableHead>
                          <TableHead className="font-semibold text-slate-700">{t("other_1", "Other 1")}</TableHead>
                          <TableHead className="font-semibold text-slate-700">{t("other_2", "Other 2")}</TableHead>
                          {previousNewHeads().map((head) => (
                            <TableHead key={head} className="font-semibold text-slate-700">{newHeadLabel(head)}</TableHead>
                          ))}
                          <TableHead className="font-semibold text-slate-700 text-right">{t("total", "Total")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {farmerData.filter(f => f.previousRemaining > 0).map((farmer) => (
                          <TableRow key={farmer.farmer_id} className="hover:bg-gray-50/50">
                            <TableCell className="font-medium text-slate-800">{farmer.name}</TableCell>
                            <TableCell className="text-rose-600 font-medium">
                              {farmer.previousBillDetails?.advance > 0 ? `₹${farmer.previousBillDetails.advance.toFixed(2)}` : '-'}
                            </TableCell>
                            <TableCell className="text-rose-600 font-medium">
                              {farmer.previousBillDetails?.cattleFeed > 0 ? `₹${farmer.previousBillDetails.cattleFeed.toFixed(2)}` : '-'}
                            </TableCell>
                            <TableCell className="text-rose-600 font-medium">
                              {farmer.previousBillDetails?.other1 > 0 ? `₹${farmer.previousBillDetails.other1.toFixed(2)}` : '-'}
                            </TableCell>
                            <TableCell className="text-rose-600 font-medium">
                              {farmer.previousBillDetails?.other2 > 0 ? `₹${farmer.previousBillDetails.other2.toFixed(2)}` : '-'}
                            </TableCell>
                            {previousNewHeads().map((head) => (
                              <TableCell key={head} className="text-rose-600 font-medium">
                                {num(farmer.previousBillDetails?.[head]) > 0 ? `₹${num(farmer.previousBillDetails[head]).toFixed(2)}` : '-'}
                              </TableCell>
                            ))}
                            <TableCell className="font-bold text-rose-600 text-right">
                              ₹{farmer.previousRemaining.toFixed(2)}
                            </TableCell>
                          </TableRow>
                        ))}
                        {farmerData.filter(f => f.previousRemaining > 0).length === 0 && (
                          <TableRow>
                            <TableCell colSpan={6 + previousNewHeads().length} className="text-center text-gray-500 py-8">
                              {t("no_previous_remaining_balances_found", "No previous remaining balances found")}
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </DialogContent>
              </Dialog>

              {shouldShowAdvance() && (
                <Button 
                  onClick={handleClearAdvanceDeductions}
                  variant="outline"
                  className="h-10 px-5 text-rose-600 border-rose-200 bg-rose-50 hover:bg-rose-100 hover:border-rose-300 font-medium shadow-sm transition-colors"
                  disabled={isBillFinalized}
                >
                  {t("clear_advance", "Clear Advance")}
                </Button>
              )}
              
              <Button 
                onClick={handleSave}
                className={`h-10 px-6 font-semibold shadow-md transition-all active:scale-[0.98] ${
                  isBillFinalized 
                    ? "bg-slate-300 text-slate-500 cursor-not-allowed shadow-none" 
                    : "bg-emerald-600 hover:bg-emerald-700 text-white hover:shadow-emerald-500/20"
                }`}
                disabled={isBillFinalized}
              >
                {isBillFinalized ? t("cannot_save_bills_finalized", "Cannot Save - Bills Finalized") : t("save_changes", "Save Changes")}
              </Button>
            </div>

            {/* Farmer Table */}
            <Card className="bg-white/70 backdrop-blur-xl border-white/50 shadow-[0_8px_30px_rgb(0,0,0,0.04)] overflow-hidden rounded-2xl py-0 gap-0">
          <div className="overflow-x-auto">
            <Table className="min-w-max">
              <TableHeader className="bg-gray-200">
                <TableRow className="border-b border-gray-200">
                  <TableHead className="font-semibold text-gray-700 px-2 py-2">
                    Farmer Name
                  </TableHead>
                  <TableHead className="font-semibold text-gray-700 px-2 py-2">
                    Qty (L)
                  </TableHead>
                  <TableHead className="font-semibold text-gray-700 px-2 py-2">
                    Bill Amount
                  </TableHead>
                  {shouldShowAdvance() && (
                    <>
                      <TableHead className="font-semibold text-gray-700 px-2 py-2">
                        Advance
                      </TableHead>
                      <TableHead className="font-semibold text-gray-700 px-2 py-2">
                        Adv Ded
                      </TableHead>
                    </>
                  )}
                  {shouldShowCattleFeed() && (
                    <>
                      <TableHead className="font-semibold text-gray-700 px-2 py-2">
                        CF Amt
                      </TableHead>
                      <TableHead className="font-semibold text-gray-700 px-2 py-2">
                        CF Ded
                      </TableHead>
                    </>
                  )}
                  {shouldShowOther1() && (
                    <>
                      <TableHead className="font-semibold text-gray-700 px-2 py-2">
                        O1 Amt
                      </TableHead>
                      <TableHead className="font-semibold text-gray-700 px-2 py-2">
                        O1 Ded
                      </TableHead>
                    </>
                  )}
                  {shouldShowOther2() && (
                    <>
                      <TableHead className="font-semibold text-gray-700 px-2 py-2">
                        O2 Amt
                      </TableHead>
                      <TableHead className="font-semibold text-gray-700 px-2 py-2">
                        O2 Ded
                      </TableHead>
                    </>
                  )}
                  {visibleNewHeads().map((head) => (
                    <TableHead key={`${head}-amt`} colSpan={2} className="font-semibold text-gray-700 px-2 py-2">
                      {newHeadLabel(head)} Amt / Ded
                    </TableHead>
                  ))}
                  <TableHead className="font-semibold text-gray-700 px-2 py-2">
                    Received
                  </TableHead>
                  {shouldShowTravelCommission() && (
                    <TableHead className="font-semibold text-gray-700 bg-orange-50 px-2 py-2">
                      Travel Comm
                    </TableHead>
                  )}
                    {shouldShowBonus() && (
                    <TableHead className="font-semibold text-gray-700 bg-red-50 px-2 py-2">
                      Bonus
                    </TableHead>
                  )}
                  {shouldShowFixed() && (
                    <TableHead className="font-semibold text-gray-700 bg-red-50 px-2 py-2">
                      Fixed
                    </TableHead>
                  )}
                  {shouldShowSeva() && (
                    <TableHead className="font-semibold text-gray-700 bg-red-50 px-2 py-2">
                      {headLabel(billHeads, "seva_shulak", i18n.language)}
                    </TableHead>
                  )}
                  <TableHead className="font-semibold text-gray-700 px-2 py-2">
                    Final Amount
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginatedData.map((farmer, index) => (
                  <TableRow
                    key={index}
                    className="border-b border-gray-100 hover:bg-gray-50"
                  >
                    <TableCell className="font-medium text-gray-900 px-2 py-2 text-xs">
                      {farmer.name}
                    </TableCell>
                    <TableCell className="text-gray-700 px-2 py-2 text-xs font-semibold">
                      {farmer.quantity?.toFixed(2) || '0.00'}
                    </TableCell>
                    <TableCell className="text-gray-700 px-2 py-2 text-xs">
                      ₹{farmer.billAmount.toFixed(2)}
                    </TableCell>
                    {shouldShowAdvance() && (
                      <>
                        <TableCell className="text-gray-700 px-2 py-2 text-xs">
                          ₹{farmer.advance.toFixed(2)}
                        </TableCell>
                        <TableCell className="px-2 py-2">
                          <Input
                            type="number"
                            value={farmer.advanceDeduction}
                            onChange={(e) => handleDeductionChange(farmer.farmer_id, 'advanceDeduction', e.target.value)}
                            className="w-20 h-8 text-red-600 text-xs"
                            disabled={isBillFinalized}
                          />
                        </TableCell>
                      </>
                    )}
                    {shouldShowCattleFeed() && (
                      <>
                        <TableCell className="text-gray-700 px-2 py-2 text-xs">
                          ₹{farmer.cattleFeedAmount.toFixed(2)}
                        </TableCell>
                        <TableCell className="px-2 py-2">
                          <Input
                            type="number"
                            value={farmer.cattleFeedDeduction}
                            onChange={(e) => handleDeductionChange(farmer.farmer_id, 'cattleFeedDeduction', e.target.value)}
                            className="w-20 h-8 text-red-600 text-xs"
                            disabled={isBillFinalized}
                          />
                        </TableCell>
                      </>
                    )}
                    {shouldShowOther1() && (
                      <>
                        <TableCell className="text-gray-700 px-2 py-2 text-xs">
                          ₹{farmer.other1Amount.toFixed(2)}
                        </TableCell>
                        <TableCell className="px-2 py-2">
                          <Input
                            type="number"
                            value={farmer.other1Deduction}
                            onChange={(e) => handleDeductionChange(farmer.farmer_id, 'other1Deduction', e.target.value)}
                            className="w-20 h-8 text-red-600 text-xs"
                            disabled={isBillFinalized}
                          />
                        </TableCell>
                      </>
                    )}
                    {shouldShowOther2() && (
                      <>
                        <TableCell className="text-gray-700 px-2 py-2 text-xs">
                          ₹{farmer.other2Amount.toFixed(2)}
                        </TableCell>
                        <TableCell className="px-2 py-2">
                          <Input
                            type="number"
                            value={farmer.other2Deduction}
                            onChange={(e) => handleDeductionChange(farmer.farmer_id, 'other2Deduction', e.target.value)}
                            className="w-20 h-8 text-red-600 text-xs"
                            disabled={isBillFinalized}
                          />
                        </TableCell>
                      </>
                    )}
                    {visibleNewHeads().map((head) => {
                      const f = HEAD_FIELDS[head];
                      return (
                        <Fragment key={head}>
                          <TableCell className="text-gray-700 px-2 py-2 text-xs">
                            ₹{num(farmer[f.owed]).toFixed(2)}
                          </TableCell>
                          <TableCell className="px-2 py-2">
                            <Input
                              type="number"
                              value={num(farmer[f.deduction])}
                              onChange={(e) => handleDeductionChange(farmer.farmer_id, f.deduction, e.target.value)}
                              className="w-20 h-8 text-red-600 text-xs"
                              disabled={isBillFinalized}
                            />
                          </TableCell>
                        </Fragment>
                      );
                    })}
                    <TableCell className="text-green-600 px-2 py-2 text-xs">
                      ₹{farmer.receivedAmount.toFixed(2)}
                    </TableCell>
                    {shouldShowTravelCommission() && (
                      <TableCell className="text-orange-600 bg-orange-50 px-2 py-2 text-xs">
                        {(farmer.travelCommissionAmount || 0) > 0
                          ? `₹${(farmer.travelCommissionAmount as number).toFixed(2)}`
                          : '-'}
                      </TableCell>
                    )}
                    {shouldShowBonus() && (
                      <TableCell className="text-red-600 bg-red-50 px-2 py-2 text-xs">
                        {farmer.bonusAmount > 0 ? (
                          <div>
                            <div className="font-medium">₹{farmer.bonusAmount.toFixed(2)}</div>
                            {farmer.bonusRate > 0 && (
                              <div className="text-[10px] text-gray-500">
                                @₹{farmer.bonusRate.toFixed(2)}/L
                              </div>
                            )}
                          </div>
                        ) : '-'}
                      </TableCell>
                    )}
                    {shouldShowFixed() && (
                      <TableCell className="text-red-600 bg-red-50 px-2 py-2 text-xs">
                        {farmer.fixedAmount > 0 ? `₹${farmer.fixedAmount.toFixed(2)}` : '-'}
                      </TableCell>
                    )}
                    {shouldShowSeva() && (
                      <TableCell className="text-red-600 bg-red-50 px-2 py-2 text-xs">
                        {num(farmer.sevaShulakAmount) > 0 ? `₹${num(farmer.sevaShulakAmount).toFixed(2)}` : '-'}
                      </TableCell>
                    )}
                    <TableCell className="text-green-600 font-semibold px-2 py-2 text-xs">
                      ₹{finalAmountOf(farmer).toFixed(2)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>

        {/* Pagination */}
        {filteredData.length > 10 && (
          <Pagination
            currentPage={currentPage}
            setCurrentPage={setCurrentPage}
            itemsPerPage={itemsPerPage}
            setItemsPerPage={setItemsPerPage}
            totalItems={filteredData.length}
          />
        )}
          </div>
        )}
      </div>
    </div>
  );
};

export default FarmerDeduction;
