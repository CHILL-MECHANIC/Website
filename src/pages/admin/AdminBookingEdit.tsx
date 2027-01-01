import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ArrowLeft, Banknote, ChevronsUpDown, Loader2, Plus, Save, Smartphone, Trash2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAdmin } from '@/hooks/useAdmin';
import { useToast } from '@/hooks/use-toast';
import { AdminSidebar } from '@/components/admin/AdminSidebar';
import { BillSummary, money, useBookingBill } from '@/components/admin/BookingBillPanel';
import { adminApi, loadCatalog } from '@/components/admin/adminApi';
import { FIRST100, couponDiscount, first100Discount, getCoupon, normalizeCoupon } from '@/data/coupons';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

// Full-page booking editor: services and parts (both are booking_items lines), visit details, and
// the bill that goes to the customer's app. Reads use the same untyped client as the other admin pages; every write goes
// through the secured /api/admin/booking endpoint, which recomputes all money.
const db = supabase as unknown as SupabaseClient;

const TIME_SLOTS = [
  '09:00 AM', '10:00 AM', '11:00 AM', '12:00 PM', '01:00 PM', '02:00 PM', '03:00 PM',
  '04:00 PM', '05:00 PM', '06:00 PM', '07:00 PM', '08:00 PM', '09:00 PM'
];
const STATUSES = ['pending', 'assigned', 'accepted', 'in_progress', 'completed', 'cancelled'] as const;
const PAYMENT_STATUSES = ['pending', 'paid', 'pay_later'] as const;
const NO_TECHNICIAN = 'none';

const schema = z.object({
  customer_name: z.string().trim().max(100),
  alternate_phone: z.string().trim().refine(p => !p || /^(\+?91|0)?\d{10}$/.test(p.replace(/[\s-]/g, '')), 'Alternate number must be a 10 digit mobile number'),
  booking_date: z.string().min(1, 'Pick a booking date'),
  booking_time: z.string().min(1, 'Pick a time slot'),
  status: z.enum(STATUSES),
  payment_status: z.enum(PAYMENT_STATUSES),
  technician_id: z.string(),
  address: z.string().trim().min(1, 'Address is required'),
  city: z.string().trim(),
  pincode: z.string().trim().max(10),
  landmark: z.string().trim(),
  special_instructions: z.string().trim(),
  items: z.array(z.object({
    id: z.string().optional(),
    service_name: z.string().trim().min(1, 'Every service needs a name'),
    quantity: z.number({ invalid_type_error: 'Enter a quantity' }).int('Quantity must be a whole number').min(1, 'Quantity must be at least 1'),
    price: z.number({ invalid_type_error: 'Enter a price' }).min(0, 'Price cannot be negative'),
  })).min(1, 'A booking needs at least one service'),
  coupon_code: z.string().trim().max(40),
  confirmPaidChange: z.boolean(),
  notifyCustomer: z.boolean(),
});
type FormValues = z.infer<typeof schema>;
interface Option { id: string; name: string; price?: number; service_type?: string }

const pretty = (s: string) => s.replace('_', ' ').replace(/^\w/, c => c.toUpperCase());

// Same tints as the admin dashboard, so status is readable at a glance.
const BOOKING_STATUS_STYLE: Record<string, string> = {
  pending: 'border-amber-200 bg-amber-50 text-amber-800',
  assigned: 'border-blue-200 bg-blue-50 text-blue-800',
  accepted: 'border-blue-200 bg-blue-50 text-blue-800',
  in_progress: 'border-indigo-200 bg-indigo-50 text-indigo-800',
  completed: 'border-green-200 bg-green-50 text-green-800',
  cancelled: 'border-gray-200 bg-gray-100 text-gray-600',
};
const PAYMENT_STATUS_STYLE: Record<string, string> = {
  paid: 'border-green-300 bg-green-100 text-green-800',
  pay_later: 'border-blue-300 bg-blue-100 text-blue-800',
  pending: 'border-orange-300 bg-orange-100 text-orange-800',
};
const paymentLabel = (status: string) =>
  status === 'paid' ? 'Paid' : status === 'pay_later' ? 'Pay Later' : status === 'pending' ? 'Pending' : pretty(status);
