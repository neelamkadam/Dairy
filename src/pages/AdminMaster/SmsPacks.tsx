import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { Loader2, Package, Pencil, Plus } from 'lucide-react';
import { smsWalletApi, SmsPack, SmsPackList } from '@/services/smsWalletApi';
import { packError, withGst } from '@/utils/smsWallet';
import { formatCount, formatRate, formatRupees } from '@/utils/smsAccess';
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

// Admin -> SMS Management -> Web users: the packs web users can buy online. Their
// payment adds the SMS by itself; Add SMS in the list below is for money received
// any other way.

const errorMessage = (error: unknown, fallback: string): string =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

const SmsPacks: React.FC<{ refreshKey: number }> = ({ refreshKey }) => {
  const { t } = useTranslation();
  const [list, setList] = useState<SmsPackList | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [switching, setSwitching] = useState<number | null>(null);

  const [editing, setEditing] = useState<SmsPack | 'new' | null>(null);
  const [form, setForm] = useState({ count: '', price: '' });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await smsWalletApi.getPacks();
      setList(data.data);
      setLoadError(null);
    } catch (error) {
      setLoadError(errorMessage(error, t('sms_packs_failed', 'Failed to load SMS packs')));
    }
  }, [t]);

  useEffect(() => { load(); }, [load, refreshKey]);

  const open = (pack: SmsPack | 'new') => {
    setEditing(pack);
    setForm(pack === 'new' ? { count: '', price: '' } : { count: String(pack.sms_count), price: String(pack.price) });
  };

  const save = async () => {
    if (!editing) return;
    const problem = packError(form);
    if (problem) {
      toast.error(problem);
      return;
    }
    const values = { sms_count: Number(form.count), price: Number(form.price) };
    setSaving(true);
    try {
      if (editing === 'new') await smsWalletApi.addPack(values);
      else await smsWalletApi.savePack(editing.id, { ...values, is_active: editing.is_active ? 1 : 0 });
      toast.success(t('sms_pack_saved', 'SMS pack saved'));
      setEditing(null);
      load();
    } catch (error) {
      toast.error(errorMessage(error, t('sms_pack_save_failed', 'Failed to save the SMS pack')));
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (pack: SmsPack, on: boolean) => {
    setSwitching(pack.id);
    try {
      await smsWalletApi.savePack(pack.id, { sms_count: pack.sms_count, price: pack.price, is_active: on ? 1 : 0 });
      await load();
    } catch (error) {
      toast.error(errorMessage(error, t('sms_pack_save_failed', 'Failed to save the SMS pack')));
    } finally {
      setSwitching(null);
    }
  };

  // Who can buy right now, which is the first thing to know when a web user says
  // there is no Buy SMS button.
  const notice = !list ? null
    : list.mode === 'off' ? t('sms_pay_off', 'Online payment is off: the Razorpay keys are not set on the server.')
    : list.mode === 'test'
      ? list.test_web_users.length > 0
        ? t('sms_pay_test', 'Razorpay is in TEST mode, so no real money comes in. Only these web users see Buy SMS: {{ids}}.', {
            ids: list.test_web_users.map((id) => `#${id}`).join(', '),
          })
        : t('sms_pay_test_nobody', 'Razorpay is in TEST mode and nobody can buy yet. Put the web user ids that may test in RAZORPAY_TEST_WEB_USERS on the server.')
    : !list.webhook_ready
      ? t('sms_pay_no_webhook', 'The Razorpay webhook is not set up. If a web user closes the page while paying, their SMS come up to 10 minutes late.')
      : null;

  const gstPercent = list?.gst_percent ?? 18;
  const typedPrice = Number(form.price) || 0;
  const cost = withGst(typedPrice, gstPercent);

  return (
    <section className="mb-6 rounded-lg border border-slate-200 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 font-semibold text-gray-900">
            <Package className="h-4 w-4 text-blue-600" />
            {t('sms_packs_on_sale', 'SMS packs sold online')}
            {list?.mode === 'live' && (
              <span className="rounded-md border border-green-200 bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700">
                {t('sms_pay_live', 'Payments live')}
              </span>
            )}
          </h3>
          <p className="text-sm text-gray-500">
            {t('sms_packs_hint', 'Web users pay in General Settings and the SMS are added automatically.')}
          </p>
        </div>
        {list && (
          <Button size="sm" className="bg-blue-600 hover:bg-blue-700" onClick={() => open('new')}>
            <Plus className="h-4 w-4 mr-1" />
            {t('sms_pack_add', 'Add pack')}
          </Button>
        )}
      </div>

      {loadError && <p className="mt-3 text-sm text-red-600">{loadError}</p>}
      {notice && <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">{notice}</p>}

      {list && (
        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {list.packs.length === 0 && (
            <p className="text-sm text-gray-500 sm:col-span-2 lg:col-span-4">
              {t('sms_packs_none', 'No packs yet. Web users see Buy SMS once there is one.')}
            </p>
          )}
          {list.packs.map((pack) => (
            <div key={pack.id} className={`rounded-lg border border-slate-200 p-3 ${pack.is_active ? '' : 'bg-slate-50'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className={`font-semibold ${pack.is_active ? 'text-gray-900' : 'text-gray-400'}`}>
                  {formatCount(pack.sms_count)} SMS
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm" variant="ghost" className="h-7 w-7 p-0 text-gray-500"
                    title={t('edit', 'Edit')} aria-label={t('edit', 'Edit')} onClick={() => open(pack)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Switch
                    checked={pack.is_active}
                    disabled={switching === pack.id}
                    onCheckedChange={(on) => toggle(pack, on)}
                    aria-label={t('sms_pack_on_sale', '{{sms}} SMS on sale', { sms: formatCount(pack.sms_count) })}
                  />
                </div>
              </div>
              <div className="mt-1 text-sm tabular-nums text-gray-600">
                {formatRupees(pack.price)} + {formatRupees(pack.gst_amount)} GST ={' '}
                <span className="font-medium text-gray-900">{formatRupees(pack.total_amount)}</span>
              </div>
              <div className="text-xs text-gray-500">
                {t('sms_rate_each', '{{rate}} per SMS', { rate: formatRate(pack.price / pack.sms_count) })}
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={Boolean(editing)} onOpenChange={(isOpen) => !saving && !isOpen && setEditing(null)}>
        <DialogContent className="sm:max-w-[420px] bg-white">
          <DialogHeader>
            <DialogTitle>
              {editing === 'new' ? t('sms_pack_add', 'Add pack') : t('sms_pack_edit', 'Edit pack')}
            </DialogTitle>
            <DialogDescription>
              {t('sms_pack_edit_hint', 'A change applies to the next purchase. SMS already bought stay as they are.')}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="online-pack-count">{t('sms_number', 'Number of SMS')}</Label>
                <Input
                  id="online-pack-count" inputMode="numeric" maxLength={7} value={form.count}
                  onChange={(e) => setForm({ ...form, count: e.target.value.replace(/\D/g, '') })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="online-pack-price">{t('sms_pack_price', 'Price before GST (₹)')}</Label>
                <Input
                  id="online-pack-price" inputMode="decimal" maxLength={10} value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value.replace(/[^0-9.]/g, '') })}
                />
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
              <div className="flex justify-between text-gray-600">
                <span>GST {gstPercent}%</span>
                <span className="tabular-nums">{formatRupees(cost.gst)}</span>
              </div>
              <div className="mt-1 flex justify-between font-semibold text-gray-900">
                <span>{t('sms_web_user_pays', 'Web user pays')}</span>
                <span className="tabular-nums">{formatRupees(cost.total)}</span>
              </div>
              {Number(form.count) > 0 && typedPrice > 0 && (
                <div className="mt-1 text-xs text-gray-500">
                  {t('sms_rate_each', '{{rate}} per SMS', { rate: formatRate(typedPrice / Number(form.count)) })}
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)} disabled={saving}>{t('cancel', 'Cancel')}</Button>
            <Button className="bg-blue-600 hover:bg-blue-700" onClick={save} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
              {t('save', 'Save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
};

export default SmsPacks;
