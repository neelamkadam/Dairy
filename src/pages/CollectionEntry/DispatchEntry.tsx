import { useState, useEffect, useMemo, useRef } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetFooter,
} from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { format, isValid } from "date-fns";
import { CustomDatePicker, CustomTimePicker } from "@/components/ui/datetime-inputs";
import {
  HelpCircle, Truck, Scale, Droplets, Banknote, Save, RefreshCcw,
  Loader2, IndianRupee, User, Car, Layers, MapPin, Plus, Minus,
  Clock, Beaker, Thermometer, Milk, AlertTriangle, Search,
  FileText, ClipboardList, Pencil, X
} from "lucide-react";
import { usePostApi, useGetApi, usePutApi } from "@/services/use-api";
import { toast } from "react-toastify";
import { useAppSelector } from "@/redux/store";
import { VLCDropdown } from "@/components/ui/vlc-dropdown";
import AxiosClient from "@/services/interceptor";
import { generateDispatchVoucherPDF } from "@/templates/DispatchVoucherTemplate";
import {
  calculateLiterFromWeight,
  calculateWeightFromLiter,
  calculateCLRFromFatAndSNF,
  calculateSNFFromFatAndCLR,
} from "@/utils/milkCalculations";

const ADULTERANTS = ["sugar", "salt", "urea", "maltose", "soda", "starch"] as const;
type Adulterant = typeof ADULTERANTS[number];

/** Every adulterant is reported either positive (found) or negative (absent).
 *  Absent is the default, so an untouched form reports all six as negative. */
type AdulterantResults = Record<Adulterant, boolean>;

const allNegative = (): AdulterantResults =>
  ADULTERANTS.reduce((acc, a) => ({ ...acc, [a]: false }), {} as AdulterantResults);

/**
 * Operators restricted to a single dairy on this page only. Keyed by the id the
 * login response returns as `userId` (stored as a string on userData.id).
 * Values match a branch's `username` (the dairy code) or its `branch_id`.
 */
const DISPATCH_VLC_RESTRICTIONS: Record<string, string[]> = {
  '3': ['500020'],
};

interface Destination {
  id?: number;
  code: string;
  name: string;
  address?: string;
  vlc?: string;
}

const emptyForm = () => ({
  vlcId: "",
  weight: "",
  avgFat: "",
  avgSnf: "",
  ratePerLiter: "",
  commissionPerLiter: "",
  totalAmount: "",
  driverName: "",
  vehicleNumber: "",
  compartment: "",
  destinationName: "",
  time: format(new Date(), "HH:mm"),
  liter: "",
  acidity: "",
  temperature: "",
  milkType: "Both",
  clr: "",
  sealsInput: "",   // comma-separated raw input
});

type DispatchForm = ReturnType<typeof emptyForm>;

/** Everything the form shows, so it can be set aside while an entry is edited. */
interface FormDraft {
  formData: DispatchForm;
  selectedDate: Date;
  adulterantResults: AdulterantResults;
  destCodeInput: string;
  destinations: Destination[];
}

const toField = (value: unknown) => (value === null || value === undefined ? "" : String(value));