const withCurrent = (list: readonly string[], current?: string) =>
  current && !list.includes(current) ? [current, ...list] : [...list];

// First validation message anywhere in react-hook-form's nested error object.
const firstMessage = (e: unknown): string => {
  if (!e || typeof e !== 'object') return '';
  if ('message' in e && typeof (e as { message?: unknown }).message === 'string') return (e as { message: string }).message;
  for (const child of Object.values(e)) { const m = firstMessage(child); if (m) return m; }
  return '';
};

function Section({ id, title, hint, children }: { id?: string; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-4 rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-base font-semibold text-gray-900">{title}</h2>
        {hint && <p className="text-xs text-gray-500">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

const groupBy = (list: Option[]) =>
  [...list.reduce((m, o) => m.set(o.service_type || 'Other', [...(m.get(o.service_type || 'Other') || []), o]), new Map<string, Option[]>())];

/** Searchable dropdown of catalogue rows, grouped by service_type. Picking one adds it to the booking. */
function Picker({ label, placeholder, empty, options, onPick }: { label: string; placeholder: string; empty: string; options: Option[]; onPick: (o: Option) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" role="combobox" aria-expanded={open} className="w-full justify-between bg-white font-normal">
          {label}<ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] min-w-[18rem] p-0">
        <Command>
          <CommandInput placeholder={placeholder} />
          <CommandList>
            <CommandEmpty>{empty}</CommandEmpty>
            {groupBy(options).map(([group, list]) => (
              <CommandGroup key={group} heading={pretty(group)}>
                {list.map(o => (
                  <CommandItem key={o.id} value={`${o.name} ${group} ${o.id}`} onSelect={() => { onPick(o); setOpen(false); }}>
                    <span className="min-w-0 flex-1 truncate">{o.name}</span>
                    <span className="ml-3 shrink-0 tabular-nums text-gray-600">{o.price === undefined ? 'Price on site' : money(o.price)}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export default function AdminBookingEdit() {
  const { bookingId = '' } = useParams();
  const [searchParams] = useSearchParams();
  const recreateRequested = searchParams.get('recreate') === '1';
  const navigate = useNavigate();
  const { toast } = useToast();
  const { isAdmin, loading: adminLoading } = useAdmin();
  const bill = useBookingBill(bookingId);

  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [technicians, setTechnicians] = useState<Option[]>([]);
  const [services, setServices] = useState<Option[]>([]);
  const [parts, setParts] = useState<Option[]>([]);
  const [customer, setCustomer] = useState({ name: '', phone: '' });
  const [mapUrl, setMapUrl] = useState('');
  const [partsError, setPartsError] = useState('');
  const [meta, setMeta] = useState({ tax: 0, bundle: 0, coupon: 0, paid: false, adminCreated: false, cancelled: false });
  const [initial, setInitial] = useState<FormValues | null>(null);
  const [collectedVia, setCollectedVia] = useState<'cash' | 'upi' | null>(null);
  const [savedCollectedVia, setSavedCollectedVia] = useState<'cash' | 'upi' | null>(null);
  const [collectOpen, setCollectOpen] = useState(false);
  const [serverNote, setServerNote] = useState('');

  const form = useForm<FormValues>({ resolver: zodResolver(schema) });
  const { register, control, watch, setValue, handleSubmit, reset, formState: { errors } } = form;
  const { fields, append, remove } = useFieldArray({ control, name: 'items' });

  useEffect(() => {
    if (!adminLoading && !isAdmin) navigate('/');
  }, [isAdmin, adminLoading, navigate]);

  // Fresh copy from the database, on open and after every save (saving replaces item ids).
  const load = useCallback(async () => {
    const [bookingRes, itemsRes] = await Promise.all([
      db.from('bookings').select('*').eq('id', bookingId).single(),
      db.from('booking_items').select('*').eq('booking_id', bookingId).order('created_at'),
    ]);
    const error = bookingRes.error || itemsRes.error;
    if (error || !bookingRes.data) {
      setLoadError(error?.message || 'Booking not found');
      return;
    }
    const b = bookingRes.data;
    const { data: profile } = await db.from('profiles').select('*').eq('user_id', b.user_id).maybeSingle();
    const values: FormValues = {
      customer_name: profile?.full_name || '',
      alternate_phone: profile?.alternate_phone || '',
      booking_date: b.booking_date || '',
      booking_time: b.booking_time || '',
      status: recreateRequested && b.status === 'cancelled' ? 'pending' : (b.status || 'pending'),
      payment_status: b.payment_status || 'pending',
      technician_id: b.technician_id || NO_TECHNICIAN,
      address: b.address || b.service_address || '',
      city: b.city || '',
      pincode: b.pincode || '',
      landmark: b.landmark || '',
      special_instructions: b.special_instructions || '',
      items: (itemsRes.data || []).map((i: { id: string; service_name: string | null; quantity: number | null; price: number | null }) => ({
        id: i.id, service_name: i.service_name || '', quantity: Number(i.quantity || 1), price: Number(i.price || 0),
      })),
      coupon_code: b.coupon_code || '',
      confirmPaidChange: false,
      notifyCustomer: false,
    };
    setMapUrl(b.latitude != null && b.longitude != null ? `https://www.google.com/maps?q=${b.latitude},${b.longitude}` : '');
    reset(values);
    setInitial(values);
    setCustomer({ name: profile?.full_name || '', phone: profile?.phone || '' });
    setMeta({ tax: Number(b.service_tax || 0), bundle: Number(b.bundle_discount || 0), coupon: Number(b.coupon_discount || 0), paid: b.payment_status === 'paid', adminCreated: !!b.created_by_admin, cancelled: b.status === 'cancelled' });
    const via = b.collected_via === 'cash' || b.collected_via === 'upi' ? b.collected_via : null;
    setCollectedVia(via);
    setSavedCollectedVia(via);
    setLoaded(true);
  }, [bookingId, recreateRequested, reset]);

  useEffect(() => {
    if (!isAdmin || !bookingId) return;
    load();
    Promise.all([
      db.from('technicians').select('id, name').order('name'),
      db.from('services').select('id, name, price, service_type').order('service_type').order('name'),
    ]).then(([techRes, servicesRes]) => {
      setTechnicians((techRes.data || []) as Option[]);
      setServices(Array.from(new Map((servicesRes.data || []).map((s: Option) => [s.id, s])).values()));
    });
    // Rate card parts (service_parts; RLS hides it from the browser, so via the admin API). Price-on-site parts come in at ₹0 for the admin to fill.
    loadCatalog().then(
      list => { setParts(list.map(p => ({ id: p.id, name: p.name, price: p.price ?? undefined, service_type: [p.category, p.section].filter(Boolean).join(' · ') }))); setPartsError(''); },
      (e: unknown) => setPartsError(e instanceof Error ? e.message : 'Could not load parts'),
    );
  }, [isAdmin, bookingId, load]);

  const v = watch();
  const itemsTotal = (v.items || []).reduce((sum, i) => sum + (Number(i.price) || 0) * (Number(i.quantity) || 0), 0);
  // Mirrors the server rule: admin-created bookings carry no GST, others keep the stored tax.
  const tax = meta.adminCreated ? 0 : meta.tax;
  const bundle = Math.min(meta.bundle, itemsTotal);
  // Coupon preview with the cart's rules (api/_lib/coupons.ts); the server recomputes on save.
  const couponCode = normalizeCoupon(v.coupon_code);
  const couponChanged = !!initial && couponCode !== normalizeCoupon(initial.coupon_code);
  const couponPreview = !couponChanged ? Math.min(meta.coupon, itemsTotal - bundle)
    : !couponCode ? 0
    : couponCode === FIRST100.code ? first100Discount((v.items || []).map(i => Number(i.price) || 0), itemsTotal - bundle)
    : couponDiscount(couponCode, itemsTotal - bundle, (v.items || []).flatMap(i => Array(Number(i.quantity) || 0).fill(Number(i.price) || 0)));
  const couponError = couponChanged && couponCode && couponPreview <= 0
    ? (couponCode !== FIRST100.code && !getCoupon(couponCode) ? `${couponCode} is not a valid code.` : `${couponCode} doesn't apply to these services.`)
    : '';
  const coupon = couponError ? 0 : couponPreview;
  const servicesTotal = itemsTotal - bundle - coupon + tax;

  const moneyKey = (x: FormValues | null) => x && JSON.stringify([x.payment_status, normalizeCoupon(x.coupon_code), x.items.map(i => [i.id, i.price, i.quantity])]);
  const needsPaidConfirm = meta.paid && !!initial && moneyKey(v as FormValues) !== moneyKey(initial);
  const scheduleChanged = !!initial && (v.booking_date !== initial.booking_date || v.booking_time !== initial.booking_time || v.technician_id !== initial.technician_id);
  const dirty = useMemo(() => !!initial && (JSON.stringify({ ...v, confirmPaidChange: false }) !== JSON.stringify({ ...initial, confirmPaidChange: false }) || collectedVia !== savedCollectedVia), [v, initial, collectedVia, savedCollectedVia]);
  const recreating = loaded && meta.cancelled && recreateRequested;

  /** Saves the form. Returns true when the server accepted it. */
  const persist = async (values: FormValues): Promise<boolean> => {
    if (needsPaidConfirm && !values.confirmPaidChange) {
      toast({ title: 'Confirmation needed', description: 'Tick the box that confirms you are changing a paid booking.', variant: 'destructive' });
      return false;
    }
    if (initial?.customer_name && !values.customer_name) {
      toast({ title: 'Name is required', description: 'Enter the customer name.', variant: 'destructive' });
      return false;
    }
    if (couponError) {
      toast({ title: 'Check the coupon', description: couponError, variant: 'destructive' });
      return false;
    }
    if (recreating && values.status === 'cancelled') {
      toast({ title: 'Choose a new status', description: 'Save with Pending, or Discard to keep this booking cancelled.', variant: 'destructive' });
      return false;
    }
    if (values.status === 'cancelled' && !window.confirm('Cancel this booking? A cancelled booking cannot be edited again.')) return false;
    if (values.payment_status === 'paid' && initial?.payment_status !== 'paid' && collectedVia !== 'cash' && collectedVia !== 'upi') {
      toast({ title: 'Select Cash or Online', description: 'Choose how the payment was collected before marking this booking Paid.', variant: 'destructive' });
      return false;
    }
    if (values.status === 'completed' && initial?.status !== 'completed') {
      const methodSaved = collectedVia === 'cash' || collectedVia === 'upi' || initial?.payment_status === 'paid';
      if (values.payment_status !== 'paid' || !methodSaved) {
        toast({ title: 'Please update payment status before Service Completion.', variant: 'destructive' });
        return false;
      }
    }
    setSaving(true);
    setServerNote('');
    try {
      const data = await adminApi<{ totalsAdjusted?: boolean; serverTotals: { final_amount: number }; sms?: string; smsNote?: string; warning?: string }>('update', {
        body: {
          bookingId,
          booking_date: values.booking_date,
          booking_time: values.booking_time,
          status: values.status,
          payment_status: values.payment_status,
          ...(collectedVia && collectedVia !== savedCollectedVia ? { collected_via: collectedVia } : {}),
          technician_id: values.technician_id === NO_TECHNICIAN ? null : values.technician_id,
          address: values.address,
          city: values.city || null,
          pincode: values.pincode || null,
          landmark: values.landmark || null,
          special_instructions: values.special_instructions || null,
          items: values.items,
          ...(couponChanged ? { couponCode } : {}),
          ...(values.customer_name !== initial?.customer_name ? { customer_name: values.customer_name } : {}),
          ...(values.alternate_phone !== initial?.alternate_phone ? { alternate_phone: values.alternate_phone } : {}),
          expectedFinalAmount: servicesTotal,
          confirmPaidChange: values.confirmPaidChange,
          notifyCustomer: scheduleChanged && values.notifyCustomer,
          ...(recreating ? { recreate: true } : {}),
        },
      });
      const extras = [
        data.totalsAdjusted ? `The server total is ${money(data.serverTotals.final_amount)}, not ${money(servicesTotal)}. The server value was saved.` : '',
        data.sms === 'sent' ? 'Customer told about the new visit time by SMS.' : '',
        data.smsNote || '',
        data.warning || '',
      ].filter(Boolean).join(' ');
      toast({ title: recreating ? 'Booking recreated' : 'Booking saved', description: extras || (recreating ? 'The booking is active again.' : 'Your changes are saved.') });
      if (recreating) navigate(`/admin/bookings/${bookingId}`, { replace: true });
      await Promise.all([load(), bill.refresh()]);
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      setServerNote(message);
      toast({ title: 'Could not save booking', description: message, variant: 'destructive' });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const save = () => new Promise<boolean>(resolve => {
    handleSubmit(async values => resolve(await persist(values)), () => resolve(false))();
  });
  const saveIfDirty = () => (dirty ? save() : Promise.resolve(true));

  const addService = (s: Option) => append({ service_name: s.name, quantity: 1, price: Number(s.price || 0) });
  const leave = (e: React.MouseEvent) => {
    if (dirty && !window.confirm('You have unsaved changes. Leave without saving?')) e.preventDefault();
  };

  if (adminLoading || !isAdmin) {
    return <div className="flex min-h-screen items-center justify-center"><Loader2 className="h-8 w-8 animate-spin" aria-label="Loading" /></div>;
  }

  const firstError = firstMessage(errors);
  const locked = meta.cancelled && !recreating;

  return (
    <div className="flex min-h-screen bg-gray-50">
      <AdminSidebar />
      <main className="min-w-0 flex-1 p-4 pb-28 sm:p-6 lg:pb-6">
        <div className="mx-auto max-w-6xl">
          <Link to="/admin/bookings" onClick={leave} className="mb-3 inline-flex items-center gap-1.5 text-sm text-gray-600 hover:text-gray-900">
            <ArrowLeft className="h-4 w-4" aria-hidden /> Bookings
          </Link>
          <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
              <h1 className="truncate text-2xl font-bold text-gray-900">{customer.name || 'Edit booking'}</h1>
              <p className="mt-1 text-sm text-gray-600">
                <span className="font-mono">#{bookingId.slice(0, 8)}</span>
                {customer.phone && <> · {customer.phone}</>}
              </p>
            </div>
            {loaded && (
              <div className="flex items-end gap-4 sm:gap-5">
                <div>
                  <p className="mb-1 text-xs font-medium text-gray-500">Booking status</p>
                  <span className={`inline-flex whitespace-nowrap rounded-full border px-3 py-1.5 text-sm font-semibold ${BOOKING_STATUS_STYLE[v.status] || 'border-gray-200 bg-gray-100 text-gray-700'}`}>
                    {pretty(v.status)}
                  </span>
                </div>
                <div className="hidden h-12 w-px bg-gray-300 sm:block" aria-hidden />
                <div>
                  <p className="mb-1 text-xs font-medium text-gray-500">Payment status</p>
                  <span className={`inline-flex whitespace-nowrap rounded-full border px-3 py-1.5 text-sm font-semibold ${PAYMENT_STATUS_STYLE[v.payment_status] || 'border-gray-200 bg-gray-100 text-gray-700'}`}>
                    {paymentLabel(v.payment_status)}
                  </span>
                </div>
              </div>
            )}
          </header>

          {loadError ? (
            <p role="alert" className="rounded-lg bg-red-50 p-6 text-center text-sm text-red-700">Couldn't load this booking: {loadError}</p>
          ) : !loaded ? (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]" aria-busy="true" aria-label="Loading booking">
              <div className="space-y-6"><Skeleton className="h-80 rounded-xl" /><Skeleton className="h-64 rounded-xl" /></div>
              <div className="space-y-4"><Skeleton className="h-72 rounded-xl" /><Skeleton className="h-48 rounded-xl" /></div>
            </div>
          ) : (
            <form onSubmit={e => { e.preventDefault(); save(); }} className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
              <div className="min-w-0 space-y-6">
                {locked && (
                  <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-700">This booking is cancelled, so it can't be edited.</p>
                )}
                {recreating && (
                  <p role="status" className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">This booking is cancelled. Review the details, then Save to set it to Pending, or Discard to keep it cancelled.</p>
                )}

                <Section id="services" title="Services and parts" hint={fields.length ? `${fields.length} ${fields.length === 1 ? 'line' : 'lines'}` : undefined}>
                  <fieldset disabled={locked} className="space-y-4">
                    <legend className="sr-only">Services and parts on this booking</legend>
                    <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                      <div>
                        <p className="mb-1.5 text-xs font-medium text-gray-600">Services</p>
                        <Picker label="Add a service" placeholder="Search services" options={services} onPick={addService}
                          empty={services.length ? 'No service matches.' : 'Loading services...'} />
                      </div>
                      <div>
                        <p className="mb-1.5 text-xs font-medium text-gray-600">Parts (rate card)</p>
                        <Picker label="Add a part" placeholder="Search parts, e.g. capacitor" options={parts} onPick={addService}
                          empty={partsError ? 'Parts list not loaded.' : parts.length ? 'No part matches.' : 'Loading parts...'} />
                      </div>
                      <Button type="button" variant="outline" className="bg-white" onClick={() => append({ service_name: '', quantity: 1, price: 0 })}>
                        <Plus className="mr-1.5 h-4 w-4" />Custom
                      </Button>
                    </div>
                    {partsError && <p role="alert" className="text-sm text-red-600">Parts list not loaded: {partsError}</p>}

                    <div className="rounded-lg border border-gray-200">
                      {fields.length > 0 && (
                        <div className="hidden gap-2 border-b border-gray-200 bg-gray-50 px-3 py-2 text-xs font-medium text-gray-600 sm:flex">
                          <span className="flex-1">Service or part</span><span className="w-16">Qty</span><span className="w-24">Unit price</span><span className="w-24 text-right">Line total</span><span className="w-9" />
                        </div>
                      )}
                      <div className="divide-y divide-gray-100">
                        {fields.map((field, idx) => (
                          <div key={field.id} className="flex flex-wrap items-center gap-2 p-3 sm:flex-nowrap">
                            <Input aria-label={`Line ${idx + 1} name`} placeholder="Service or part name" className="w-full min-w-0 sm:w-auto sm:flex-1" {...register(`items.${idx}.service_name`)} />
                            <Input aria-label={`Line ${idx + 1} quantity`} type="number" inputMode="numeric" min={1} step={1} className="w-16 shrink-0" {...register(`items.${idx}.quantity`, { valueAsNumber: true })} />
                            <Input aria-label={`Line ${idx + 1} unit price in rupees`} type="number" inputMode="decimal" min={0} className="w-24 shrink-0" {...register(`items.${idx}.price`, { valueAsNumber: true })} />
                            <span className="ml-auto w-24 shrink-0 text-right text-sm tabular-nums text-gray-900">
                              {money((Number(v.items?.[idx]?.price) || 0) * (Number(v.items?.[idx]?.quantity) || 0))}
                            </span>
                            <Button type="button" size="icon" variant="ghost" onClick={() => remove(idx)} aria-label={`Remove line ${idx + 1}`} className="shrink-0 text-gray-500 hover:text-red-600">
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        ))}
                      </div>
                      {fields.length === 0 && <p className="px-3 py-6 text-center text-sm text-gray-600">A booking needs at least one service. Add one from the lists above.</p>}
                    </div>
                  </fieldset>
                </Section>

                <Section title="Customer" hint="Applies to all of this customer's bookings">
                  <fieldset disabled={locked} className="grid gap-4 sm:grid-cols-3">
                    <legend className="sr-only">Customer details</legend>
                    <div>
                      <Label htmlFor="edit-name" className="mb-2 block">Name</Label>
                      <Input id="edit-name" autoComplete="off" {...register('customer_name')} />
                    </div>
                    <div>
                      <Label htmlFor="edit-phone" className="mb-2 block">Mobile number</Label>
                      <Input id="edit-phone" value={customer.phone} readOnly disabled />
                    </div>
                    <div>
                      <Label htmlFor="edit-alt-phone" className="mb-2 block">Alternate number</Label>
                      <Input id="edit-alt-phone" type="tel" inputMode="tel" autoComplete="off" aria-invalid={!!errors.alternate_phone} {...register('alternate_phone')} />
                    </div>
                  </fieldset>
                </Section>

                <Section title="Visit">
                  <fieldset disabled={locked} className="space-y-6">
                    <legend className="sr-only">Visit details</legend>
                    <div className="grid gap-4 sm:grid-cols-3">
                      <div>
                        <Label htmlFor="edit-date" className="mb-2 block">Date *</Label>
                        <Input id="edit-date" type="date" {...register('booking_date')} />
                      </div>
                      <div>
                        <Label className="mb-2 block">Time slot *</Label>
                        <Select value={v.booking_time} onValueChange={t => setValue('booking_time', t, { shouldDirty: true })}>
                          <SelectTrigger aria-label="Booking time"><SelectValue placeholder="Select time" /></SelectTrigger>
                          <SelectContent>{withCurrent(TIME_SLOTS, v.booking_time).map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label className="mb-2 block">Technician</Label>
                        <Select value={v.technician_id} onValueChange={t => setValue('technician_id', t, { shouldDirty: true })}>
                          <SelectTrigger aria-label="Technician"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NO_TECHNICIAN}>Not assigned</SelectItem>
                            {technicians.map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label className="mb-2 block">Status</Label>
                        <Select value={v.status} onValueChange={s => setValue('status', s as FormValues['status'], { shouldDirty: true })}>
                          <SelectTrigger aria-label="Booking status"><SelectValue /></SelectTrigger>
                          <SelectContent>{STATUSES.map(s => <SelectItem key={s} value={s}>{pretty(s)}</SelectItem>)}</SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label className="mb-2 block">Payment</Label>
                        <Select value={v.payment_status} onValueChange={s => {
                          if (s === 'paid' && v.payment_status !== 'paid') {
                            // Online payments already store the mode, so only ask when it is missing.
                            if (collectedVia === 'cash' || collectedVia === 'upi') setValue('payment_status', 'paid', { shouldDirty: true });
                            else setCollectOpen(true);
                            return;
                          }
                          setValue('payment_status', s as FormValues['payment_status'], { shouldDirty: true });
                        }}>
                          <SelectTrigger aria-label="Payment status"><SelectValue /></SelectTrigger>
                          <SelectContent>{PAYMENT_STATUSES.map(s => <SelectItem key={s} value={s}>{pretty(s)}</SelectItem>)}</SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="space-y-4 border-t border-gray-200 pt-6">
                      <div>
                        <Label htmlFor="edit-address" className="mb-2 block">Address *</Label>
                        <Textarea id="edit-address" rows={2} placeholder="Flat, building, street" {...register('address')} />
                        {mapUrl && <a href={mapUrl} target="_blank" rel="noreferrer" className="mt-1 inline-block text-sm text-blue-600 underline">Customer's location when they booked (map)</a>}
                      </div>
                      <div className="grid gap-4 sm:grid-cols-3">
                        <div>
                          <Label htmlFor="edit-city" className="mb-2 block">City / locality</Label>
                          <Input id="edit-city" {...register('city')} />
                        </div>
                        <div>
                          <Label htmlFor="edit-pincode" className="mb-2 block">Pincode</Label>
                          <Input id="edit-pincode" inputMode="numeric" maxLength={10} {...register('pincode')} />
                        </div>
                        <div>
                          <Label htmlFor="edit-landmark" className="mb-2 block">Landmark</Label>
                          <Input id="edit-landmark" {...register('landmark')} />
                        </div>
                      </div>
                      <div>
                        <Label htmlFor="edit-instructions" className="mb-2 block">Special instructions</Label>
                        <Textarea id="edit-instructions" rows={2} placeholder="Notes for the technician" {...register('special_instructions')} />
                      </div>
                    </div>
                  </fieldset>
                </Section>
              </div>

              <aside className="space-y-4 lg:sticky lg:top-6">
                <Section title="Price" hint={dirty ? 'Not saved yet' : undefined}>
                  <fieldset disabled={locked} className="space-y-4">
                    <legend className="sr-only">Price and coupon</legend>
                    <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-sm">
                      <dt className="text-gray-600">Services and parts</dt><dd className="text-right tabular-nums">{money(itemsTotal)}</dd>
                      {bundle > 0 && <><dt className="text-gray-600">Bundle saving</dt><dd className="text-right tabular-nums text-green-700">-{money(bundle)}</dd></>}
                      {coupon > 0 && <><dt className="text-gray-600">Coupon {couponCode}</dt><dd className="text-right tabular-nums text-green-700">-{money(coupon)}</dd></>}
                      {tax > 0 && <><dt className="text-gray-600">Service tax</dt><dd className="text-right tabular-nums">{money(tax)}</dd></>}
                      <dt className="border-t border-gray-200 pt-2 font-semibold text-gray-900">Booking total</dt>
                      <dd className="border-t border-gray-200 pt-2 text-right text-lg font-semibold tabular-nums">{money(servicesTotal)}</dd>
                    </dl>
                    <div>
                      <Label htmlFor="edit-coupon" className="mb-2 block">Coupon code</Label>
                      <div className="flex gap-2">
                        <Input id="edit-coupon" placeholder="e.g. APP10" autoComplete="off" className="uppercase" aria-invalid={!!couponError} aria-describedby="edit-coupon-help" {...register('coupon_code')} />
                        {v.coupon_code && <Button type="button" variant="outline" onClick={() => setValue('coupon_code', '', { shouldDirty: true })}>Remove</Button>}
                      </div>
                      <p id="edit-coupon-help" className={`mt-1.5 text-xs ${couponError ? 'text-red-600' : 'text-gray-600'}`}>
                        {couponError || (couponChanged ? (couponCode ? `Saves ${money(coupon)} when you save the booking.` : 'The coupon is removed when you save.') : 'Same codes as the website cart.')}
                      </p>
                    </div>
                  </fieldset>
                </Section>

                <Section title="Bill">
                  <BillSummary bookingId={bookingId} state={bill} saveFirst={saveIfDirty} blocked={dirty || saving} />
                </Section>

                {(needsPaidConfirm || scheduleChanged || serverNote || (dirty && firstError)) && (
                  <div className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
                    {needsPaidConfirm && (
                      <label className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
                        <Checkbox checked={v.confirmPaidChange} onCheckedChange={c => setValue('confirmPaidChange', c === true)} className="mt-0.5" />
                        <span>I understand this changes a paid booking. It will be logged.</span>
                      </label>
                    )}
                    {scheduleChanged && (
                      <label className="flex items-center gap-2 text-sm">
                        <Checkbox checked={v.notifyCustomer} onCheckedChange={c => setValue('notifyCustomer', c === true)} />
                        <span>Tell the customer about the new visit by SMS</span>
                      </label>
                    )}
                    {(serverNote || (dirty && firstError)) && <p role="alert" className="text-sm text-red-600">{serverNote || firstError}</p>}
                  </div>
                )}

                {/* Save bar: pinned to the bottom of the screen on phones, last card in the column on desktop. */}
                <div className="fixed inset-x-0 bottom-0 z-10 flex gap-2 border-t border-gray-200 bg-white p-3 lg:static lg:rounded-xl lg:border lg:p-4">
                  <Button type="button" variant="outline" className="flex-1" disabled={saving || (!recreating && !dirty)} onClick={() => {
                    if (recreating) {
                      if (dirty && !window.confirm('Discard this recreate? The booking will stay cancelled.')) return;
                      navigate('/admin/bookings');
                      return;
                    }
                    if (initial) {
                      reset(initial);
                      setCollectedVia(savedCollectedVia);
                    }
                  }}>Discard</Button>
                  <Button type="submit" className="flex-1" disabled={saving || locked || (!dirty && !recreating)}>
                    {saving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Saving...</> : <><Save className="mr-2 h-4 w-4" />{recreating ? 'Save' : dirty ? 'Save changes' : 'Saved'}</>}
                  </Button>
                </div>
              </aside>
            </form>
          )}
        </div>
      </main>

      <AlertDialog open={collectOpen} onOpenChange={setCollectOpen}>
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle>How was this paid?</AlertDialogTitle>
            <AlertDialogDescription>Select Cash or Online to mark this booking Paid.</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={() => {
              setCollectedVia('cash');
              setValue('payment_status', 'paid', { shouldDirty: true });
              setCollectOpen(false);
            }}>
              <Banknote className="mr-2 h-4 w-4" /> Cash
            </Button>
            <Button type="button" variant="outline" className="h-11" onClick={() => {
              setCollectedVia('upi');
              setValue('payment_status', 'paid', { shouldDirty: true });
              setCollectOpen(false);
            }}>
              <Smartphone className="mr-2 h-4 w-4" /> Online
            </Button>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
