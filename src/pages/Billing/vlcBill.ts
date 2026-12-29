import { format } from "date-fns";
import { billApi } from "@/services/billApi";
import { deductionApi } from "@/services/deductionApi";
import { bonusApi } from "@/services/bonusApi";
import { vlcCommissionApi } from "@/services/vlcCommissionApi";
import { buildCommissionLookup, travelCommissionOnBill } from "@/utils/travelCommission";
import { normalizeFarmerId } from "@/utils/farmerIdUtils";
import {
  DEBT_HEADS,
  NEW_DEBT_HEADS,
  parseBillHeadConfig,
  rememberBillHeadConfig,
  bonusEntryForBill,
  billCharges,
  netPayableOf,
  round2,
  type BillHeadConfig,
  type DebtHead,
} from "@/utils/billHeads";
import { allocateByPriority, type DebtAmounts } from "@/utils/billAllocation";

// One VLC's bill for one period, as Generate Bill fetches, shows and saves it.

/**
 * The fields a farmer row uses for each debt head. The four built-in heads keep the
 * names this page always used; the three new ones follow the same pattern.
 *   owed           what the farmer owes on it this bill (previous remaining + taken - received)
 *   deduction      what this bill deducts
 *   billRemaining  the saved bill's remaining
 *   display        remaining after this bill, shown and saved
 *   received       repaid during the cycle
 *   summary        its key in the bill summary's deductions / received
 */
export interface HeadFields {
  owed: string;
  deduction: string;
  billRemaining: string;
  display: string;
  received: string;
  summary: string;
}

export const HEAD_FIELDS: Record<DebtHead, HeadFields> = {
  advance: { owed: "advance", deduction: "advanceDeduction", billRemaining: "advance_remaining", display: "advance_remaining_display", received: "receivedAdvance", summary: "advance" },
  cattlefeed: { owed: "cattleFeedAmount", deduction: "cattleFeedDeduction", billRemaining: "cattlefeed_remaining", display: "cattlefeed_remaining_display", received: "receivedCattleFeed", summary: "cattle_feed" },
  other1: { owed: "other1Amount", deduction: "other1Deduction", billRemaining: "other1_remaining", display: "other1_remaining_display", received: "receivedOther1", summary: "other1" },
  other2: { owed: "other2Amount", deduction: "other2Deduction", billRemaining: "other2_remaining", display: "other2_remaining_display", received: "receivedOther2", summary: "other2" },
  other3: { owed: "other3Amount", deduction: "other3Deduction", billRemaining: "other3_remaining", display: "other3_remaining_display", received: "receivedOther3", summary: "other3" },
  awshad: { owed: "awshadAmount", deduction: "awshadDeduction", billRemaining: "awshad_remaining", display: "awshad_remaining_display", received: "receivedAwshad", summary: "awshad" },
  pashu_vima: { owed: "pashuVimaAmount", deduction: "pashuVimaDeduction", billRemaining: "pashu_vima_remaining", display: "pashu_vima_remaining_display", received: "receivedPashuVima", summary: "pashu_vima" },
};

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** The charges a saved bill recorded (bonus_amount / fixed_amount / seva_shulak_amount), or null for older bills. */
const storedCharges = (bill: any) => {
  const has = (c: string) => bill?.[c] !== undefined && bill?.[c] !== null && bill?.[c] !== "";
  if (!has("bonus_amount") && !has("fixed_amount") && !has("seva_shulak_amount")) return null;
  return { bonus: num(bill.bonus_amount), fixed: num(bill.fixed_amount), seva_shulak: num(bill.seva_shulak_amount) };
};

export interface BillPeriod {
  from: Date;
  to: Date;
}

const ymd = (date: Date) => format(date, "yyyy-MM-dd");