const DispatchEntry = () => {
  const { t } = useTranslation();
  const { postData, isLoading } = usePostApi({
    path: "/web/collection/dispatch-entry"
  });

  const { putData, isLoading: isPutLoading } = usePutApi({
    path: "/web/collection/dispatch-entry"
  });

  const { branches } = useAppSelector((state) => state.branch);
  const { userData } = useAppSelector((state) => state.authData);

  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [formData, setFormData] = useState<DispatchForm>(emptyForm);

  // Parsed seals array derived from sealsInput
  const parsedSeals = formData.sealsInput
    ? formData.sealsInput.split(",").map((s) => s.trim()).filter(Boolean)
    : [];

  // Every adulterant carries a positive/negative result; "alteration" is simply
  // whether any of them came back positive.
  const [adulterantResults, setAdulterantResults] = useState<AdulterantResults>(allNegative);
  const alteration = ADULTERANTS.some((a) => adulterantResults[a]);

  const allowedVlcCodes = DISPATCH_VLC_RESTRICTIONS[String(userData?.id ?? '')];
  const availableBranches = useMemo(() => {
    const list = branches || [];
    if (!allowedVlcCodes) return list;
    return list.filter((b: any) =>
      allowedVlcCodes.includes(String(b.username)) ||
      allowedVlcCodes.includes(String(b.branch_id))
    );
  }, [branches, allowedVlcCodes]);

  // A restricted operator has nothing to choose between — preselect their dairy.
  useEffect(() => {
    if (!allowedVlcCodes || formData.vlcId || availableBranches.length !== 1) return;
    setFormData(prev => ({ ...prev, vlcId: String(availableBranches[0].username) }));
  }, [allowedVlcCodes, availableBranches, formData.vlcId]);

  // Destination drawer state
  const [destDrawerOpen, setDestDrawerOpen] = useState(false);
  const [destForm, setDestForm] = useState({ code: "", name: "", address: "" });
  const [destLoading, setDestLoading] = useState(false);
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [destFetchLoading, setDestFetchLoading] = useState(false);
  const [destCodeInput, setDestCodeInput] = useState("");

  // Editing an entry loads it into the main form, so every field can be changed
  // with the same calculations as a new entry. Whatever was being typed before
  // is set aside and comes back when the edit ends.
  const [editingEntry, setEditingEntry] = useState<any | null>(null);
  const editingIdRef = useRef<number | null>(null);
  const draftBeforeEdit = useRef<FormDraft | null>(null);
  const formCardRef = useRef<HTMLDivElement>(null);

  // Entries store the destination's name only. Find its code so the Dest Code
  // box shows it, as it did when the entry was made; the name alone is enough
  // to save, so a failed lookup changes nothing.
  const lookUpDestinationCode = async (vlc: string, name: string, entryId: number) => {
    try {
      const response = await AxiosClient.get(
        `/web/collection/dispatch-destination/count?vlc=${encodeURIComponent(vlc)}`
      );
      const list: Destination[] = Array.isArray(response?.data?.destinations) ? response.data.destinations : [];
      const match = list.find((d) => d.name === name);
      if (!match || editingIdRef.current !== entryId) return;
      // Leave it alone if the operator has already looked up another destination.
      setDestinations(prev => (prev.length === 1 && prev[0].name === name && !prev[0].code ? [match] : prev));
      setDestCodeInput(prev => (prev === "" ? match.code : prev));
    } catch {
      // keep the name without a code
    }
  };

  const handleEditOpen = (entry: any) => {
    // Only set the draft aside on the first edit: moving straight on to another
    // entry must not stash the one being edited as if it were the draft.
    if (!editingEntry) {
      draftBeforeEdit.current = { formData, selectedDate, adulterantResults, destCodeInput, destinations };
    }

    // The weight column holds the liter value (see handleSubmit), so the
    // kilogram figure is worked back out from the liters.
    const liter = toField(entry.liter ?? entry.weight);
    const entryDate = entry.date ? new Date(entry.date) : null;
    const destinationName = toField(entry.destination_name);

    setFormData({
      vlcId: toField(entry.vlc),
      weight: calculateWeightFromLiter(liter),
      liter,
      avgFat: toField(entry.avg_fat),
      avgSnf: toField(entry.avg_snf),
      clr: toField(entry.clr),
      acidity: toField(entry.acidity),
      temperature: toField(entry.temperature),
      ratePerLiter: toField(entry.rate_per_liter),
      commissionPerLiter: toField(entry.commission_amount_per_liter),
      totalAmount: toField(entry.total_amount),
      driverName: toField(entry.driver_name),
      vehicleNumber: toField(entry.vehicle_number),
      compartment: toField(entry.compartment),
      destinationName,
      // Stored as "HH:mm:ss"; the picker works in "HH:mm".
      time: toField(entry.time).slice(0, 5) || format(new Date(), "HH:mm"),
      milkType: entry.milk_type || "Both",
      sealsInput: Array.isArray(entry.seals) ? entry.seals.join(", ") : "",
    });
    if (entryDate && isValid(entryDate)) setSelectedDate(entryDate);
    setAdulterantResults(
      ADULTERANTS.reduce((acc, a) => ({ ...acc, [a]: Number(entry[a]) === 1 }), {} as AdulterantResults)
    );
    // The destination dropdown only shows a name it has in its list.
    setDestinations(destinationName ? [{ code: "", name: destinationName }] : []);
    setDestCodeInput("");

    editingIdRef.current = entry.id;
    setEditingEntry(entry);
    setDispatchSummaryOpen(false);
    // Once the summary dialog has let go of the page's scroll.
    setTimeout(() => formCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);

    if (destinationName && entry.vlc) lookUpDestinationCode(toField(entry.vlc), destinationName, entry.id);
  };

  /** Leave edit mode and bring back what was in the form before it. */
  const endEdit = () => {
    const draft = draftBeforeEdit.current;
    draftBeforeEdit.current = null;
    editingIdRef.current = null;
    setEditingEntry(null);
    if (draft) {
      setFormData(draft.formData);
      setSelectedDate(draft.selectedDate);
      setAdulterantResults(draft.adulterantResults);
      setDestCodeInput(draft.destCodeInput);
      setDestinations(draft.destinations);
    } else {
      handleClear();
    }
    return draft;
  };

  // Summary modals state
  const [dispatchSummaryOpen, setDispatchSummaryOpen] = useState(false);
  const [destSummaryOpen, setDestSummaryOpen] = useState(false);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [dispatchEntries, setDispatchEntries] = useState<any[]>([]);
  const [destinationCount, setDestinationCount] = useState<number | null>(null);
  const [destinationsListForSummary, setDestinationsListForSummary] = useState<Destination[]>([]);

  // Backend sends the date as an ISO timestamp and the time as a plain "HH:mm:ss" clock value.
  const formatEntryDate = (value?: string) => {
    if (!value) return '-';
    const parsed = new Date(value);
    return isValid(parsed) ? format(parsed, 'dd-MM-yyyy') : value;
  };

  const formatEntryTime = (value?: string) => {
    if (!value) return '-';
    const [hourStr, minuteStr] = value.split(':');
    const hour = Number(hourStr);
    if (isNaN(hour)) return value;
    const suffix = hour >= 12 ? 'PM' : 'AM';
    const hour12 = hour % 12 === 0 ? 12 : hour % 12;
    return `${String(hour12).padStart(2, '0')}:${minuteStr || '00'} ${suffix}`;
  };

  // Lists the dispatches of one VLC on one day: the form's, unless told which.
  const handleOpenDispatchSummary = async (vlc: string = formData.vlcId, date: Date = selectedDate) => {
    if (!vlc) {
      toast.error(t('select_vlc_first', 'Please select a VLC first'));
      return;
    }
    setDispatchSummaryOpen(true);
    setSummaryLoading(true);
    try {
      const formattedDate = format(date, 'yyyy-MM-dd');
      const response = await AxiosClient.get(
        `/web/collection/dispatch-entries-by-vlc?date=${formattedDate}&vlc=${encodeURIComponent(vlc)}`
      );
      if (response?.data?.success) {
        setDispatchEntries(Array.isArray(response.data.data) ? response.data.data : []);
      } else {
        toast.error(response?.data?.message || 'Failed to fetch dispatch summary');
        setDispatchEntries([]);
      }
    } catch (error) {
      toast.error('Error fetching dispatch summary');
      setDispatchEntries([]);
    } finally {
      setSummaryLoading(false);
    }
  };

  const handleOpenDestSummary = async () => {
    if (!formData.vlcId) {
      toast.error(t('select_vlc_first', 'Please select a VLC first'));
      return;
    }
    setDestSummaryOpen(true);
    setSummaryLoading(true);
    try {
      // 1. Fetch total count
      const countRes = await AxiosClient.get(
        `/web/collection/dispatch-destination/count?vlc=${encodeURIComponent(formData.vlcId)}`
      );
      if (countRes?.data?.success) {
        setDestinationCount(countRes.data.total);
        setDestinationsListForSummary(
          Array.isArray(countRes.data.destinations) ? countRes.data.destinations : []
        );
      } else {
        setDestinationCount(0);
        setDestinationsListForSummary([]);
      }
    } catch (error) {
      toast.error('Error fetching destination summary');
      setDestinationCount(0);
      setDestinationsListForSummary([]);
    } finally {
      setSummaryLoading(false);
    }
  };
  const handleInputChange = (field: string, value: string) => {
    const updatedData = { ...formData, [field]: value };

    // Weight and liter are two views of the same quantity — fill the other one in.
    if (field === 'weight') {
      updatedData.liter = calculateLiterFromWeight(value);
    } else if (field === 'liter') {
      updatedData.weight = calculateWeightFromLiter(value);
    }

    // FAT/SNF/CLR are related the same way they are on the farmer collection entry:
    // FAT + SNF derives CLR, and typing a CLR back-solves SNF.
    if (field === 'avgFat' || field === 'avgSnf') {
      const derivedClr = calculateCLRFromFatAndSNF(updatedData.avgFat, updatedData.avgSnf);
      if (derivedClr) updatedData.clr = derivedClr;
    } else if (field === 'clr') {
      const derivedSnf = calculateSNFFromFatAndCLR(updatedData.avgFat, value);
      if (derivedSnf) updatedData.avgSnf = derivedSnf;
    }

    // Auto-calculate total amount when quantity, rate, or commission changes.
    // Rate and commission are per liter, so the liter value drives the amount.
    if (field === 'weight' || field === 'liter' || field === 'ratePerLiter' || field === 'commissionPerLiter') {
      const liter = parseFloat(updatedData.liter) || 0;
      const rate = parseFloat(updatedData.ratePerLiter) || 0;
      const commission = parseFloat(updatedData.commissionPerLiter) || 0;

      updatedData.totalAmount = ((liter * rate) + (liter * commission)).toFixed(2);
    }

    setFormData(updatedData);
  };

  const handleVLCIdChange = (val: string) => {
    setFormData(prev => ({
      ...prev,
      vlcId: val,
      destinationName: "", // Reset destination when VLC changes
    }));
    // Destination codes belong to a VLC, so the old code means nothing now.
    setDestCodeInput("");
    setDestinations([]);
  };

  const downloadVoucher = (payload: Record<string, any>, created?: any) => {
    try {
      const branch = branches?.find((b: any) => String(b.username) === formData.vlcId);

      generateDispatchVoucherPDF({
        voucherNo: created?.id ?? created?.voucher_no ?? `${payload.date.replace(/-/g, "")}-${(payload.time || "").replace(/:/g, "").slice(0, 4)}`,
        date: payload.date,
        time: payload.time,
        vlc: payload.vlc,
        vlcName: branch?.name || branch?.branchName,
        dairyName: userData?.name || "Dairy",
        driverName: payload.driver_name,
        vehicleNumber: payload.vehicle_number,
        compartment: payload.compartment,
        destinationName: payload.destination_name,
        milkType: payload.milk_type,
        weight: parseFloat(formData.weight),
        liter: payload.liter,
        avgFat: payload.avg_fat,
        avgSnf: payload.avg_snf,
        acidity: payload.acidity,
        temperature: payload.temperature,
        ratePerLiter: payload.rate_per_liter,
        commissionPerLiter: payload.commission_amount_per_liter,
        totalAmount: payload.total_amount,
        alteration: payload.alteration,
        adulterants: adulterantResults,
        clr: payload.clr,
        seals: payload.seals,
      });
    } catch (error) {
      toast.error(t('voucher_download_failed', 'Entry saved, but the voucher PDF could not be generated'));
    }
  };

  const handleSubmit = async () => {
    if (!formData.vlcId || !formData.weight || !formData.avgFat || !formData.avgSnf ||
      !formData.ratePerLiter || !formData.totalAmount ||
      !formData.driverName?.trim() || !formData.vehicleNumber?.trim() || !formData.compartment?.trim() ||
      !formData.destinationName?.trim() || !formData.time?.trim() || !formData.liter ||
      !formData.acidity || !formData.temperature || !formData.milkType) {
      toast.error(t('all_fields_required', 'All fields are required'));
      return;
    }

    if (parsedSeals.length === 0) {
      toast.error(t('seal_numbers_required', 'At least one seal number is required'));
      return;
    }

    try {
      const payload: Record<string, any> = {
        date: format(selectedDate, 'yyyy-MM-dd'),
        vlc: formData.vlcId,
        // The backend's weight column stores the liter value.
        weight: parseFloat(formData.liter),
        avg_fat: parseFloat(formData.avgFat),
        avg_snf: parseFloat(formData.avgSnf),
        rate_per_liter: parseFloat(formData.ratePerLiter),
        commission_amount_per_liter: formData.commissionPerLiter ? parseFloat(formData.commissionPerLiter) : 0,
        total_amount: parseFloat(formData.totalAmount),
        // New fields
        driver_name: formData.driverName,
        vehicle_number: formData.vehicleNumber,
        compartment: formData.compartment,
        destination_name: formData.destinationName,
        time: formData.time ? `${formData.time}:00` : undefined,
        liter: formData.liter ? parseFloat(formData.liter) : undefined,
        acidity: formData.acidity ? parseFloat(formData.acidity) : undefined,
        temperature: formData.temperature ? parseFloat(formData.temperature) : undefined,
        milk_type: formData.milkType,
        // Adulteration: true = positive (found), false = negative (absent).
        // `alteration` stays as the roll-up of "anything positive".
        alteration,
        sugar: adulterantResults.sugar,
        salt: adulterantResults.salt,
        urea: adulterantResults.urea,
        maltose: adulterantResults.maltose,
        soda: adulterantResults.soda,
        starch: adulterantResults.starch,
        seals: parsedSeals,
        ...(formData.clr ? { clr: parseFloat(formData.clr) } : {}),
      };

      if (editingEntry) {
        // An edit sends every field, so a cleared CLR is cleared on the entry too.
        const response = await putData(
          { ...payload, clr: formData.clr ? parseFloat(formData.clr) : null },
          `/web/collection/dispatch-entry/${editingEntry.id}`
        );
        if (response?.data?.success) {
          toast.success(response.data.message || t('dispatch_entry_updated', 'Dispatch entry updated successfully'));
          const draft = endEdit();
          // Back to the list the entry was opened from, now showing the change.
          if (draft?.formData.vlcId) handleOpenDispatchSummary(draft.formData.vlcId, draft.selectedDate);
        }
        return;
      }

      const response = await postData(payload);

      if (response?.data?.success) {
        toast.success(t('dispatch_entry_created', 'Dispatch entry created successfully'));
        downloadVoucher(payload, response?.data?.data);
        handleClear();
      }
    } catch (error: any) {
      toast.error(
        error?.response?.data?.message ||
        (editingEntry
          ? t('failed_update_dispatch', 'Failed to update dispatch entry')
          : t('failed_create_dispatch', 'Failed to create dispatch entry'))
      );
    }
  };

  const handleClear = () => {
    setFormData(emptyForm());
    setSelectedDate(new Date());
    setAdulterantResults(allNegative());
    setDestCodeInput("");
  };

  const handleEnterAsTab = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Enter') {
      const target = e.target as HTMLElement;
      if (!target.classList.contains('enter-field')) return;

      e.preventDefault();

      const container = target.closest('.enter-nav-container');
      if (!container) return;

      const fields = Array.from(
        container.querySelectorAll('.enter-field:not([disabled]):not([readonly])')
      ) as HTMLElement[];

      const index = fields.indexOf(target);
      if (index > -1 && index < fields.length - 1) {
        fields[index + 1].focus();
      } else if (index === fields.length - 1 && target.tagName === 'BUTTON') {
        fields[index].click();
      }
    }
  };

  const handleSearchDestCode = async () => {
    if (!formData.vlcId) {
      toast.error(t('select_vlc_first', 'Please select a VLC first'));
      return;
    }
    if (!destCodeInput.trim()) {
      handleInputChange("destinationName", "");
      setDestinations([]);
      return;
    }

    setDestFetchLoading(true);
    try {
      const response = await AxiosClient.get(
        `/web/collection/dispatch-destination?vlc=${encodeURIComponent(formData.vlcId)}&code=${encodeURIComponent(destCodeInput.trim())}`
      );
      
      let fetchedDestinations: Destination[] = [];
      if (response?.data?.success && Array.isArray(response.data.data)) {
        fetchedDestinations = response.data.data;
      } else if (response?.data?.success && response.data.data) {
        fetchedDestinations = [response.data.data];
      }

      setDestinations(fetchedDestinations);

      // Now match the code exactly
      const found = fetchedDestinations.find(d => d.code?.toLowerCase() === destCodeInput.trim().toLowerCase());
      
      if (found) {
        handleInputChange("destinationName", found.name);
        toast.success(t('destination_found', 'Destination found'));
      } else if (fetchedDestinations.length > 0) {
        // Fallback to first if API returned results but case mismatch
        handleInputChange("destinationName", fetchedDestinations[0].name);
        toast.success(t('destination_found', 'Destination found'));
      } else {
        handleInputChange("destinationName", "");
        toast.error(t('destination_not_found', 'Destination not found'));
      }
    } catch (error) {
       toast.error(t('failed_fetch_destinations', 'Failed to fetch destinations'));
       handleInputChange("destinationName", "");
       setDestinations([]);
    } finally {
      setDestFetchLoading(false);
    }
  };

  const handleDestinationSelect = (name: string) => {
    handleInputChange("destinationName", name);
    const found = destinations.find(d => d.name === name);
    if (found && found.code) {
      setDestCodeInput(found.code);
    } else {
      setDestCodeInput("");
    }
  };

  // Destination drawer handlers
  const handleDestSubmit = async () => {
    if (!destForm.code.trim() || !destForm.name.trim()) {
      toast.error(t('code_name_required', 'Code and Name are required'));
      return;
    }
    setDestLoading(true);
    try {
      const payload = {
        code: destForm.code.trim(),
        name: destForm.name.trim(),
        address: destForm.address.trim(),
        vlc: formData.vlcId,
      };
      const response = await AxiosClient.post('/web/collection/dispatch-destination', payload);
      if (response?.data?.success) {
        toast.success(t('destination_created', 'Destination created successfully'));
        setDestForm({ code: "", name: "", address: "" });
        setDestDrawerOpen(false);
        // Auto-select the new destination and update local list
        const newDest = { code: destForm.code.trim(), name: destForm.name.trim(), address: destForm.address.trim(), vlc: formData.vlcId };
        setDestinations([newDest]);
        setDestCodeInput(newDest.code);
        setFormData(prev => ({ ...prev, destinationName: newDest.name }));
      }
    } catch (error: any) {
      toast.error(error?.response?.data?.message || t('failed_create_destination', 'Failed to create destination'));
    } finally {
      setDestLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50/50 p-4 md:p-8 space-y-6" onKeyDown={handleEnterAsTab}>
      <div className="w-full max-w-7xl mx-auto space-y-6">

        {/* Header Card */}
        <div className="flex items-center justify-between bg-white p-4 md:p-5 rounded-2xl shadow-sm border border-gray-100">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-blue-50 text-blue-600 rounded-xl shrink-0">
              <Truck className="h-6 w-6" />
            </div>
            <h1 className="text-xl md:text-2xl font-bold text-gray-800 font-serif tracking-wide">
              {t('tanker_dispatch') || 'Tanker Dispatch'}
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <Button variant="outline" size="sm" onClick={() => handleOpenDispatchSummary()} disabled={!formData.vlcId || summaryLoading} className="h-9 px-4 border-gray-200 text-gray-700 bg-white hover:bg-gray-50 rounded-xl font-medium shadow-sm">
               <ClipboardList className="h-4 w-4 mr-2 text-indigo-500" />
               <span className="hidden sm:inline">Tanker Dispatch Summary</span>
               <span className="sm:hidden">Summary</span>
            </Button>
            <Button variant="outline" size="sm" onClick={handleOpenDestSummary} disabled={!formData.vlcId || summaryLoading} className="h-9 px-4 border-gray-200 text-gray-700 bg-white hover:bg-gray-50 rounded-xl font-medium shadow-sm">
               <FileText className="h-4 w-4 mr-2 text-orange-500" />
               <span className="hidden sm:inline">Destination Summary</span>
               <span className="sm:hidden">Destinations</span>
            </Button>
            <HelpCircle className="h-6 w-6 text-gray-400 stroke-[1.5] shrink-0 ml-1" />
          </div>
        </div>

        {/* Form Card */}
        <Card
          ref={formCardRef}
          className={`shadow-sm border bg-white rounded-2xl overflow-hidden scroll-mt-4 ${editingEntry ? 'border-amber-300 ring-2 ring-amber-100' : 'border-gray-100'}`}
        >
          <CardContent className="p-4 md:p-6 space-y-4 enter-nav-container">

            {editingEntry && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-1.5 bg-amber-100 text-amber-700 rounded-lg shrink-0">
                    <Pencil className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-amber-900">
                      {t('editing_dispatch_entry', 'Editing dispatch entry')} #{editingEntry.id}
                    </p>
                    <p className="text-xs text-amber-700">
                      {formatEntryDate(editingEntry.date)} · {formatEntryTime(editingEntry.time)}
                      {editingEntry.vehicle_number ? ` · ${editingEntry.vehicle_number}` : ''}
                      {' — '}{t('edit_dispatch_hint', 'Change any field, then press Update Entry to save.')}
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={endEdit}
                  className="h-9 px-4 shrink-0 border-amber-300 text-amber-800 bg-white hover:bg-amber-100 rounded-xl font-medium"
                >
                  <X className="h-4 w-4 mr-1.5" />
                  {t('cancel_edit', 'Cancel Edit')}
                </Button>
              </div>
            )}

            {/* Row 1: VLC Dropdown, Date and Time */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4">
              <div className="flex flex-col justify-end space-y-1">
                <Label className="text-xs font-semibold uppercase tracking-widest text-gray-600 block text-left">
                  {t('select_vlc') || 'Select VLC'}
                </Label>
                <VLCDropdown
                  branches={availableBranches}
                  value={formData.vlcId}
                  onChange={handleVLCIdChange}
                  valueKey="username"
                  disabled={!!allowedVlcCodes && availableBranches.length <= 1}
                  className="h-10"
                />
              </div>

              <div className="flex flex-col justify-end space-y-1">
                <Label className="text-xs font-semibold uppercase tracking-widest text-gray-600 block text-left">
                  {t('dispatch_date', 'Dispatch Date')}
                </Label>
                <CustomDatePicker
                  value={selectedDate || undefined}
                  onChange={(d) => setSelectedDate(d || null)}
                />
              </div>

              <div className="flex flex-col justify-end space-y-1">
                <Label className="text-xs font-semibold uppercase tracking-widest text-gray-600 flex items-center gap-2">
                  <Clock className="h-3.5 w-3.5 text-blue-500 stroke-[1.5]" />
                  <span>{t('dispatch_time', 'Time')}</span>
                </Label>
                <CustomTimePicker
                  value={formData.time}
                  onChange={(t) => handleInputChange("time", t)}
                />
              </div>
            </div>

            {/* Row 2: Driver Name, Vehicle Number, Compartment */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4">
              <div className="flex flex-col justify-end space-y-1">
                <Label className="text-xs font-semibold uppercase tracking-widest text-gray-600 flex items-center gap-2">
                  <User className="h-3.5 w-3.5 text-indigo-500 stroke-[1.5]" />
                  <span>{t('driver_name', 'Driver Name')}</span>
                </Label>
                <Input
                  type="text"
                  placeholder={t('enter_driver_name', 'Enter driver name')}
                  value={formData.driverName}
                  onChange={(e) => handleInputChange("driverName", e.target.value)}
                  className="h-10 bg-white border-gray-200 focus:ring-2 focus:ring-indigo-500/20 text-sm font-medium rounded-xl text-gray-800 shadow-sm enter-field"
                />
              </div>

              <div className="flex flex-col justify-end space-y-1">
                <Label className="text-xs font-semibold uppercase tracking-widest text-gray-600 flex items-center gap-2">
                  <Car className="h-3.5 w-3.5 text-indigo-500 stroke-[1.5]" />
                  <span>{t('vehicle_number', 'Vehicle Number')}</span>
                </Label>
                <Input
                  type="text"
                  placeholder={t('enter_vehicle_number', 'e.g. MH 12 AB 1234')}
                  value={formData.vehicleNumber}
                  onChange={(e) => handleInputChange("vehicleNumber", e.target.value.toUpperCase())}
                  className="h-10 bg-white border-gray-200 focus:ring-2 focus:ring-indigo-500/20 text-sm font-semibold rounded-xl text-gray-800 shadow-sm enter-field uppercase"
                />
              </div>

              <div className="flex flex-col justify-end space-y-1">
                <Label className="text-xs font-semibold uppercase tracking-widest text-gray-600 flex items-center gap-2">
                  <Layers className="h-3.5 w-3.5 text-indigo-500 stroke-[1.5]" />
                  <span>{t('compartment', 'Compartment')}</span>
                </Label>
                <Input
                  type="text"
                  placeholder={t('enter_compartment', 'e.g. A1')}
                  value={formData.compartment}
                  onChange={(e) => handleInputChange("compartment", e.target.value)}
                  className="h-10 bg-white border-gray-200 focus:ring-2 focus:ring-indigo-500/20 text-sm font-medium rounded-xl text-gray-800 shadow-sm enter-field"
                />
              </div>
            </div>

            {/* Row 3: Destination Code + Name + Milk Type */}
            <div className="grid grid-cols-1 md:grid-cols-[150px_1fr_auto_180px] gap-3 md:gap-4 items-end">
              <div className="flex flex-col space-y-1">
                <Label className="text-xs font-semibold uppercase tracking-widest text-gray-600 flex items-center gap-2">
                  <span>{t('destination_code', 'Dest Code')}</span>
                </Label>
                <div className="relative">
                  <Input
                    type="text"
                    placeholder={t('enter_dest_code_numeric', 'e.g. 101')}
                    value={destCodeInput}
                    onChange={(e) => setDestCodeInput(e.target.value.replace(/\D/g, ''))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSearchDestCode();
                      }
                    }}
                    disabled={!formData.vlcId}
                    className="h-10 bg-white border-gray-200 focus:ring-2 focus:ring-orange-500/20 text-sm font-medium rounded-xl text-gray-800 shadow-sm enter-field pr-10"
                  />
                  <button
                    type="button"
                    onClick={handleSearchDestCode}
                    disabled={!formData.vlcId || !destCodeInput.trim()}
                    className="absolute right-0 top-0 h-10 w-10 flex items-center justify-center text-gray-400 hover:text-orange-500 transition-colors disabled:opacity-50"
                  >
                    <Search className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="flex flex-col space-y-1">
                <Label className="text-xs font-semibold uppercase tracking-widest text-gray-600 flex items-center gap-2">
                  <MapPin className="h-3.5 w-3.5 text-orange-500 stroke-[1.5]" />
                  <span>{t('destination_name', 'Destination Name')}</span>
                </Label>
                <Select
                  value={formData.destinationName}
                  onValueChange={handleDestinationSelect}
                  disabled={true}
                >
                  <SelectTrigger className="h-10 w-full bg-white border-gray-200 rounded-xl shadow-sm text-sm font-medium text-gray-800">
                    <SelectValue placeholder={
                      destFetchLoading
                        ? t('loading_destinations', 'Loading...')
                        : t('select_destination', 'Select Destination')
                    } />
                  </SelectTrigger>
                  <SelectContent className="bg-white rounded-xl shadow-lg border-gray-100">
                    {destinations.map((dest, idx) => (
                      <SelectItem key={`${dest.code}-${idx}`} value={dest.name}>
                        <div className="flex flex-col">
                          <span className="font-medium">{dest.name}</span>
                          {dest.address && (
                            <span className="text-xs text-gray-400">{dest.address}</span>
                          )}
                        </div>
                      </SelectItem>
                    ))}
                    {destinations.length === 0 && !destFetchLoading && (
                      <div className="px-3 py-2 text-sm text-gray-400 text-center">
                        {t('no_destinations', 'No destinations found')}
                      </div>
                    )}
                  </SelectContent>
                </Select>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  if (!formData.vlcId) {
                    toast.error(t('select_vlc_first', 'Please select a VLC first'));
                    return;
                  }
                  setDestDrawerOpen(true);
                }}
                className="h-10 w-10 p-0 shrink-0 border-orange-200 text-orange-600 hover:bg-orange-50 hover:text-orange-700 rounded-xl shadow-sm transition-all"
                title={t('add_destination', 'Add Destination')}
              >
                <Plus className="h-4 w-4 stroke-[2.5]" />
              </Button>
              <div className="flex flex-col space-y-1">
                <Label className="text-xs font-semibold uppercase tracking-widest text-gray-600 flex items-center gap-2">
                  <Milk className="h-3.5 w-3.5 text-cyan-500 stroke-[1.5]" />
                  <span>{t('milk_type', 'Milk Type')}</span>
                </Label>
                <Select
                  value={formData.milkType}
                  onValueChange={(val) => handleInputChange("milkType", val)}
                >
                  <SelectTrigger className="h-10 w-full bg-white border-gray-200 rounded-xl shadow-sm text-sm font-medium text-gray-800">
                    <SelectValue placeholder={t('select_milk_type', 'Select Milk Type')} />
                  </SelectTrigger>
                  <SelectContent className="bg-white rounded-xl shadow-lg border-gray-100">
                    <SelectItem value="Cow">{t('cow', 'Cow')}</SelectItem>
                    <SelectItem value="Buffalo">{t('buffalo', 'Buffalo')}</SelectItem>
                    <SelectItem value="Both">{t('both', 'Both')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Row 4: All numeric milk parameters — Weight, Liter, Fat, SNF, Acidity, Temperature, CLR */}
            <div className="grid grid-cols-2 md:grid-cols-7 gap-3 md:gap-4">
              <div className="flex flex-col space-y-1">
                <Label className="text-xs font-semibold uppercase tracking-widest text-gray-600 flex items-center gap-1.5">
                  <Scale className="h-3.5 w-3.5 text-blue-500 stroke-[1.5]" />
                  <span>{t('weight')}</span>
                </Label>
                <Input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={formData.weight}
                  onChange={(e) => handleInputChange("weight", e.target.value)}
                  className="h-10 bg-white border-gray-200 focus:border-blue-400 text-blue-500 text-sm font-semibold rounded-xl text-center shadow-sm enter-field"
                />
              </div>

              <div className="flex flex-col space-y-1">
                <Label className="text-xs font-semibold uppercase tracking-widest text-gray-600 flex items-center gap-1.5">
                  <Droplets className="h-3.5 w-3.5 text-blue-500 stroke-[1.5]" />
                  <span>{t('liter', 'Liter')}</span>
                </Label>
                <Input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={formData.liter}
                  onChange={(e) => handleInputChange("liter", e.target.value)}
                  className="h-10 bg-white border-gray-200 focus:ring-2 focus:ring-blue-500/20 text-sm font-semibold rounded-xl text-center text-gray-800 shadow-sm enter-field"
                />
              </div>

              <div className="flex flex-col space-y-1">
                <Label className="text-xs font-semibold uppercase tracking-widest text-gray-600 flex items-center gap-1.5">
                  <Droplets className="h-3.5 w-3.5 text-fuchsia-500 stroke-[1.5]" />
                  <span>{t('avg_fat')}</span>
                </Label>
                <Input
                  type="number"
                  step="0.1"
                  placeholder="0.0"
                  value={formData.avgFat}
                  onChange={(e) => handleInputChange("avgFat", e.target.value)}
                  className="h-10 bg-white border-gray-200 focus:ring-2 focus:ring-fuchsia-500/20 text-sm font-semibold rounded-xl text-center text-gray-800 shadow-sm enter-field"
                />
              </div>

              <div className="flex flex-col space-y-1">
                <Label className="text-xs font-semibold uppercase tracking-widest text-gray-600 flex items-center gap-1.5">
                  <Droplets className="h-3.5 w-3.5 text-fuchsia-500 stroke-[1.5]" />
                  <span>{t('avg_snf')}</span>
                </Label>
                <Input
                  type="number"
                  step="0.1"
                  placeholder="0.0"
                  value={formData.avgSnf}
                  onChange={(e) => handleInputChange("avgSnf", e.target.value)}
                  className="h-10 bg-white border-gray-200 focus:ring-2 focus:ring-fuchsia-500/20 text-sm font-semibold rounded-xl text-center text-gray-800 shadow-sm enter-field"
                />
              </div>

              <div className="flex flex-col space-y-1">
                <Label className="text-xs font-semibold uppercase tracking-widest text-gray-600 flex items-center gap-1.5">
                  <Droplets className="h-3.5 w-3.5 text-sky-500 stroke-[1.5]" />
                  <span>{t('clr', 'CLR')}</span>
                  <span className="text-[10px] font-normal normal-case text-gray-400">({t('auto_calculated', 'Auto')})</span>
                </Label>
                <Input
                  type="number"
                  step="0.1"
                  placeholder="0.0"
                  value={formData.clr}
                  onChange={(e) => handleInputChange("clr", e.target.value)}
                  className="h-10 bg-white border-gray-200 focus:ring-2 focus:ring-sky-500/20 text-sm font-semibold rounded-xl text-center text-gray-800 shadow-sm enter-field"
                />
              </div>
              <div className="flex flex-col space-y-1">
                <Label className="text-xs font-semibold uppercase tracking-widest text-gray-600 flex items-center gap-1.5">
                  <Beaker className="h-3.5 w-3.5 text-amber-500 stroke-[1.5]" />
                  <span>{t('acidity', 'Acidity')}</span>
                </Label>
                <Input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={formData.acidity}
                  onChange={(e) => handleInputChange("acidity", e.target.value)}
                  className="h-10 bg-white border-gray-200 focus:ring-2 focus:ring-amber-500/20 text-sm font-semibold rounded-xl text-center text-gray-800 shadow-sm enter-field"
                />
              </div>

              <div className="flex flex-col space-y-1">
                <Label className="text-xs font-semibold uppercase tracking-widest text-gray-600 flex items-center gap-1.5">
                  <Thermometer className="h-3.5 w-3.5 text-red-500 stroke-[1.5]" />
                  <span>{t('temperature', 'Temp')} °C</span>
                </Label>
                <Input
                  type="number"
                  step="0.1"
                  placeholder="0.0"
                  value={formData.temperature}
                  onChange={(e) => handleInputChange("temperature", e.target.value)}
                  className="h-10 bg-white border-gray-200 focus:ring-2 focus:ring-red-500/20 text-sm font-semibold rounded-xl text-center text-gray-800 shadow-sm enter-field"
                />
              </div>

            </div>

            {/* Row 5: Rate, Commission, Total */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4">
              <div className="flex flex-col space-y-1">
                <Label className="text-xs font-semibold uppercase tracking-widest text-gray-600 flex items-center gap-1.5">
                  <Banknote className="h-3.5 w-3.5 text-emerald-500 stroke-[1.5]" />
                  <span>{t('rate_per_liter')}</span>
                </Label>
                <Input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={formData.ratePerLiter}
                  onChange={(e) => handleInputChange("ratePerLiter", e.target.value)}
                  className="h-10 bg-white border-gray-200 focus:ring-2 focus:ring-emerald-500/20 text-sm font-semibold rounded-xl text-center text-gray-800 shadow-sm enter-field"
                />
              </div>
              <div className="flex flex-col space-y-1">
                <Label className="text-xs font-semibold uppercase tracking-widest text-gray-600 flex items-center gap-1.5">
                  <Banknote className="h-3.5 w-3.5 text-emerald-500 stroke-[1.5]" />
                  <span>{t('commission_per_liter') || 'Commission/Ltr'}</span>
                  <span className="text-[10px] font-normal normal-case text-gray-400">({t('optional', 'Optional')})</span>
                </Label>
                <Input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={formData.commissionPerLiter}
                  onChange={(e) => handleInputChange("commissionPerLiter", e.target.value)}
                  className="h-10 bg-white border-gray-200 focus:ring-2 focus:ring-emerald-500/20 text-sm font-semibold rounded-xl text-center text-gray-800 shadow-sm enter-field"
                />
              </div>

              <div className="flex flex-col space-y-1">
                <Label className="text-xs font-bold uppercase tracking-widest text-emerald-600 flex items-center gap-1.5">
                  <span>{t('total_amount')}</span>
                </Label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <IndianRupee className="h-3.5 w-3.5 text-emerald-600 stroke-[2]" />
                  </div>
                  <Input
                    type="number"
                    step="0.01"
                    placeholder="0.00"
                    value={formData.totalAmount}
                    readOnly
                    className="h-10 pl-8 pr-4 text-sm font-bold text-center bg-emerald-50/30 border-emerald-100 rounded-xl text-emerald-700 cursor-not-allowed shadow-sm"
                  />
                </div>
              </div>
            </div>

            {/* Seals Section */}
            <div className="flex flex-col space-y-1">
              <Label className="text-xs font-semibold uppercase tracking-widest text-gray-600 flex items-center gap-2">
                <span>{t('seal_numbers', 'Seal Numbers')}</span>
                <span className="text-red-500">*</span>
                <span className="text-[10px] font-normal normal-case text-gray-400">({t('comma_separated_seals', 'comma separated, e.g. A-1042, A-1043')})</span>
              </Label>
              <Input
                type="text"
                placeholder="e.g. A-1042, A-1043"
                value={formData.sealsInput}
                onChange={(e) => handleInputChange("sealsInput", e.target.value)}
                className="h-10 bg-white border-gray-200 focus:ring-2 focus:ring-violet-500/20 text-sm font-medium rounded-xl text-gray-800 shadow-sm enter-field"
              />
              {parsedSeals.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {parsedSeals.map((seal, i) => (
                    <span key={i} className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-violet-50 text-violet-700 border border-violet-200">
                      {seal}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Adulteration — every adulterant is reported, positive or negative */}
            <div className="border border-gray-100 rounded-xl p-3 md:p-4 space-y-3 bg-gray-50/30">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <div className={`p-1 rounded-lg ${alteration ? 'bg-red-50' : 'bg-emerald-50'}`}>
                    <AlertTriangle className={`h-3.5 w-3.5 stroke-[1.5] ${alteration ? 'text-red-500' : 'text-emerald-500'}`} />
                  </div>
                  <Label className="text-sm font-semibold text-gray-800">
                    {t('adulteration', 'Adulteration')}
                  </Label>
                  <span className="text-[11px] font-normal text-gray-400">
                    {t('adulteration_all_reported', 'All tests are recorded on the voucher.')}
                  </span>
                </div>
                <span
                  className={`inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-bold uppercase tracking-wide border shrink-0 ${
                    alteration
                      ? 'bg-red-50 text-red-700 border-red-200'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  }`}
                >
                  {alteration ? t('positive', 'Positive') : t('negative', 'Negative')}
                </span>
              </div>

              <div className="pt-2.5 border-t border-gray-200/60 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {ADULTERANTS.map((adulterant) => {
                  const isPositive = adulterantResults[adulterant];
                  const setResult = (positive: boolean) =>
                    setAdulterantResults(prev => ({ ...prev, [adulterant]: positive }));

                  return (
                    <div
                      key={adulterant}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border bg-white transition-colors ${
                        isPositive ? 'border-red-200' : 'border-gray-200'
                      }`}
                    >
                      <span className={`text-xs font-medium capitalize ${isPositive ? 'text-red-700' : 'text-gray-700'}`}>
                        {t(adulterant, adulterant.charAt(0).toUpperCase() + adulterant.slice(1))}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setResult(true)}
                          aria-pressed={isPositive}
                          title={t('positive', 'Positive')}
                          className={`h-7 w-7 rounded-md border flex items-center justify-center transition-all ${
                            isPositive
                              ? 'border-red-400 bg-red-500 text-white shadow-sm'
                              : 'border-gray-200 bg-white text-gray-400 hover:border-red-200 hover:text-red-500'
                          }`}
                        >
                          <Plus className="h-3.5 w-3.5 stroke-[3]" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setResult(false)}
                          aria-pressed={!isPositive}
                          title={t('negative', 'Negative')}
                          className={`h-7 w-7 rounded-md border flex items-center justify-center transition-all ${
                            !isPositive
                              ? 'border-emerald-400 bg-emerald-500 text-white shadow-sm'
                              : 'border-gray-200 bg-white text-gray-400 hover:border-emerald-200 hover:text-emerald-500'
                          }`}
                        >
                          <Minus className="h-3.5 w-3.5 stroke-[3]" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Buttons */}
            <div className="flex flex-col sm:flex-row justify-end gap-3 pt-4">
              {editingEntry ? (
                <Button
                  onClick={endEdit}
                  variant="outline"
                  className="h-10 px-5 text-sm font-semibold border-gray-200 text-gray-700 rounded-xl hover:bg-gray-50 hover:text-gray-900 transition-all shadow-sm"
                >
                  <X className="h-4 w-4 mr-2 stroke-[2]" />
                  {t('cancel_edit', 'Cancel Edit')}
                </Button>
              ) : (
                <Button
                  onClick={handleClear}
                  variant="outline"
                  className="h-10 px-5 text-sm font-semibold border-gray-200 text-gray-700 rounded-xl hover:bg-gray-50 hover:text-gray-900 transition-all shadow-sm"
                >
                  <RefreshCcw className="h-4 w-4 mr-2 stroke-[2]" />
                  {t('clear_form')}
                </Button>
              )}
              <Button
                onClick={handleSubmit}
                disabled={isLoading || isPutLoading}
                className={`h-10 px-6 text-white text-sm font-semibold rounded-xl shadow-sm transition-all enter-field ${editingEntry ? 'bg-amber-600 hover:bg-amber-700' : 'bg-blue-600 hover:bg-blue-700'}`}
              >
                {isLoading || isPutLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                ) : (
                  <Save className="h-4 w-4 mr-2 stroke-[2]" />
                )}
                {editingEntry ? t('update_entry', 'Update Entry') : t('submit_entry')}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Add Destination Sheet/Drawer */}
      <Sheet open={destDrawerOpen} onOpenChange={setDestDrawerOpen}>
        <SheetContent side="right" className="bg-white w-full sm:max-w-md">
          <SheetHeader className="pb-4 border-b border-gray-100">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-orange-50 rounded-xl">
                <MapPin className="h-5 w-5 text-orange-600" />
              </div>
              <div>
                <SheetTitle className="text-lg font-bold text-gray-800">
                  {t('add_destination', 'Add Destination')}
                </SheetTitle>
                <SheetDescription className="text-sm text-gray-500 mt-0.5">
                  {t('add_destination_desc', 'Create a new dispatch destination')}
                </SheetDescription>
              </div>
            </div>
          </SheetHeader>

          <div className="flex-1 space-y-5 p-4 overflow-y-auto">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-widest text-gray-600">
                {t('destination_code', 'Destination Code')} <span className="text-red-500">*</span>
              </Label>
              <Input
                type="text"
                placeholder={t('enter_dest_code_numeric', 'e.g. 101')}
                value={destForm.code}
                onChange={(e) => setDestForm(prev => ({ ...prev, code: e.target.value.replace(/\D/g, '') }))}
                className="h-11 bg-gray-50/50 border-gray-200 rounded-xl text-sm font-medium shadow-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-widest text-gray-600">
                {t('name', 'Name')} <span className="text-red-500">*</span>
              </Label>
              <Input
                type="text"
                placeholder={t('enter_destination_name', 'e.g. Central Processing Unit')}
                value={destForm.name}
                onChange={(e) => setDestForm(prev => ({ ...prev, name: e.target.value }))}
                className="h-11 bg-gray-50/50 border-gray-200 rounded-xl text-sm font-medium shadow-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-widest text-gray-600">
                {t('address', 'Address')}
              </Label>
              <Input
                type="text"
                placeholder={t('enter_address', 'Enter address (optional)')}
                value={destForm.address}
                onChange={(e) => setDestForm(prev => ({ ...prev, address: e.target.value }))}
                className="h-11 bg-gray-50/50 border-gray-200 rounded-xl text-sm font-medium shadow-sm"
              />
            </div>


          </div>

          <SheetFooter className="border-t border-gray-100 p-4">
            <div className="flex gap-3 w-full">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setDestDrawerOpen(false);
                  setDestForm({ code: "", name: "", address: "" });
                }}
                className="flex-1 h-11 rounded-xl border-gray-200 text-gray-700 font-semibold"
              >
                {t('cancel', 'Cancel')}
              </Button>
              <Button
                type="button"
                onClick={handleDestSubmit}
                disabled={destLoading}
                className="flex-1 h-11 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-semibold shadow-sm transition-all"
              >
                {destLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                ) : (
                  <Save className="h-4 w-4 mr-2 stroke-[2]" />
                )}
                {t('save_destination', 'Save Destination')}
              </Button>
            </div>
          </SheetFooter>
        </SheetContent>
      </Sheet>
      {/* Tanker Dispatch Summary Dialog */}
      <Dialog open={dispatchSummaryOpen} onOpenChange={setDispatchSummaryOpen}>
        <DialogContent className="max-w-5xl bg-white rounded-2xl max-h-[85vh] overflow-hidden flex flex-col p-0 gap-0">
          <DialogHeader className="px-6 py-5 border-b border-gray-100 shrink-0">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-indigo-50 text-indigo-600 rounded-xl shrink-0">
                <ClipboardList className="h-5 w-5" />
              </div>
              <DialogTitle className="text-xl font-bold text-gray-800 font-serif">
                Tanker Dispatch Summary
              </DialogTitle>
            </div>
          </DialogHeader>
          
          <div className="flex-1 overflow-auto p-6 bg-gray-50/30">
            {summaryLoading ? (
              <div className="flex justify-center items-center h-40">
                <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
              </div>
            ) : dispatchEntries.length === 0 ? (
              <div className="text-center py-10 text-gray-500 font-medium">No dispatch entries found for this date and VLC.</div>
            ) : (
              <div className="border border-gray-200 rounded-xl overflow-hidden bg-white shadow-sm">
                <Table>
                  <TableHeader className="bg-gray-50">
                    <TableRow>
                      <TableHead className="font-semibold text-gray-700">Date/Time</TableHead>
                      <TableHead className="font-semibold text-gray-700">Driver/Vehicle</TableHead>
                      <TableHead className="font-semibold text-gray-700">Destination</TableHead>
                      <TableHead className="font-semibold text-gray-700">Milk Type</TableHead>
                      <TableHead className="font-semibold text-gray-700 text-right">Liter / Weight</TableHead>
                      <TableHead className="font-semibold text-gray-700 text-right">Total (₹)</TableHead>
                      <TableHead className="font-semibold text-gray-700 text-center w-16">Edit</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {dispatchEntries.map((entry, idx) => (
                      <TableRow key={idx} className="hover:bg-gray-50/50">
                        <TableCell className="font-medium text-gray-800 text-xs">
                          {formatEntryDate(entry.date)} <br />
                          <span className="text-gray-500 font-normal">{formatEntryTime(entry.time)}</span>
                        </TableCell>
                        <TableCell className="text-xs">
                          <span className="font-medium text-gray-800">{entry.driver_name}</span> <br />
                          <span className="text-gray-500">{entry.vehicle_number}</span>
                        </TableCell>
                        <TableCell className="text-sm font-medium text-gray-700">{entry.destination_name}</TableCell>
                        <TableCell>
                          <span className="inline-flex items-center px-2 py-1 rounded-md text-xs font-medium bg-blue-50 text-blue-700">
                            {entry.milk_type}
                          </span>
                        </TableCell>
                        <TableCell className="text-right text-xs">
                          <span className="font-medium text-gray-800">{entry.liter} L</span> <br />
                          <span className="text-gray-500">{entry.weight} Kg</span>
                        </TableCell>
                        <TableCell className="text-right font-bold text-gray-800">
                          ₹{entry.total_amount?.toLocaleString()}
                        </TableCell>
                        <TableCell className="text-center">
                          <button
                            type="button"
                            onClick={() => handleEditOpen(entry)}
                            className="inline-flex items-center justify-center h-7 w-7 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-600 hover:bg-indigo-100 transition-colors"
                            title={t('edit_entry', 'Edit entry')}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Destination Summary Dialog */}
      <Dialog open={destSummaryOpen} onOpenChange={setDestSummaryOpen}>
        <DialogContent className="max-w-lg bg-white rounded-2xl p-0 gap-0 max-h-[85vh] overflow-hidden flex flex-col shadow-xl">
          <DialogHeader className="px-6 py-5 border-b border-gray-100 bg-orange-50/50 shrink-0">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-orange-100 text-orange-600 rounded-xl shrink-0">
                <FileText className="h-5 w-5" />
              </div>
              <DialogTitle className="text-xl font-bold text-gray-800 font-serif">
                Destination Summary
              </DialogTitle>
            </div>
          </DialogHeader>

          {summaryLoading ? (
            <div className="p-8 flex items-center justify-center min-h-[160px]">
              <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
            </div>
          ) : (
            <>
              <div className="px-6 py-2 flex items-center justify-between border-b border-gray-100 bg-white shrink-0">
                <p className="text-xs font-semibold uppercase tracking-widest text-gray-500">Total Destinations</p>
                <div className="text-xl font-black text-gray-800 tracking-tight leading-none">
                  {destinationCount !== null ? destinationCount : 0}
                </div>
              </div>

              <div className="flex-1 overflow-auto p-6 bg-gray-50/30">
                {destinationsListForSummary.length === 0 ? (
                  <div className="text-center py-8 text-gray-500 font-medium text-sm">
                    No destinations added for this VLC yet.
                  </div>
                ) : (
                  <div className="border border-gray-200 rounded-xl overflow-hidden bg-white shadow-sm">
                    <Table>
                      <TableHeader className="bg-gray-50">
                        <TableRow>
                          <TableHead className="font-semibold text-gray-700 w-20">Code</TableHead>
                          <TableHead className="font-semibold text-gray-700">Name</TableHead>
                          <TableHead className="font-semibold text-gray-700">Address</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {destinationsListForSummary.map((destination, idx) => (
                          <TableRow key={destination.code || idx} className="hover:bg-gray-50/50">
                            <TableCell className="text-xs font-semibold text-gray-500">{destination.code}</TableCell>
                            <TableCell className="text-sm font-medium text-gray-800">{destination.name}</TableCell>
                            <TableCell className="text-sm text-gray-600">{destination.address || '-'}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default DispatchEntry;
