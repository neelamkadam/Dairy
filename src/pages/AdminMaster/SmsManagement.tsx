import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import {
  smsApi,
  SmsAccessPayload,
  SmsDairy,
  SmsWalletTransaction,
} from '@/services/smsApi';
import {
  formatCount,
  formatRate,
  formatRupees,
  matchesSearch,
  packAmount,
  parseRate,
  smsStatus,
  smsTotals,
} from '@/utils/smsAccess';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import SmsWebUsers from './SmsWebUsers';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  History,
  Loader2,
  MessageSquare,
  Package,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Wallet,
  X,
} from 'lucide-react';

type Section = 'webUsers' | 'dairies';
type View = 'access' | 'all';
type BillingMode = 'prepaid' | 'postpaid';

interface AccessForm {
  rate: string;
  billingMode: BillingMode;
  freePerMonth: string;
  serverSms: boolean;
  remark: string;
  startPack: string;
}

const PACK_SIZES = [500, 1000, 2000, 5000];

const errorMessage = (error: unknown, fallback: string): string =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

const dairyLabel = (d: SmsDairy) => d.dairy_name || d.branchname || `Dairy ${d.dairy_id}`;

/** The current terms, unchanged: the base for edits and pause/resume. */
const currentTerms = (d: SmsDairy): SmsAccessPayload => ({
  dairy_id: d.dairy_id,
  plan_id: d.plan_id,
  price_per_sms: d.price_per_sms === null ? null : Number(d.price_per_sms),
  free_sms_per_month: d.free_sms_per_month === null ? null : Number(d.free_sms_per_month),
  billing_mode: d.billing_mode || 'prepaid',
  low_balance_threshold: Number(d.low_balance_threshold || 0),
  is_active: d.access_active ? 1 : 0,
  effective_from: d.effective_from,
  remark: d.remark,
});

