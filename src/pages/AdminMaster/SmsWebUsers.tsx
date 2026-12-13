import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { History, Loader2, Plus, Search, Wallet } from 'lucide-react';
import { smsWalletApi, WebUserSms, WebUserSmsHistory } from '@/services/smsWalletApi';
import { ChangeForm, changeError, matchesWebUser, walletStatus } from '@/utils/smsWallet';
import { formatCount, formatRupees } from '@/utils/smsAccess';
import SmsPacks from './SmsPacks';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

// Admin -> SMS Management -> Web users. Each web user account has an SMS wallet that
// pays for the SMS sent to a VLC's owner after the analyser step. They buy SMS online
// (SmsPacks), or pay us another way and the SMS are added here by hand.

const COUNTS = [500, 1000, 2000, 5000];
const EMPTY_FORM: ChangeForm & { reference: string } = {
  mode: 'add', count: '1000', amountPaid: '', remark: '', reference: '',
};

const errorMessage = (error: unknown, fallback: string): string =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

const userLabel = (u: WebUserSms) => u.name || u.email || `#${u.web_user_id}`;

const SmsWebUsers: React.FC<{ refreshKey: number }> = ({ refreshKey }) => {
  const { t } = useTranslation();

  const [users, setUsers] = useState<WebUserSms[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [switching, setSwitching] = useState<number | null>(null);

  const [changeFor, setChangeFor] = useState<WebUserSms | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const [historyFor, setHistoryFor] = useState<WebUserSms | null>(null);
  const [history, setHistory] = useState<WebUserSmsHistory[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await smsWalletApi.getWebUsers();
      setUsers(Array.isArray(data?.data) ? data.data : []);
      setLoadError(null);
    } catch (error) {
      setLoadError(errorMessage(error, t('sms_web_users_failed', 'Failed to load web users')));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { load(); }, [load, refreshKey]);

  const visible = useMemo(() => users.filter((u) => matchesWebUser(u, search)), [users, search]);

  const toggle = async (user: WebUserSms, on: boolean) => {
    setSwitching(user.web_user_id);
    try {
      await smsWalletApi.setActive(user.web_user_id, on);
      setUsers((list) => list.map((u) => (u.web_user_id === user.web_user_id ? { ...u, is_active: on } : u)));
      toast.success(on
        ? t('sms_wallet_on', 'SMS switched ON for {{name}}', { name: userLabel(user) })
        : t('sms_wallet_off', 'SMS switched OFF for {{name}}', { name: userLabel(user) }));
    } catch (error) {
      toast.error(errorMessage(error, t('sms_wallet_switch_failed', 'Could not switch SMS')));
    } finally {
      setSwitching(null);
    }
  };

  const openChange = (user: WebUserSms) => {
    setChangeFor(user);
    setForm(EMPTY_FORM);
  };

  const removing = form.mode === 'remove';
  const count = Number(form.count) || 0;
  const left = changeFor?.sms_left ?? 0;

  const saveChange = async () => {
    if (!changeFor) return;
    const problem = changeError(form, left);
    if (problem) {
      toast.error(problem);
      return;
    }
    setSaving(true);
    try {
      const { data } = await smsWalletApi.changeBalance(changeFor.web_user_id, {
        sms_count: removing ? -count : count,
        amount_paid: removing || form.amountPaid.trim() === '' ? null : Number(form.amountPaid),
        reference: form.reference.trim() || null,
        remark: form.remark.trim() || null,
      });
      toast.success(t('sms_wallet_updated', '{{name}} now has {{sms}} SMS', {
        name: userLabel(changeFor),
        sms: formatCount(data.sms_left),
      }));
      setChangeFor(null);
      load();
    } catch (error) {
      toast.error(errorMessage(error, t('sms_wallet_update_failed', 'Failed to update the wallet')));
    } finally {
      setSaving(false);
    }
  };

  const openHistory = async (user: WebUserSms) => {
    setHistoryFor(user);
    setHistory([]);
    setHistoryLoading(true);
    try {
      const { data } = await smsWalletApi.getHistory(user.web_user_id);
      setHistory(Array.isArray(data?.data) ? data.data : []);
    } catch (error) {
      toast.error(errorMessage(error, t('sms_history_failed', 'Failed to load history')));
    } finally {
      setHistoryLoading(false);
    }
  };

  return (
    <>
      <SmsPacks refreshKey={refreshKey} />

      <div className="flex flex-wrap items-center gap-4 mb-6">
        <div className="relative max-w-sm w-full">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <Input
            placeholder={t('sms_web_user_search', 'Search name, mobile or email...')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8"
          />
        </div>
        <span className="text-sm text-gray-500">
          {t('sms_web_users_hint', 'Pays for the SMS to a VLC’s owner after the analyser step. 1 SMS per sample.')}
        </span>
      </div>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="font-semibold">{t('web_user', 'Web user')}</TableHead>
              <TableHead className="font-semibold text-right">{t('vlcs', 'VLCs')}</TableHead>
              <TableHead className="font-semibold">{t('status', 'Status')}</TableHead>
              <TableHead className="font-semibold text-right">{t('sms_left', 'SMS left')}</TableHead>
              <TableHead className="font-semibold text-right">{t('sms_used_this_month', 'Used this month')}</TableHead>
              <TableHead className="font-semibold text-right">{t('sms_total_added', 'Total added')}</TableHead>
              <TableHead className="font-semibold text-center">{t('sms_on_off', 'ON / OFF')}</TableHead>
              <TableHead className="font-semibold text-right">{t('action', 'Action')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && users.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="h-32 text-center">
                  <Loader2 className="h-6 w-6 animate-spin text-blue-600 mx-auto" />
                </TableCell>
              </TableRow>
            ) : loadError || visible.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className={`h-32 text-center ${loadError ? 'text-red-600' : 'text-gray-500'}`}>
                  {loadError || t('sms_no_web_users', 'No web users match your search')}
                </TableCell>
              </TableRow>
            ) : (
              visible.map((u) => {
                const status = walletStatus(u);
                return (
                  <TableRow key={u.web_user_id} className="hover:bg-gray-50">
                    <TableCell>
                      <div className="font-medium text-gray-900">{userLabel(u)}</div>
                      <div className="text-xs text-gray-500">
                        {[`#${u.web_user_id}`, u.mobile_number, u.email].filter(Boolean).join(' · ')}
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatCount(u.vlc_count)}</TableCell>
                    <TableCell>
                      <span className={`inline-flex whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium ${status.className}`}>
                        {t(`sms_wallet_status_${status.key}`, status.label)}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-medium">
                      {u.has_wallet ? formatCount(u.sms_left) : '—'}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{u.has_wallet ? formatCount(u.used_this_month) : '—'}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {u.has_wallet ? (
                        <>
                          <div>{formatCount(u.total_added)}</div>
                          <div className="text-xs text-gray-500">
                            {formatRupees(u.total_paid)} {t('sms_paid', 'paid')}
                          </div>
                        </>
                      ) : '—'}
                    </TableCell>
                    <TableCell className="text-center">
                      <Switch
                        checked={u.has_wallet && u.is_active}
                        disabled={!u.has_wallet || switching === u.web_user_id}
                        onCheckedChange={(on) => toggle(u, on)}
                        aria-label={t('sms_switch_for', 'SMS for {{name}}', { name: userLabel(u) })}
                        title={u.has_wallet ? undefined : t('sms_add_first', 'Add SMS first')}
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" className="bg-blue-600 hover:bg-blue-700" onClick={() => openChange(u)}>
                          <Plus className="h-4 w-4 mr-1" />
                          {t('sms_add', 'Add SMS')}
                        </Button>
                        {u.has_wallet && (
                          <Button size="sm" variant="outline" title={t('history', 'History')} onClick={() => openHistory(u)}>
                            <History className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {/* Add / remove SMS */}
      <Dialog open={Boolean(changeFor)} onOpenChange={(open) => !saving && !open && setChangeFor(null)}>
        <DialogContent className="sm:max-w-[460px] bg-white">
          {changeFor && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Wallet className="h-5 w-5 text-blue-600" />
                  {t('sms_wallet_of', 'SMS wallet of {{name}}', { name: userLabel(changeFor) })}
                </DialogTitle>
                <DialogDescription>
                  {t('sms_wallet_now_left', 'Now left: {{sms}} SMS', { sms: formatCount(left) })}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                {left > 0 && (
                  <div className="inline-flex rounded-lg border border-slate-200 p-0.5">
                    {(['add', 'remove'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setForm({ ...form, mode })}
                        className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                          form.mode === mode ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {mode === 'add' ? t('sms_add', 'Add SMS') : t('sms_remove', 'Remove SMS')}
                      </button>
                    ))}
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="wallet-count">{t('sms_number', 'Number of SMS')}</Label>
                  <Input
                    id="wallet-count"
                    inputMode="numeric"
                    maxLength={7}
                    value={form.count}
                    onChange={(e) => setForm({ ...form, count: e.target.value.replace(/\D/g, '') })}
                  />
                  {!removing && (
                    <div className="flex flex-wrap gap-1.5">
                      {COUNTS.map((size) => (
                        <button
                          key={size}
                          type="button"
                          onClick={() => setForm({ ...form, count: String(size) })}
                          className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                            form.count === String(size)
                              ? 'border-blue-600 bg-blue-50 text-blue-700'
                              : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {formatCount(size)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {!removing && (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="wallet-paid">{t('sms_amount_paid', 'Amount paid (₹)')}</Label>
                      <Input
                        id="wallet-paid"
                        inputMode="decimal"
                        value={form.amountPaid}
                        onChange={(e) => setForm({ ...form, amountPaid: e.target.value.replace(/[^0-9.]/g, '') })}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="wallet-ref">{t('sms_receipt_no', 'Receipt / payment ref')}</Label>
                      <Input
                        id="wallet-ref"
                        maxLength={100}
                        value={form.reference}
                        onChange={(e) => setForm({ ...form, reference: e.target.value })}
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="wallet-remark">
                    {removing ? t('sms_remove_reason', 'Why are they removed?') : t('remark', 'Remark')}
                  </Label>
                  <Input
                    id="wallet-remark"
                    maxLength={255}
                    value={form.remark}
                    onChange={(e) => setForm({ ...form, remark: e.target.value })}
                  />
                </div>

                <div className="flex justify-between rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
                  <span className="text-gray-600">{t('sms_left_after_change', 'Left after this')}</span>
                  <span className="font-semibold text-gray-900">
                    {formatCount(Math.max(0, removing ? left - count : left + count))} SMS
                  </span>
                </div>
              </div>

              <DialogFooter>
                <Button variant="outline" onClick={() => setChangeFor(null)} disabled={saving}>
                  {t('cancel', 'Cancel')}
                </Button>
                <Button
                  onClick={saveChange}
                  disabled={saving}
                  className={removing ? 'bg-amber-600 hover:bg-amber-700' : 'bg-blue-600 hover:bg-blue-700'}
                >
                  {saving && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
                  {removing ? t('sms_remove', 'Remove SMS') : t('sms_add', 'Add SMS')}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* History */}
      <Dialog open={Boolean(historyFor)} onOpenChange={(open) => !open && setHistoryFor(null)}>
        <DialogContent className="sm:max-w-[720px] bg-white">
          {historyFor && (
            <>
              <DialogHeader>
                <DialogTitle>{t('sms_added_to', 'SMS added to {{name}}', { name: userLabel(historyFor) })}</DialogTitle>
                <DialogDescription>
                  {t('sms_total_paid', 'Total paid: {{amount}}', { amount: formatRupees(historyFor.total_paid) })}
                </DialogDescription>
              </DialogHeader>
              <div className="max-h-[420px] overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('date', 'Date')}</TableHead>
                      <TableHead className="text-right">SMS</TableHead>
                      <TableHead className="text-right">{t('sms_paid_header', 'Paid')}</TableHead>
                      <TableHead className="text-right">{t('sms_left_after_header', 'Left after')}</TableHead>
                      <TableHead>{t('remark', 'Remark')}</TableHead>
                      <TableHead>{t('sms_given_by', 'Given by')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {historyLoading || history.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="h-24 text-center text-gray-500">
                          {historyLoading
                            ? <Loader2 className="h-5 w-5 animate-spin text-blue-600 mx-auto" />
                            : t('sms_nothing_added', 'Nothing added yet')}
                        </TableCell>
                      </TableRow>
                    ) : (
                      history.map((row) => (
                        <TableRow key={row.id}>
                          <TableCell className="whitespace-nowrap">{new Date(row.created_at).toLocaleString()}</TableCell>
                          <TableCell className={`text-right tabular-nums font-medium ${row.sms_count < 0 ? 'text-red-600' : 'text-green-700'}`}>
                            {row.sms_count > 0 ? '+' : ''}{formatCount(row.sms_count)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {row.amount_paid === null ? '—' : formatRupees(row.amount_paid)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{formatCount(row.balance_after)}</TableCell>
                          <TableCell>
                            <div>{row.remark || '-'}</div>
                            {row.reference && <div className="text-xs text-gray-500">{row.reference}</div>}
                          </TableCell>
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
    </>
  );
};

export default SmsWebUsers;