// The bill cycle (10 days, 15 days or a month, per the VLC's `days`) that holds the date.
export const billCycleOf = (dateStr: string, cycleDays: number): BillPeriod => {
  const [year, month, day] = dateStr.split('-').map(Number);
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
  } else if (cycleDays >= 28) { // Handle 30, 31, or month-end cycles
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

// The cycle before the one starting on `currentStartDate`, or null when that is not a cycle start.
export const previousBillCycle = (currentStartDate: Date, cycleDays: number): BillPeriod | null => {
  const [year, month, day] = ymd(currentStartDate).split('-').map(Number);

  let prevStartDay: number, prevEndDay: number;
  let prevMonth = month;
  let prevYear = year;

  if (cycleDays === 15) {
    if (day === 1) {
      // If current is 1st-15th, previous is 16th to end of previous month
      prevMonth = month === 1 ? 12 : month - 1;
      prevYear = month === 1 ? year - 1 : year;
      prevStartDay = 16;
      prevEndDay = new Date(prevYear, prevMonth, 0).getDate();
    } else if (day === 16) {
      // If current is 16th to end, previous is 1st to 15th
      prevStartDay = 1;
      prevEndDay = 15;
    } else {
      return null;
    }
  } else if (cycleDays >= 28) {
    // Monthly cycle. If current is 1st, previous is 1st to end of previous month
    if (day === 1) {
      prevMonth = month === 1 ? 12 : month - 1;
      prevYear = month === 1 ? year - 1 : year;
      prevStartDay = 1;
      prevEndDay = new Date(prevYear, prevMonth, 0).getDate();
    } else {
      return null;
    }
  } else {
    // Default 10-day cycle
    if (day === 1) {
      // If current cycle starts on 1st, previous is 21st to last day of previous month
      prevMonth = month === 1 ? 12 : month - 1;
      prevYear = month === 1 ? year - 1 : year;
      prevStartDay = 21;
      prevEndDay = new Date(prevYear, prevMonth, 0).getDate();
    } else if (day === 11) {
      // If current cycle starts on 11th, previous is 1st to 10th
      prevStartDay = 1;
      prevEndDay = 10;
    } else if (day === 21) {
      // If current cycle starts on 21st, previous is 11th to 20th
      prevStartDay = 11;
      prevEndDay = 20;
    } else {
      return null;
    }
  }

  return {
    from: new Date(prevYear, prevMonth - 1, prevStartDay),
    to: new Date(prevYear, prevMonth - 1, prevEndDay)
  };
};

// Repayments taken on the Payment screen reduce what a farmer still owes, including debt
// carried forward from earlier bills. Expects the debts to already hold that carry-forward.
export const applyReceivedToDebts = (farmer: any) => {
  for (const head of DEBT_HEADS) {
    const f = HEAD_FIELDS[head];
    farmer[f.owed] = Math.max(0, num(farmer[f.owed]) - num(farmer[f.received]));
  }
};

// A saved, unfinalized bill may have been saved before a repayment came in.
export const savedDeductionAfterReceived = (saved: number, owed: number, received: number) =>
  received > 0 ? Math.min(saved, owed) : saved;

// The farmers' bill rows for the period, and whether its bills are already finalized.
export const loadVlcBill = async (dairyId: number, startDate: Date, endDate: Date) => {
  const { data } = await deductionApi.getAllFarmersBalance(dairyId, ymd(startDate), ymd(endDate));

  // The VLC's bill heads (Other3 / Awshad / Pashu Vima / Seva Shulak) and deduction order
  const billHeads: BillHeadConfig = rememberBillHeadConfig(dairyId, data?.bill_heads);

  // Process the nested data structure
  const farmerMap = new Map();

  (data.data || []).forEach((dateEntry: any) => {
    dateEntry.farmers.forEach((farmer: any) => {
      const farmerId = farmer.farmer_id;

      if (farmerMap.has(farmerId)) {
        const existing = farmerMap.get(farmerId);
        existing.milk_total += farmer.milk_total || 0;
        existing.quantity += farmer.quantity || 0;
        existing.cowQuantity += farmer.qty_breakup?.cow || 0;
        existing.buffaloQuantity += farmer.qty_breakup?.buffalo || 0;
        existing.advance += farmer.deductions?.advance || 0;
        existing.cattleFeedAmount += farmer.deductions?.cattle_feed || 0;
        existing.other1Amount += farmer.deductions?.other1 || 0;
        existing.other2Amount += farmer.deductions?.other2 || 0;
        existing.received_total += (farmer.total_received || 0) + (farmer.received?.cattle_feed || 0);
        existing.receivedAdvance += farmer.received?.advance || 0;
        existing.receivedCattleFeed += farmer.received?.cattle_feed || 0;
        existing.receivedOther1 += farmer.received?.other1 || 0;
        existing.receivedOther2 += farmer.received?.other2 || 0;
        for (const head of NEW_DEBT_HEADS) {
          const f = HEAD_FIELDS[head];
          existing[f.owed] += num(farmer.deductions?.[f.summary]);
          existing[f.received] += num(farmer.received?.[f.summary]);
        }
        if (!existing.sevaShulakInfo && farmer.seva_shulak_info) existing.sevaShulakInfo = farmer.seva_shulak_info;
        if (!existing.from_bills && farmer.from_bills) existing.from_bills = farmer.from_bills;
      } else {
        farmerMap.set(farmerId, {
          farmer_id: farmerId,
          name: farmer.farmer_name || `Farmer ${farmerId}`,
          milk_total: farmer.milk_total || 0,
          quantity: farmer.quantity || 0,
          cowQuantity: farmer.qty_breakup?.cow || 0,
          buffaloQuantity: farmer.qty_breakup?.buffalo || 0,
          travelCommissionAmount: 0,
          advance: (farmer.deductions?.advance || 0) + parseFloat(farmer.previous_bill?.advance_remaining || 0),
          advanceDeduction: 0,
          cattleFeedAmount: (farmer.deductions?.cattle_feed || 0) + parseFloat(farmer.previous_bill?.cattlefeed_remaining || 0),
          cattleFeedDeduction: 0,
          other1Amount: (farmer.deductions?.other1 || 0) + parseFloat(farmer.previous_bill?.other1_remaining || 0),
          other1Deduction: 0,
          other2Amount: (farmer.deductions?.other2 || 0) + parseFloat(farmer.previous_bill?.other2_remaining || 0),
          other2Deduction: 0,
          received_total: (farmer.total_received || 0) + (farmer.received?.cattle_feed || 0),
          receivedAdvance: farmer.received?.advance || 0,
          receivedCattleFeed: farmer.received?.cattle_feed || 0,
          receivedOther1: farmer.received?.other1 || 0,
          receivedOther2: farmer.received?.other2 || 0,
          net_payable: farmer.net_payable || 0,
          hasBill: false,
          from_bills: farmer.from_bills || null,
          bonusAmount: 0,
          fixedAmount: 0,
          bonusRate: 0,
          effectiveFrom: null,
          advance_remaining: 0,
          cattlefeed_remaining: 0,
          other1_remaining: 0,
          other2_remaining: 0,
          // Other3 / Awshad / Pashu Vima: owed = this cycle's + the previous bill's remaining
          ...Object.fromEntries(NEW_DEBT_HEADS.flatMap((head) => {
            const f = HEAD_FIELDS[head];
            return [
              [f.owed, num(farmer.deductions?.[f.summary]) + num(farmer.previous_bill?.[`${head}_remaining`])],
              [f.deduction, 0],
              [f.received, num(farmer.received?.[f.summary])],
              [f.billRemaining, 0],
            ];
          })),
          sevaShulakInfo: farmer.seva_shulak_info || null,
          sevaShulakAmount: 0,
          chargeOverflow: 0,
        });
      }
    });
  });

  const processedData = Array.from(farmerMap.values());
  let isBillFinalized = false;

  // Fetch bonus/fixed deductions
  const bonusResponse = await bonusApi.getBonusDeductions({
    dairy_id: dairyId,
    start_date: ymd(startDate),
    end_date: ymd(endDate),
  });

  // The bill uses the farmer's newest bonus entry (highest id) whose effective_from is
  // on or before the bill's last day -- the same rule as the app and the server.
  const bonusEntries: any[] = bonusResponse.data.data || [];

  // Fetch bill details like FarmerDeduction page
  if (processedData.length > 0) {
    const farmerIds = processedData.map(f => f.farmer_id);
    const billDetailsResponse = await deductionApi.getBillDetailsByFarmers(dairyId, farmerIds, ymd(startDate), ymd(endDate));

    // Check if bills are finalized from EITHER source (same logic as FarmerDeduction)
    const billDetailsMap = new Map(
      (billDetailsResponse.data.data || []).map((detail: any) => [
        detail.farmer_id,
        detail
      ])
    );

    // Check if ANY farmer has finalized bills from EITHER source
    isBillFinalized = processedData.some(farmer => {
      // Source 1: Check from_bills for finalized status
      if (farmer.from_bills && farmer.from_bills.is_finalized === 1) return true;

      // Source 2: Check if farmer has finalized bills from detailed API data
      const billDetail = billDetailsMap.get(farmer.farmer_id) as any;
      return !!billDetail && billDetail.is_finalized === 1;
    });

    processedData.forEach(farmer => {
      const billDetail = billDetailsMap.get(farmer.farmer_id) as any;

      // A finalized bill stays as it was issued
      const isFarmerFinalized = farmer.from_bills?.is_finalized === 1 || billDetail?.is_finalized === 1;
      if (!isFarmerFinalized) applyReceivedToDebts(farmer);

      if (billDetail) {
        const advTotal = parseFloat(billDetail.advance_total || 0);
        const advRemaining = parseFloat(billDetail.advance_remaining || 0);
        const cfTotal = parseFloat(billDetail.cattlefeed_total || 0);
        const cfRemaining = parseFloat(billDetail.cattlefeed_remaining || 0);
        const o1Total = parseFloat(billDetail.other1_total || 0);
        const o1Remaining = parseFloat(billDetail.other1_remaining || 0);
        const o2Total = parseFloat(billDetail.other2_total || 0);
        const o2Remaining = parseFloat(billDetail.other2_remaining || 0);

        farmer.advance_remaining = advRemaining;
        farmer.cattlefeed_remaining = cfRemaining;
        farmer.other1_remaining = o1Remaining;
        farmer.other2_remaining = o2Remaining;

        // Other3 / Awshad / Pashu Vima on the saved bill
        const newTotals: Record<string, number> = {};
        for (const head of NEW_DEBT_HEADS) {
          newTotals[head] = num(billDetail[`${head}_total`]);
          farmer[HEAD_FIELDS[head].billRemaining] = num(billDetail[`${head}_remaining`]);
        }
        const newHeadOnBill = NEW_DEBT_HEADS.some((h) => newTotals[h] > 0 || farmer[HEAD_FIELDS[h].billRemaining] > 0);

        const hasData = advTotal > 0 || advRemaining > 0 || cfTotal > 0 || cfRemaining > 0 ||
                       o1Total > 0 || o1Remaining > 0 || o2Total > 0 || o2Remaining > 0 || newHeadOnBill;

        if (hasData) {
          // Keep aggregated *Amount fields — they include new deductions added after the last save.
          // Only pull the deduction amounts from the saved bill.
          farmer.advanceDeduction = isFarmerFinalized ? advTotal : savedDeductionAfterReceived(advTotal, farmer.advance, farmer.receivedAdvance);
          farmer.cattleFeedDeduction = isFarmerFinalized ? cfTotal : savedDeductionAfterReceived(cfTotal, farmer.cattleFeedAmount, farmer.receivedCattleFeed);
          farmer.other1Deduction = isFarmerFinalized ? o1Total : savedDeductionAfterReceived(o1Total, farmer.other1Amount, farmer.receivedOther1);
          farmer.other2Deduction = isFarmerFinalized ? o2Total : savedDeductionAfterReceived(o2Total, farmer.other2Amount, farmer.receivedOther2);
          for (const head of NEW_DEBT_HEADS) {
            const f = HEAD_FIELDS[head];
            farmer[f.deduction] = isFarmerFinalized ? newTotals[head] : savedDeductionAfterReceived(newTotals[head], farmer[f.owed], farmer[f.received]);
          }
          farmer.hasBill = true;
        }
        farmer.savedCharges = storedCharges(billDetail);
      }

      // Bonus / fixed from the farmer's newest entry in effect by the bill's last day
      const bonusEntry = bonusEntryForBill(bonusEntries, farmer.farmer_id, ymd(endDate));
      farmer.bonusRate = bonusEntry ? num(bonusEntry.bonus_deduction) : 0;
      farmer.bonusFixedRate = bonusEntry ? num(bonusEntry.fixed_deduction) : 0;
      farmer.effectiveFrom = bonusEntry?.effective_from ?? null;
    });
  }

  // Fetch travel commissions (shared rule: utils/travelCommission)
  if (processedData.length > 0) {
    try {
      const commResponse = await vlcCommissionApi.getByVlcc(dairyId.toString());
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

  const farmers = processedData.map((farmer) => computeFarmerBill(farmer, billHeads, isBillFinalized));

  return { farmers, isBillFinalized, billHeads };
};

/**
 * One farmer's bill from the row loadVlcBill built: the charges first (bonus per
 * litre, fixed and Seva Shulak -- none without milk), then the debts in the VLC's
 * priority order out of what milk + travel commission leaves. Net payable never
 * goes below 0; charges the milk could not cover go into advance remaining.
 * A finalized bill shows what it was saved with.
 */
export const computeFarmerBill = (farmer: any, billHeads: BillHeadConfig | null, isBillFinalized: boolean) => {
  const config = billHeads || parseBillHeadConfig(null);
  const travel = num(farmer.travelCommissionAmount);
  const milk = num(farmer.milk_total);
  const finalized = isBillFinalized && farmer.hasBill;

  // A finalized bill prints the charges it recorded; anything else works them out now.
  const stored = finalized ? (farmer.savedCharges || storedCharges(farmer.from_bills)) : null;
  const charges = stored
    ? {
        bonus: stored.bonus,
        fixed: stored.fixed,
        seva_shulak: stored.seva_shulak,
        total: round2(stored.bonus + stored.fixed + stored.seva_shulak),
        overflow: round2(Math.max(0, stored.bonus + stored.fixed + stored.seva_shulak - (milk + travel))),
        availableForDebts: round2(Math.max(0, milk + travel - stored.bonus - stored.fixed - stored.seva_shulak)),
      }
    : billCharges({
        milkTotal: milk,
        litres: num(farmer.quantity),
        bonusRate: farmer.bonusRate,
        fixedAmount: farmer.bonusFixedRate,
        sevaShulak: farmer.sevaShulakInfo?.amount,
        travelCommission: travel,
      });

  const charged = {
    bonusAmount: charges.bonus,
    fixedAmount: charges.fixed,
    sevaShulakAmount: charges.seva_shulak,
    chargeOverflow: charges.overflow,
  };

  // If bills are finalized for this period, just display saved values
  if (finalized) {
    const displays: Record<string, number> = {};
    let deducted = 0;
    let totalRemaining = 0;
    for (const head of DEBT_HEADS) {
      const f = HEAD_FIELDS[head];
      displays[f.display] = num(farmer[f.billRemaining]);
      deducted += num(farmer[f.deduction]);
      totalRemaining += displays[f.display];
    }
    const netPayableBeforeBonusFixed = round2(milk - deducted);
    return {
      ...farmer,
      ...charged,
      ...displays,
      totalRemaining: round2(totalRemaining),
      netPayableBeforeBonusFixed,
      finalAmount: netPayableOf(milk, travel, charges.total, deducted),
    };
  }

  // Original deduction amounts
  // If hasBill is true, use *Deduction fields (current bill totals)
  // If hasBill is false, use *Amount fields (current period balance)
  const original: DebtAmounts = {};
  for (const head of DEBT_HEADS) {
    const f = HEAD_FIELDS[head];
    original[head] = farmer.hasBill ? num(farmer[f.deduction]) : num(farmer[f.owed]);
  }

  // Share out what is left after the charges, in the VLC's order
  const final = allocateByPriority(original, charges.availableForDebts, config.priority);

  const out: Record<string, number> = {};
  let deducted = 0;
  let totalRemaining = 0;
  for (const head of DEBT_HEADS) {
    const f = HEAD_FIELDS[head];
    const finalAmount = num(final[head]);
    const currentRemaining = num(original[head]) - finalAmount;
    // If hasBill = true: what the saved bill left over (owed - its deduction) + what this pass
    // could not deduct. If hasBill = false: previous remaining is already inside the owed amount.
    const remaining = farmer.hasBill
      ? num(farmer[f.owed]) - num(farmer[f.deduction]) + currentRemaining
      : num(farmer[f.billRemaining]) + currentRemaining;
    out[f.deduction] = finalAmount;
    out[f.display] = round2(remaining + (head === "advance" ? charges.overflow : 0));
    deducted += finalAmount;
    totalRemaining += out[f.display];
  }

  const netPayableBeforeBonusFixed = round2(milk - deducted);

  return {
    ...farmer,
    ...charged,
    ...out,
    totalRemaining: round2(totalRemaining),
    netPayableBeforeBonusFixed,
    // milk + travel commission - charges - debts, never below 0
    finalAmount: netPayableOf(milk, travel, charges.total, deducted),
  };
};

// Bills must go out cycle by cycle: false while the previous cycle has collection but no bills.
export const isPreviousCycleBilled = async (dairyId: number, startDate: Date, cycleDays: number) => {
  const previousCycle = previousBillCycle(startDate, cycleDays);
  if (!previousCycle) return true;

  try {
    const { data } = await deductionApi.getAllFarmersBalance(dairyId, ymd(previousCycle.from), ymd(previousCycle.to));

    // If no data or no farmers exist, allow generation (new customer)
    if (!data.data || data.data.length === 0) return true;

    // Get all farmer IDs from previous cycle
    const farmerIds: string[] = [];
    data.data.forEach((dateEntry: any) => {
      dateEntry.farmers?.forEach((farmer: any) => {
        if (!farmerIds.includes(farmer.farmer_id)) {
          farmerIds.push(farmer.farmer_id);
        }
      });
    });

    if (farmerIds.length === 0) return true;

    // Check if bills exist for previous cycle using bill details API
    const billDetailsResponse = await deductionApi.getBillDetailsByFarmers(dairyId, farmerIds, ymd(previousCycle.from), ymd(previousCycle.to));

    // If bill details exist, bills have been generated - allow next cycle
    return !!(billDetailsResponse.data.data && billDetailsResponse.data.data.length > 0);
  } catch (error) {
    console.error('Error checking previous bill cycle:', error);
    return true; // Allow generation if check fails
  }
};

// Saves and finalizes the period's bills for the farmers loaded by loadVlcBill.
export const generateVlcBill = async (dairyId: number, startDate: Date, endDate: Date, farmers: any[]) => {
  const records = farmers.map((farmer) => ({
    farmer_id: normalizeFarmerId(farmer.farmer_id),
    dairy_id: dairyId,
    period_start: ymd(startDate),
    period_end: ymd(endDate),
    milk_total: farmer.milk_total,
    advance_total: farmer.advanceDeduction,
    cattlefeed_total: farmer.cattleFeedDeduction,
    other1_total: farmer.other1Deduction,
    other2_total: farmer.other2Deduction,
    received_total: farmer.received_total || 0,
    bonus_deduction: farmer.bonusAmount || 0,
    fixed_deduction: farmer.fixedAmount || 0,
    // The charges as billed, so a reprint shows what was charged
    bonus_amount: farmer.bonusAmount || 0,
    fixed_amount: farmer.fixedAmount || 0,
    seva_shulak_amount: farmer.sevaShulakAmount || 0,
    travel_commission: farmer.travelCommissionAmount || 0,
    net_payable: farmer.finalAmount,
    advance_remaining: farmer.advance_remaining_display || 0,
    cattlefeed_remaining: farmer.cattlefeed_remaining_display || 0,
    other1_remaining: farmer.other1_remaining_display || 0,
    other2_remaining: farmer.other2_remaining_display || 0,
    // Other3 / Awshad / Pashu Vima
    ...Object.fromEntries(NEW_DEBT_HEADS.flatMap((head) => [
      [`${head}_total`, farmer[HEAD_FIELDS[head].deduction] || 0],
      [`${head}_remaining`, farmer[HEAD_FIELDS[head].display] || 0],
    ])),
    status: "GENERATED",
    is_finalized: 1,
  }));

  const response = await billApi.generateBills({ success: true, dairy_id: dairyId, records });
  const billIds = response.data?.billIds || response.data?.data?.billIds || [];

  if (billIds.length > 0) {
    await deductionApi.getFinalizedBills(billIds);
  }

  // Create bonus/fixed deduction logs for farmers with bonus/fixed > 0
  const bonusLogPromises = farmers
    .filter(farmer => (farmer.bonusAmount || 0) > 0 || (farmer.fixedAmount || 0) > 0)
    .map(farmer =>
      bonusApi.createBonusDeductionLog({
        dairy_id: dairyId,
        farmer_id: normalizeFarmerId(farmer.farmer_id),
        start_date: ymd(startDate),
        end_date: ymd(endDate),
        bonus_deduction: farmer.bonusAmount || 0,
        fixed_deduction: farmer.fixedAmount || 0,
      })
    );

  if (bonusLogPromises.length > 0) {
    await Promise.all(bonusLogPromises);
  }
};