const SmsManagement: React.FC = () => {
  const { t } = useTranslation();

  // Two separate things: web users' wallets pay for the SMS to VLC owners, and
  // each dairy's own pack pays for the SMS to its farmers.
  const [section, setSection] = useState<Section>('webUsers');
  const [webUsersRefresh, setWebUsersRefresh] = useState(0);

  const [dairies, setDairies] = useState<SmsDairy[]>([]);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<View>('access');
  const [search, setSearch] = useState('');

  const [providerBalance, setProviderBalance] = useState<number | null>(null);
  const [providerError, setProviderError] = useState<string | null>(null);

  // Give access / edit terms
  const [accessFor, setAccessFor] = useState<{ dairy: SmsDairy; isNew: boolean } | null>(null);
  const [form, setForm] = useState<AccessForm | null>(null);
  const [savingAccess, setSavingAccess] = useState(false);

  // Give pack
  const [packFor, setPackFor] = useState<SmsDairy | null>(null);
  const [packCount, setPackCount] = useState('1000');
  const [packReference, setPackReference] = useState('');
  const [packRemark, setPackRemark] = useState('');
  const [savingPack, setSavingPack] = useState(false);

  // Pause / resume
  const [pauseFor, setPauseFor] = useState<SmsDairy | null>(null);
  const [savingPause, setSavingPause] = useState(false);

  // Pack history
  const [historyFor, setHistoryFor] = useState<SmsDairy | null>(null);
  const [history, setHistory] = useState<SmsWalletTransaction[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const fetchDairies = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await smsApi.getDairies();
      setDairies(Array.isArray(data?.data) ? data.data : []);
    } catch (error) {
      console.error('Error fetching SMS dairies:', error);
      setDairies([]);
      toast.error(errorMessage(error, t('sms_failed_to_load', 'Failed to load SMS dairies')));
    } finally {
      setLoading(false);
    }
  }, [t]);

  const fetchProviderBalance = useCallback(async () => {
    try {
      const { data } = await smsApi.getProviderBalance();
      setProviderBalance(data?.wallet_balance ?? null);
      setProviderError(null);
    } catch (error) {
      setProviderBalance(null);
      setProviderError(errorMessage(error, 'Could not read the Fast2SMS wallet'));
    }
  }, []);

  useEffect(() => {
    fetchDairies();
    fetchProviderBalance();
  }, [fetchDairies, fetchProviderBalance]);

  const totals = useMemo(() => smsTotals(dairies), [dairies]);

  const visible = useMemo(
    () => dairies.filter((d) => (view === 'all' || d.has_access) && matchesSearch(d, search)),
    [dairies, view, search]
  );

  // ---- give access / edit ------------------------------------------------

  const openAccess = (dairy: SmsDairy) => {
    const isNew = !dairy.has_access;
    setAccessFor({ dairy, isNew });
    setForm({
      rate: isNew ? '' : String(Number(dairy.effective_price_per_sms)),
      billingMode: (dairy.billing_mode as BillingMode) || 'prepaid',
      freePerMonth: isNew ? '0' : String(Number(dairy.effective_free_sms || 0)),
      serverSms: isNew ? true : dairy.server_mode,
      remark: dairy.remark || '',
      startPack: isNew ? '1000' : '',
    });
  };

  const saveAccess = async () => {
    if (!accessFor || !form) return;
    const { dairy, isNew } = accessFor;

    const rate = parseRate(form.rate);
    if (rate === null) {
      toast.error(t('sms_enter_rate', 'Enter the rate per SMS (0 for free)'));
      return;
    }
    const free = form.freePerMonth.trim() === '' ? 0 : Number(form.freePerMonth);
    if (!Number.isInteger(free) || free < 0) {
      toast.error(t('sms_free_whole_number', 'Free SMS per month must be a whole number'));
      return;
    }
    const startPack = form.startPack.trim() === '' ? 0 : Number(form.startPack);
    if (isNew && form.billingMode === 'prepaid' && startPack > 0) {
      if (!Number.isInteger(startPack)) {
        toast.error(t('sms_pack_whole_number', 'Pack size must be a whole number of SMS'));
        return;
      }
      if (!(rate > 0)) {
        toast.error(t('sms_pack_needs_rate', 'A pack needs a rate above ₹0'));
        return;
      }
    }

    const payload: SmsAccessPayload = {
      ...(isNew ? { dairy_id: dairy.dairy_id, plan_id: null, low_balance_threshold: 0, is_active: 1 as const } : currentTerms(dairy)),
      // The admin types the rate and allowance for this dairy, so they are
      // stored on the dairy itself rather than inherited from a plan.
      price_per_sms: rate,
      free_sms_per_month: free,
      billing_mode: form.billingMode,
      remark: form.remark.trim() || null,
    };
    if (isNew || form.serverSms !== dairy.server_mode) {
      payload.server_sms = form.serverSms ? 1 : 0;
    }

    setSavingAccess(true);
    try {
      const { data } = await smsApi.saveAccess(payload);
      if (data?.success === false) {
        toast.error(data?.message || t('sms_failed_to_save', 'Failed to save SMS access'));
        return;
      }
      if (data?.warning) toast.warn(data.warning);

      if (isNew && form.billingMode === 'prepaid' && startPack > 0) {
        try {
          await smsApi.givePack({ dairy_id: dairy.dairy_id, sms_count: startPack, remark: 'Starting pack' });
        } catch (error) {
          toast.error(errorMessage(error, t('sms_pack_failed', 'Access given, but the starting pack failed. Give it again from Give pack.')));
        }
      }

      toast.success(
        isNew
          ? t('sms_access_given', 'SMS given to {{name}}', { name: dairyLabel(dairy) })
          : t('sms_access_updated', 'SMS terms updated for {{name}}', { name: dairyLabel(dairy) })
      );
      setAccessFor(null);
      setForm(null);
      fetchDairies();
    } catch (error) {
      console.error('Error saving SMS access:', error);
      toast.error(errorMessage(error, t('sms_failed_to_save', 'Failed to save SMS access')));
    } finally {
      setSavingAccess(false);
    }
  };

  // ---- pause / resume ----------------------------------------------------

  const togglePause = async () => {
    if (!pauseFor) return;
    setSavingPause(true);
    try {
      const resume = !pauseFor.access_active;
      await smsApi.saveAccess({ ...currentTerms(pauseFor), is_active: resume ? 1 : 0 });
      toast.success(
        resume
          ? t('sms_resumed', 'SMS resumed for {{name}}', { name: dairyLabel(pauseFor) })
          : t('sms_paused', 'SMS paused for {{name}}', { name: dairyLabel(pauseFor) })
      );
      setPauseFor(null);
      fetchDairies();
    } catch (error) {
      toast.error(errorMessage(error, t('sms_failed_to_save', 'Failed to save SMS access')));
    } finally {
      setSavingPause(false);
    }
  };

  // ---- packs -------------------------------------------------------------

  const openPack = (dairy: SmsDairy) => {
    setPackFor(dairy);
    setPackCount('1000');
    setPackReference('');
    setPackRemark('');
  };

  const packRate = packFor ? Number(packFor.effective_price_per_sms) : 0;
  const packCountNumber = Number(packCount);
  const packValid = Number.isInteger(packCountNumber) && packCountNumber > 0;

  const givePack = async () => {
    if (!packFor) return;
    if (!packValid) {
      toast.error(t('sms_pack_whole_number', 'Pack size must be a whole number of SMS'));
      return;
    }
    setSavingPack(true);
    try {
      const { data } = await smsApi.givePack({
        dairy_id: packFor.dairy_id,
        sms_count: packCountNumber,
        reference: packReference.trim() || null,
        remark: packRemark.trim() || null,
      });
      if (data?.success === false) {
        toast.error(data?.message || t('sms_pack_failed_plain', 'Failed to give the pack'));
        return;
      }
      toast.success(
        t('sms_pack_given', '{{sms}} SMS given to {{name}}', {
          sms: formatCount(packCountNumber),
          name: dairyLabel(packFor),
        })
      );
      setPackFor(null);
      fetchDairies();
    } catch (error) {
      toast.error(errorMessage(error, t('sms_pack_failed_plain', 'Failed to give the pack')));
    } finally {
      setSavingPack(false);
    }
  };

  const openHistory = async (dairy: SmsDairy) => {
    setHistoryFor(dairy);
    setHistory([]);
    setHistoryLoading(true);
    try {
      const { data } = await smsApi.getPackHistory(dairy.dairy_id);
      setHistory(Array.isArray(data?.data) ? data.data : []);
    } catch (error) {
      toast.error(errorMessage(error, t('sms_history_failed', 'Failed to load pack history')));
    } finally {
      setHistoryLoading(false);
    }
  };

  const formatDate = (value?: string | null) => {
    if (!value) return '-';
    const date = new Date(value);
    return isNaN(date.getTime()) ? value : date.toLocaleString();
  };

  // ---- render ------------------------------------------------------------

  const summaryCard = (label: string, value: React.ReactNode, sub?: React.ReactNode) => (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold text-slate-900">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </div>
  );

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <div className="bg-white rounded-lg shadow-sm border p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-blue-50">
              <MessageSquare className="h-5 w-5 text-blue-600" />
            </div>
            <div>
              <h2 className="text-xl font-semibold text-gray-900">
                {t('sms_management', 'SMS Management')}
              </h2>
              <p className="text-sm text-gray-500">
                {t(
                  'sms_management_subtitle',
                  'Who gets SMS, and how many they have left'
                )}
              </p>
            </div>
          </div>
          <Button
            variant="outline"
            onClick={() => {
              fetchDairies();
              fetchProviderBalance();
              setWebUsersRefresh((n) => n + 1);
            }}
            disabled={loading}
          >
            <RefreshCw className={`h-4 w-4 mr-1 ${loading ? 'animate-spin' : ''}`} />
            {t('refresh', 'Refresh')}
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5">
            {(['webUsers', 'dairies'] as Section[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSection(s)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                  section === s ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {s === 'webUsers'
                  ? t('sms_section_web_users', 'Web users: VLC owner SMS')
                  : t('sms_section_dairies', 'Dairies: farmer SMS')}
              </button>
            ))}
          </div>
          {section === 'webUsers' && (
            <span className="text-sm text-gray-500" title={providerError || undefined}>
              {t('sms_fast2sms_wallet', 'Fast2SMS wallet')}:{' '}
              <span className="font-semibold text-gray-900">
                {providerBalance === null ? '—' : formatRupees(providerBalance)}
              </span>
            </span>
          )}
        </div>

        {section === 'webUsers' ? <SmsWebUsers refreshKey={webUsersRefresh} /> : (
        <>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 mb-6">
          {summaryCard(
            t('sms_fast2sms_wallet', 'Fast2SMS wallet'),
            providerBalance === null ? '—' : formatRupees(providerBalance),
            providerError ||
              t('sms_wallet_note', 'Our balance. Every dairy’s SMS and all OTPs are paid from it')
          )}
          {summaryCard(
            t('sms_dairies_with_access', 'Dairies with SMS'),
            formatCount(totals.withAccess),
            t('sms_dairies_sending', '{{count}} sending now', { count: totals.sending })
          )}
          {summaryCard(t('sms_sent_this_month', 'SMS sent this month'), formatCount(totals.smsThisMonth))}
          {summaryCard(t('sms_charged_this_month', 'Charged to dairies this month'), formatRupees(totals.chargedThisMonth))}
        </div>

        <div className="flex flex-wrap items-center gap-4 mb-6">
          <div className="relative max-w-sm w-full">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <Input
              placeholder={t('sms_search_placeholder', 'Search dairy id, name, village...')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 pr-8"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5">
            {(['access', 'all'] as View[]).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                  view === v ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {v === 'access'
                  ? t('sms_view_with_access', 'With SMS ({{count}})', { count: totals.withAccess })
                  : t('sms_view_all', 'All dairies ({{count}})', { count: dairies.length })}
              </button>
            ))}
          </div>
          {view === 'access' && (
            <span className="text-sm text-gray-500">
              {t('sms_give_hint', 'To give SMS to a new dairy, switch to All dairies')}
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="font-semibold">{t('dairy', 'Dairy')}</TableHead>
                <TableHead className="font-semibold">{t('status', 'Status')}</TableHead>
                <TableHead className="font-semibold text-right">{t('sms_rate', 'Rate / SMS')}</TableHead>
                <TableHead className="font-semibold">{t('sms_billing', 'Billing')}</TableHead>
                <TableHead className="font-semibold text-right">{t('sms_pack_left', 'Pack left')}</TableHead>
                <TableHead className="font-semibold text-right">{t('sms_free_month', 'Free / month')}</TableHead>
                <TableHead className="font-semibold text-right">{t('sms_this_month', 'This month')}</TableHead>
                <TableHead className="font-semibold text-right">{t('action', 'Action')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && dairies.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="h-32 text-center">
                    <Loader2 className="h-6 w-6 animate-spin text-blue-600 mx-auto" />
                  </TableCell>
                </TableRow>
              ) : visible.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="h-32 text-center text-gray-500">
                    {view === 'access' && !search
                      ? t('sms_none_with_access', 'No dairy has SMS yet. Switch to All dairies to give it to one.')
                      : t('sms_no_match', 'No dairies match your search')}
                  </TableCell>
                </TableRow>
              ) : (
                visible.map((d) => {
                  const status = smsStatus(d);
                  return (
                    <TableRow key={d.dairy_id} className="hover:bg-gray-50">
                      <TableCell>
                        <div className="font-medium text-gray-900">{dairyLabel(d)}</div>
                        <div className="text-xs text-gray-500">
                          #{d.dairy_id}
                          {d.villagename ? ` · ${d.villagename}` : ''}
                        </div>
                      </TableCell>
                      <TableCell>
                        <span
                          title={status.hint}
                          className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-medium ${status.className}`}
                        >
                          {t(`sms_status_${status.key}`, status.label)}
                        </span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {d.has_access ? formatRate(d.effective_price_per_sms) : '—'}
                      </TableCell>
                      <TableCell>
                        {!d.has_access
                          ? '—'
                          : d.billing_mode === 'prepaid'
                            ? t('sms_prepaid_pack', 'Prepaid pack')
                            : t('sms_postpaid', 'Postpaid')}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {d.has_access && d.billing_mode === 'prepaid' ? (
                          <>
                            <div className="font-medium">
                              {d.sms_left === null ? '—' : `${formatCount(d.sms_left)} SMS`}
                            </div>
                            <div className="text-xs text-gray-500">
                              {formatRupees(d.balance)} {t('sms_of', 'of')} {formatRupees(d.total_credited)}
                            </div>
                          </>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {d.has_access ? formatCount(d.effective_free_sms) : '—'}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <div>{formatCount(d.segments_this_month)} SMS</div>
                        <div className="text-xs text-gray-500">{formatRupees(d.charge_this_month)}</div>
                      </TableCell>
                      <TableCell className="text-right">
                        {!d.has_access ? (
                          <Button size="sm" className="bg-blue-600 hover:bg-blue-700" onClick={() => openAccess(d)}>
                            <Plus className="h-4 w-4 mr-1" />
                            {t('sms_give_sms', 'Give SMS')}
                          </Button>
                        ) : (
                          <div className="flex justify-end gap-1.5">
                            {d.billing_mode === 'prepaid' && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="text-blue-700 border-blue-200 hover:bg-blue-50"
                                onClick={() => openPack(d)}
                              >
                                <Package className="h-4 w-4 mr-1" />
                                {t('sms_give_pack', 'Give pack')}
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              title={t('edit', 'Edit')}
                              onClick={() => openAccess(d)}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              title={d.access_active ? t('pause', 'Pause') : t('resume', 'Resume')}
                              onClick={() => setPauseFor(d)}
                            >
                              {d.access_active ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              title={t('sms_pack_history', 'Pack history')}
                              onClick={() => openHistory(d)}
                            >
                              <History className="h-4 w-4" />
                            </Button>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
        </>
        )}
      </div>

      {/* Give SMS / edit terms */}
      <Dialog open={Boolean(accessFor)} onOpenChange={(open) => !savingAccess && !open && setAccessFor(null)}>
        <DialogContent className="sm:max-w-[520px] bg-white">
          {accessFor && form && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {accessFor.isNew
                    ? t('sms_give_sms_to', 'Give SMS to {{name}}', { name: dairyLabel(accessFor.dairy) })
                    : t('sms_edit_terms_for', 'SMS terms for {{name}}', { name: dairyLabel(accessFor.dairy) })}
                </DialogTitle>
                <DialogDescription>
                  {t(
                    'sms_access_description',
                    'The dairy is charged this rate for every SMS sent to its farmers.'
                  )}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="sms-rate">{t('sms_rate_per_sms', 'Rate per SMS (₹)')}</Label>
                    <Input
                      id="sms-rate"
                      inputMode="decimal"
                      placeholder="0.25"
                      value={form.rate}
                      onChange={(e) => setForm({ ...form, rate: e.target.value.replace(/[^0-9.]/g, '') })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="sms-free">{t('sms_free_per_month', 'Free SMS per month')}</Label>
                    <Input
                      id="sms-free"
                      inputMode="numeric"
                      value={form.freePerMonth}
                      onChange={(e) => setForm({ ...form, freePerMonth: e.target.value.replace(/\D/g, '') })}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>{t('sms_billing', 'Billing')}</Label>
                  <Select
                    value={form.billingMode}
                    onValueChange={(v) => setForm({ ...form, billingMode: v as BillingMode })}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-white">
                      <SelectItem value="prepaid">
                        {t('sms_prepaid_option', 'Prepaid pack: stops when the pack is used up')}
                      </SelectItem>
                      <SelectItem value="postpaid">
                        {t('sms_postpaid_option', 'Postpaid: no limit, bill the dairy monthly')}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {accessFor.isNew && form.billingMode === 'prepaid' && (
                  <div className="space-y-1.5">
                    <Label htmlFor="sms-start-pack">{t('sms_starting_pack', 'Starting pack (SMS)')}</Label>
                    <Input
                      id="sms-start-pack"
                      inputMode="numeric"
                      value={form.startPack}
                      onChange={(e) => setForm({ ...form, startPack: e.target.value.replace(/\D/g, '') })}
                    />
                    <p className="text-xs text-gray-500">
                      {parseRate(form.rate) && Number(form.startPack) > 0
                        ? t('sms_pack_cost', '{{sms}} SMS × {{rate}} = {{amount}}', {
                            sms: formatCount(Number(form.startPack)),
                            rate: formatRate(parseRate(form.rate)),
                            amount: formatRupees(packAmount(Number(form.startPack), parseRate(form.rate) || 0)),
                          })
                        : t('sms_start_pack_hint', 'Leave empty to give the pack later')}
                    </p>
                  </div>
                )}

                <div className="flex items-start justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div>
                    <div className="text-sm font-medium text-gray-800">
                      {t('sms_server_switch', 'Send this dairy’s SMS from the server')}
                    </div>
                    <div className="text-xs text-gray-500">
                      {form.serverSms
                        ? t(
                            'sms_server_switch_on_hint',
                            'The dairy’s phone stops sending from its SIM, so farmers never get two.'
                          )
                        : t(
                            'sms_server_switch_off_hint',
                            'The dairy keeps sending from its phone’s SIM. It can switch to server SMS in the app.'
                          )}
                    </div>
                  </div>
                  <Switch
                    checked={form.serverSms}
                    onCheckedChange={(checked) => setForm({ ...form, serverSms: checked })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="sms-remark">{t('remark', 'Remark')}</Label>
                  <Input
                    id="sms-remark"
                    placeholder={t('sms_remark_placeholder', 'e.g. requested by owner on call')}
                    value={form.remark}
                    onChange={(e) => setForm({ ...form, remark: e.target.value })}
                  />
                </div>
              </div>

              <DialogFooter>
                <Button variant="outline" onClick={() => setAccessFor(null)} disabled={savingAccess}>
                  {t('cancel', 'Cancel')}
                </Button>
                <Button onClick={saveAccess} disabled={savingAccess} className="bg-blue-600 hover:bg-blue-700">
                  {savingAccess && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
                  {accessFor.isNew ? t('sms_give_sms', 'Give SMS') : t('save', 'Save')}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Give pack */}
      <Dialog open={Boolean(packFor)} onOpenChange={(open) => !savingPack && !open && setPackFor(null)}>
        <DialogContent className="sm:max-w-[460px] bg-white">
          {packFor && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Package className="h-5 w-5 text-blue-600" />
                  {t('sms_give_pack_to', 'Give SMS pack to {{name}}', { name: dairyLabel(packFor) })}
                </DialogTitle>
                <DialogDescription>
                  {t('sms_pack_now_left', 'Now left: {{sms}} SMS', {
                    sms: formatCount(packFor.sms_left ?? 0),
                  })}
                </DialogDescription>
              </DialogHeader>

              {!(packRate > 0) ? (
                <div className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
                  {t('sms_pack_needs_rate_long', 'This dairy sends at ₹0 per SMS. Set a rate with Edit first.')}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="pack-count">{t('sms_pack_size', 'Pack size (SMS)')}</Label>
                    <Input
                      id="pack-count"
                      inputMode="numeric"
                      value={packCount}
                      onChange={(e) => setPackCount(e.target.value.replace(/\D/g, ''))}
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {PACK_SIZES.map((size) => (
                        <button
                          key={size}
                          type="button"
                          onClick={() => setPackCount(String(size))}
                          className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                            packCount === String(size)
                              ? 'border-blue-600 bg-blue-50 text-blue-700'
                              : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {formatCount(size)}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
                    <div className="flex justify-between">
                      <span className="text-gray-600">
                        {formatCount(packValid ? packCountNumber : 0)} SMS × {formatRate(packRate)}
                      </span>
                      <span className="font-semibold text-gray-900">
                        {formatRupees(packAmount(packValid ? packCountNumber : 0, packRate))}
                      </span>
                    </div>
                    <div className="mt-1 flex justify-between text-xs text-gray-500">
                      <span>{t('sms_left_after', 'Left after this pack')}</span>
                      <span>
                        {formatCount((packFor.sms_left ?? 0) + (packValid ? packCountNumber : 0))} SMS
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="pack-ref">{t('sms_receipt_no', 'Receipt / payment ref')}</Label>
                      <Input
                        id="pack-ref"
                        value={packReference}
                        onChange={(e) => setPackReference(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pack-remark">{t('remark', 'Remark')}</Label>
                      <Input
                        id="pack-remark"
                        value={packRemark}
                        onChange={(e) => setPackRemark(e.target.value)}
                      />
                    </div>
                  </div>
                  <p className="text-xs text-gray-500">
                    {t(
                      'sms_pack_rate_note',
                      'The pack is kept as its rupee value. If you change the rate later, SMS left is worked out at the new rate.'
                    )}
                  </p>
                </div>
              )}

              <DialogFooter>
                <Button variant="outline" onClick={() => setPackFor(null)} disabled={savingPack}>
                  {t('cancel', 'Cancel')}
                </Button>
                <Button
                  onClick={givePack}
                  disabled={savingPack || !(packRate > 0) || !packValid}
                  className="bg-blue-600 hover:bg-blue-700"
                >
                  {savingPack && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
                  {t('sms_give_pack', 'Give pack')}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Pause / resume */}
      <Dialog open={Boolean(pauseFor)} onOpenChange={(open) => !savingPause && !open && setPauseFor(null)}>
        <DialogContent className="sm:max-w-[420px] bg-white">
          {pauseFor && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {pauseFor.access_active
                    ? t('sms_pause_title', 'Pause SMS for {{name}}?', { name: dairyLabel(pauseFor) })
                    : t('sms_resume_title', 'Resume SMS for {{name}}?', { name: dairyLabel(pauseFor) })}
                </DialogTitle>
                <DialogDescription>
                  {pauseFor.access_active
                    ? t('sms_pause_body', 'No SMS will go to its farmers until you resume. The pack left is kept.')
                    : t('sms_resume_body', 'SMS will go out again from the next collection entry.')}
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={() => setPauseFor(null)} disabled={savingPause}>
                  {t('cancel', 'Cancel')}
                </Button>
                <Button
                  onClick={togglePause}
                  disabled={savingPause}
                  className={pauseFor.access_active ? 'bg-amber-600 hover:bg-amber-700' : 'bg-green-600 hover:bg-green-700'}
                >
                  {savingPause && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
                  {pauseFor.access_active ? t('pause', 'Pause') : t('resume', 'Resume')}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Pack history */}
      <Dialog open={Boolean(historyFor)} onOpenChange={(open) => !open && setHistoryFor(null)}>
        <DialogContent className="sm:max-w-[720px] bg-white">
          {historyFor && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Wallet className="h-5 w-5 text-blue-600" />
                  {t('sms_packs_given_to', 'Packs given to {{name}}', { name: dairyLabel(historyFor) })}
                </DialogTitle>
                <DialogDescription>
                  {t('sms_total_given', 'Total given: {{amount}}', { amount: formatRupees(historyFor.total_credited) })}
                </DialogDescription>
              </DialogHeader>
              <div className="max-h-[420px] overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('date', 'Date')}</TableHead>
                      <TableHead>{t('sms_pack', 'Pack')}</TableHead>
                      <TableHead className="text-right">{t('amount', 'Amount')}</TableHead>
                      <TableHead className="text-right">{t('sms_balance_after', 'Balance after')}</TableHead>
                      <TableHead>{t('sms_given_by', 'Given by')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {historyLoading ? (
                      <TableRow>
                        <TableCell colSpan={5} className="h-24 text-center">
                          <Loader2 className="h-5 w-5 animate-spin text-blue-600 mx-auto" />
                        </TableCell>
                      </TableRow>
                    ) : history.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="h-24 text-center text-gray-500">
                          {t('sms_no_packs', 'No packs given yet')}
                        </TableCell>
                      </TableRow>
                    ) : (
                      history.map((row) => (
                        <TableRow key={row.id}>
                          <TableCell className="whitespace-nowrap">{formatDate(row.created_at)}</TableCell>
                          <TableCell>
                            <div>{row.remark || '-'}</div>
                            {row.reference && <div className="text-xs text-gray-500">{row.reference}</div>}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{formatRupees(row.amount)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatRupees(row.balance_after)}</TableCell>
                          <TableCell>{row.created_by || '-'}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default SmsManagement;
