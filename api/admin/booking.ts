import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import axios from 'axios';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { getBill, paidPayments } from '../_lib/balance.js';
import { FIRST100, couponDiscount, first100Discount, getCoupon, normalizeCoupon, NOT_ON_249_NOTE } from '../_lib/coupons.js';

// ===== action=update: secured full edit =====
// Unlike assign/status/updateAmount below, this one checks the caller is an admin
// before it uses the service-role key. Totals are recomputed here, never trusted.

const STATUSES = ['pending', 'assigned', 'accepted', 'in_progress', 'completed', 'cancelled'] as const;
const PAYMENT_STATUSES = ['pending', 'paid', 'pay_later'] as const;
const money = z.number().finite().min(0).max(10_000_000);

const updateSchema = z.object({
  bookingId: z.string().uuid(),
  booking_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  booking_time: z.string().trim().min(1).max(40),
  status: z.enum(STATUSES),
  payment_status: z.enum(PAYMENT_STATUSES),
  technician_id: z.string().uuid().nullable(),
  address: z.string().trim().min(1).max(500),
  city: z.string().trim().max(100).nullable().optional(),
  pincode: z.string().trim().max(10).nullable().optional(),
  landmark: z.string().trim().max(200).nullable().optional(),
  special_instructions: z.string().trim().max(1000).nullable().optional(),
  couponCode: z.string().trim().max(40).optional(),
  items: z.array(z.object({
    id: z.string().uuid().optional(),
    service_name: z.string().trim().min(1).max(200),
    quantity: z.number().int().min(1).max(100),
    price: money,
  })).min(1).max(50),
  expectedFinalAmount: z.number().finite().optional(),
  confirmPaidChange: z.boolean().optional(),
  notifyCustomer: z.boolean().optional(),
  // Sent only when recreating a cancelled booking. Normal edits of cancelled bookings stay blocked.
  recreate: z.boolean().optional(),
  // Sent only when the admin changed them. An empty alternate number clears it.
  customer_name: z.string().trim().min(1).max(100).optional(),
  alternate_phone: z.string().trim().max(20).optional(),
  collected_via: z.enum(['cash', 'upi']).optional(),
});

const verifyAdminToken = (authHeader: string | undefined): { userId: string | null; error: string } => {
  if (!authHeader?.startsWith('Bearer ')) return { userId: null, error: 'Authorization required' };
  const secret = process.env.SUPABASE_JWT_SECRET || process.env.JWT_SECRET;
  if (!secret) return { userId: null, error: 'Server configuration error' };
  try {
    const d = jwt.verify(authHeader.split(' ')[1], secret) as any;
    if (d.role !== 'authenticated' && d.aud !== 'authenticated') return { userId: null, error: 'Invalid token role' };
    return { userId: d.sub, error: '' };
  } catch {
    return { userId: null, error: 'Invalid or expired token' };
  }
};

const cleanPhone = (raw: unknown): string | null => {
  let p = String(raw || '').replace(/\D/g, '');
  if (p.length === 12 && p.startsWith('91')) p = p.slice(2);
  else if (p.length === 11 && p.startsWith('0')) p = p.slice(1);
  return /^\d{10}$/.test(p) ? p : null;
};

const pick = (b: any) => ({
  booking_date: b.booking_date, booking_time: b.booking_time, status: b.status, payment_status: b.payment_status,
  technician_id: b.technician_id, address: b.address, city: b.city, pincode: b.pincode, landmark: b.landmark,
  special_instructions: b.special_instructions, total_amount: b.total_amount, service_tax: b.service_tax,
  travel_charges: b.travel_charges, coupon_code: b.coupon_code, coupon_discount: b.coupon_discount, final_amount: b.final_amount,
});
const itemView = (i: any) => ({ service_name: i.service_name, quantity: i.quantity, price: i.price });

async function handleUpdate(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST' && req.method !== 'PUT') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  // 1. Who is calling? Nothing below runs for anyone who is not an admin.
  const { userId, error: authError } = verifyAdminToken(req.headers.authorization);
  if (!userId) return res.status(401).json({ success: false, message: authError });

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) return res.status(500).json({ success: false, message: 'Server configuration error' });
  const supabase = createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

  const { data: role } = await supabase.from('user_roles').select('role').eq('user_id', userId).eq('role', 'admin').maybeSingle();
  if (!role) return res.status(403).json({ success: false, message: 'Admin access required' });

  // 2. Validate the payload
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return res.status(400).json({ success: false, message: `${first.path.join('.') || 'payload'}: ${first.message}` });
  }
  const input = parsed.data;
  const alternatePhone = input.alternate_phone ? cleanPhone(input.alternate_phone) : null;
  if (input.alternate_phone && !alternatePhone) {
    return res.status(400).json({ success: false, message: 'Alternate number must be a 10 digit mobile number.' });
  }

  // 3. Load the current booking and items
  const { data: before } = await supabase.from('bookings').select('*').eq('id', input.bookingId).maybeSingle();
  if (!before) return res.status(404).json({ success: false, message: 'Booking not found' });
  if (before.status === 'cancelled') {
    if (!input.recreate) {
      return res.status(409).json({ success: false, code: 'CANCELLED', message: 'Cancelled bookings cannot be edited.' });
    }
    if (input.status === 'cancelled') {
      return res.status(400).json({ success: false, message: 'Recreating a booking must set a status other than cancelled.' });
    }
  } else if (input.recreate) {
    return res.status(409).json({ success: false, message: 'Only cancelled bookings can be recreated.' });
  }
  const { data: oldItems, error: itemsLoadError } = await supabase.from('booking_items').select('*').eq('booking_id', input.bookingId);
  if (itemsLoadError) return res.status(500).json({ success: false, message: 'Could not load booking items' });

  if (input.technician_id) {
    const { data: tech } = await supabase.from('technicians').select('id').eq('id', input.technician_id).maybeSingle();
    if (!tech) return res.status(400).json({ success: false, message: 'Technician not found' });
  }
  const oldById = new Map((oldItems || []).map((i: any) => [i.id, i]));
  if (input.items.some(i => i.id && !oldById.has(i.id))) {
    return res.status(400).json({ success: false, message: 'An item does not belong to this booking' });
  }

  // 4. Recompute money. Admin-created bookings never carry GST. Otherwise the stored tax is kept,
  // because the site has no tax rule to recompute it from (customer bookings are created with 0).
  const total = input.items.reduce((sum, i) => sum + i.price * i.quantity, 0);
  const tax = before.created_by_admin ? 0 : Number(before.service_tax || 0);
  // A bundle discount set when the booking was created stays, but can't exceed the new items total.
  const bundleDiscount = Math.min(Number(before.bundle_discount || 0), total);
  // couponCode sent (only when the admin changed it): '' removes the coupon, a code is checked and
  // recomputed with the cart's rules. Not sent: the stored saving stays, capped at the new total.
  // Admins may apply FIRST100 without its prepaid / once-per-customer checks.
  const afterBundle = total - bundleDiscount;
  let coupon: { coupon_code: string | null; coupon_discount: number } | null = null;
  if (input.couponCode !== undefined) {
    const code = normalizeCoupon(input.couponCode);
    const saving = !code ? 0
      : code === FIRST100.code ? first100Discount(input.items.map(i => i.price), afterBundle)
      : couponDiscount(code, afterBundle, input.items.flatMap(i => Array(i.quantity).fill(i.price)));
    if (code && code !== FIRST100.code && !getCoupon(code)) return res.status(400).json({ success: false, message: `${code} is not a valid coupon code.` });
    if (code && saving <= 0) return res.status(400).json({ success: false, message: code === FIRST100.code ? 'FIRST100 only applies to ₹249 services.' : NOT_ON_249_NOTE });
    coupon = { coupon_code: code || null, coupon_discount: saving };
  }
  const couponSaving = coupon ? coupon.coupon_discount : Math.min(Number(before.coupon_discount || 0), afterBundle);
  // No travel charges: saving a booking clears any it was created with.
  const final = total - bundleDiscount - couponSaving + tax;
  const totals = { total_amount: total, service_tax: tax, travel_charges: 0, coupon_discount: couponSaving, final_amount: final };

  const amountsChanged =
    Object.entries(totals).some(([k, v]) => Number((before as any)[k] || 0) !== v) ||
    input.items.length !== (oldItems || []).length ||
    input.items.some(i => {
      const o: any = i.id ? oldById.get(i.id) : null;
      return !o || Number(o.price) !== i.price || Number(o.quantity) !== i.quantity;
    });
  const paidOverride = before.payment_status === 'paid' && (amountsChanged || before.payment_status !== input.payment_status);
  if (paidOverride && !input.confirmPaidChange) {
    return res.status(409).json({
      success: false,
      code: 'PAID_CONFIRM_REQUIRED',
      message: 'This booking is already paid. Tick the confirmation box to change its amounts or payment status.',
    });
  }

  const collectedVia = input.collected_via || before.collected_via || null;
  if (input.payment_status === 'paid' && before.payment_status !== 'paid' && collectedVia !== 'cash' && collectedVia !== 'upi') {
    return res.status(400).json({ success: false, message: 'Select Cash or Online before marking this booking Paid.' });
  }
  if (input.status === 'completed' && before.status !== 'completed') {
    const methodSaved = collectedVia === 'cash' || collectedVia === 'upi' || before.payment_status === 'paid';
    if (input.payment_status !== 'paid' || !methodSaved) {
      return res.status(400).json({ success: false, message: 'Please update payment status before Service Completion.' });
    }
  }

  // 5. Replace items safely: insert the new set, update the booking, then delete the old rows.
  // supabase-js has no transaction, so each step undoes the earlier ones if it fails.
  const now = new Date().toISOString();
  const newRows = input.items.map(i => {
    const o: any = i.id ? oldById.get(i.id) : null;
    return {
      booking_id: input.bookingId,
      service_id: o?.service_id ?? null,
      service_name: i.service_name,
      service_type: o?.service_type ?? null,
      service_category: o?.service_category ?? null,
      service_description: o?.service_description ?? null,
      quantity: i.quantity,
      price: i.price,
      unit_price: i.price,
      total_price: i.price * i.quantity,
      created_at: o?.created_at ?? now,
    };
  });
  const { data: inserted, error: insertError } = await supabase.from('booking_items').insert(newRows).select('id');
  if (insertError || !inserted) {
    console.error('[Admin edit] item insert failed:', insertError?.message);
    return res.status(500).json({ success: false, message: 'Could not save the service items. Nothing was changed.' });
  }
  const insertedIds = inserted.map((r: any) => r.id);
  const undoInserts = () => supabase.from('booking_items').delete().in('id', insertedIds);

  const technicianChanged = (before.technician_id || null) !== input.technician_id;
  const scheduleChanged = before.booking_date !== input.booking_date || before.booking_time !== input.booking_time;
  const patch: Record<string, unknown> = {
    booking_date: input.booking_date,
    booking_time: input.booking_time,
    status: input.status,
    payment_status: input.payment_status,
    ...(input.collected_via ? { collected_via: input.collected_via, collected_amount: before.collected_amount ?? final } : {}),
    technician_id: input.technician_id,
    address: input.address,
    city: input.city || null,
    pincode: input.pincode || null,
    landmark: input.landmark || null,
    service_address: [input.address, input.city, input.pincode].filter(Boolean).join(', '),
    special_instructions: input.special_instructions || null,
    ...totals,
    ...(coupon ? { coupon_code: coupon.coupon_code } : {}),
    updated_at: now,
  };
  if (technicianChanged && input.technician_id) patch.assigned_at = now;
  if (input.status !== before.status) {
    const stamp: Record<string, string> = { assigned: 'assigned_at', accepted: 'accepted_at', in_progress: 'started_at', completed: 'completed_at', cancelled: 'cancelled_at' };
    if (stamp[input.status]) patch[stamp[input.status]] = now;
    if (before.status === 'cancelled' && input.status !== 'cancelled') patch.cancelled_at = null;
  }

  const { data: after, error: updateError } = await supabase.from('bookings').update(patch).eq('id', input.bookingId).select().single();
  if (updateError || !after) {
    console.error('[Admin edit] booking update failed:', updateError?.message);
    await undoInserts();
    return res.status(500).json({ success: false, message: 'Could not save the booking. Nothing was changed.' });
  }

  const oldIds = (oldItems || []).map((i: any) => i.id);
  if (oldIds.length) {
    const { error: deleteError } = await supabase.from('booking_items').delete().in('id', oldIds);
    if (deleteError) {
      console.error('[Admin edit] old item delete failed:', deleteError.message);
      await undoInserts();
      await supabase.from('bookings').update({ ...pick(before), service_address: before.service_address, updated_at: before.updated_at }).eq('id', input.bookingId);
      return res.status(500).json({ success: false, message: 'Could not replace the service items. Nothing was changed.' });
    }
  }

  // 6. A paid booking with no payment rows was paid offline. Its price just changed, so record the old
  // total as paid: the bill (_lib/balance.ts) then asks only for the difference. If this write fails
  // the booking still counts as fully paid, so the customer is never over-charged.
  let warning: string | undefined;
  const oldFinal = Number(before.final_amount || 0);
  if (before.payment_status === 'paid' && input.payment_status === 'paid' && final !== oldFinal && oldFinal > 0 && !before.collected_amount) {
    try {
      if ((await paidPayments(supabase, input.bookingId)).length === 0) {
        const { error: offlineError } = await supabase.from('payments').insert({
          user_id: before.user_id, booking_id: input.bookingId, razorpay_order_id: `offline_${input.bookingId}_${Date.now()}`,
          amount: Math.round(oldFinal), currency: 'INR', status: 'paid', payment_method: 'offline',
          service_type: 'offline', service_name: 'Paid before the bill was updated', paid_at: before.updated_at || now,
        });
        if (offlineError) throw new Error(offlineError.message);
      }
    } catch (e) {
      console.error('[Admin edit] offline payment record failed:', e instanceof Error ? e.message : e);
      warning = 'Saved, but the earlier payment could not be recorded, so the app will show nothing due. Try saving again.';
    }
  }

  // Customer details live on the profile, so they show on all of this customer's bookings.
  const customerPatch: Record<string, unknown> = {
    ...(input.customer_name !== undefined ? { full_name: input.customer_name } : {}),
    ...(input.alternate_phone !== undefined ? { alternate_phone: alternatePhone } : {}),
  };
  if (Object.keys(customerPatch).length) {
    const { data: updated, error: profileError } = await supabase
      .from('profiles').update(customerPatch).eq('user_id', before.user_id).select('user_id');
    if (profileError || !updated?.length) {
      console.error('[Admin edit] profile update failed:', profileError?.message || 'no profile row');
      return res.status(500).json({
        success: false,
        message: `The booking was saved, but the customer name or alternate number was not. ${profileError?.message || 'No customer profile was updated.'}`,
      });
    }
  }

  // 7. Audit trail
  const { error: logError } = await supabase.from('activity_logs').insert({
    user_type: 'admin',
    user_id: userId,
    action: paidOverride ? 'booking_edit_paid_override' : (input.recreate && before.status === 'cancelled' ? 'booking_recreate' : 'booking_edit'),
    entity_type: 'booking',
    entity_id: input.bookingId,
    details: {
      admin_user_id: userId,
      paid_override: paidOverride,
      customer_changes: customerPatch,
      before: { ...pick(before), items: (oldItems || []).map(itemView) },
      after: { ...pick(after), items: newRows.map(itemView) },
    },
  });
  if (logError) {
    console.error('[Admin edit] activity log failed:', logError.message);
    warning = warning || 'Saved, but the audit log entry could not be written.';
  }

  // 8. Optional SMS. Needs a DLT template: text sent outside a registered template is dropped by the carrier.
  let sms: 'sent' | 'skipped' | 'failed' | 'not_requested' = 'not_requested';
  let smsNote: string | undefined;
  if (input.notifyCustomer && (scheduleChanged || technicianChanged)) {
    const templateId = process.env.SMS_TEMPLATE_BOOKING_UPDATED;
    const { data: profile } = await supabase.from('profiles').select('phone').eq('user_id', before.user_id).maybeSingle();
    const phone = cleanPhone(profile?.phone);
    if (!templateId || !process.env.SMS_API_KEY || !phone) {
      sms = 'skipped';
      smsNote = !phone ? 'Customer has no valid phone number.' : 'SMS template is not configured on the server (SMS_TEMPLATE_BOOKING_UPDATED).';
    } else {
      try {
        const text = `Dear Customer,\n\nYour Chill Mechanic booking has been updated. Your visit is now on ${input.booking_date} at ${input.booking_time}. Questions? Call +919211970031.\n\nRegards,\nChill Mechanic Team`;
        await axios.post('https://api.uniquedigitaloutreach.com/v1/sms',
          { sender: process.env.SMS_SENDER_ID || 'CHLMEH', to: '91' + phone, text, type: 'OTP', templateId },
          { headers: { 'Content-Type': 'application/json', apikey: process.env.SMS_API_KEY }, timeout: 15000 });
        sms = 'sent';
      } catch (e: any) {
        console.error('[Admin edit] SMS failed:', e.message);
        sms = 'failed';
        smsNote = 'The booking was saved but the SMS could not be sent.';
      }
    }
  }

  const submitted = input.expectedFinalAmount;
  return res.status(200).json({
    success: true,
    message: 'Booking updated',
    booking: after,
    serverTotals: totals,
    totalsAdjusted: submitted !== undefined && Math.abs(submitted - final) > 0.009,
    sms, smsNote, warning,
  });
}


// ===== Billing: the bill, "Send updated bill", and the rate card. Admin only (requireAdmin) =====
// Money comes from getBill() in _lib/balance.ts. Extra services and parts are booking_items lines,
// added through action=update like any other service.

/** 401/403 for anyone who is not an admin. Returns the service-role client only for admins. */
async function requireAdmin(req: VercelRequest, res: VercelResponse) {
  const { userId, error } = verifyAdminToken(req.headers.authorization);
  if (!userId) { res.status(401).json({ success: false, message: error }); return null; }
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { res.status(500).json({ success: false, message: 'Server configuration error' }); return null; }
  const supabase = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: role, error: roleError } = await supabase.from('user_roles').select('role').eq('user_id', userId).eq('role', 'admin').maybeSingle();
  if (roleError) { res.status(500).json({ success: false, message: 'Could not check admin access' }); return null; }
  if (!role) { res.status(403).json({ success: false, message: 'Admin access required' }); return null; }
  return { supabase, userId };
}
type Admin = NonNullable<Awaited<ReturnType<typeof requireAdmin>>>;

const bookingIdSchema = z.string().uuid();
const rateCardSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(100),
  section: z.string().trim().max(100).nullable(),
  unit: z.string().trim().max(40).nullable(),
  price: z.number().min(0).max(1_000_000).nullable(),
  price_type: z.string().trim().min(1).max(40),
  needs_review: z.boolean(),
  is_active: z.boolean(),
});

type PartRow = { id: string; name: string; category: string; section: string | null; unit: string | null; price: number | null; price_type: string; needs_review: boolean; is_active: boolean; sort_order: number | null };
const PART_COLS = 'id, name, category, section, unit, price, price_type, needs_review, is_active, sort_order';
const partView = (p: PartRow) => ({
  id: p.id, name: p.name, category: p.category, section: p.section || null, unit: p.unit,
  price: p.price === null ? null : Number(p.price), priceType: p.price_type, needsReview: p.needs_review, isActive: p.is_active,
});

// GET ?action=bill&bookingId= -> { bill, lastSentAt } (last "Send updated bill", from the audit log)
async function handleBill(req: VercelRequest, res: VercelResponse, admin: Admin) {
  const bookingId = bookingIdSchema.safeParse(req.query.bookingId);
  if (!bookingId.success) return res.status(400).json({ success: false, message: 'Booking ID required' });
  const [bill, sent] = await Promise.all([
    getBill(admin.supabase, bookingId.data),
    admin.supabase.from('activity_logs').select('created_at').eq('entity_id', bookingId.data).eq('action', 'bill_sent')
      .order('created_at', { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (!bill) return res.status(404).json({ success: false, message: 'Booking not found' });
  return res.status(200).json({ success: true, bill, lastSentAt: sent.data?.created_at ?? null });
}

// POST ?action=send-bill { bookingId } -> Expo push to the customer's app (token in profiles.fcm_token,
// saved by the app at sign-in). Tapping it opens the app's Bill screen, which reads
// payment?action=booking-balance. Data: { bookingId, type: 'bill_updated' }.
async function handleSendBill(req: VercelRequest, res: VercelResponse, admin: Admin) {
  const bookingId = bookingIdSchema.safeParse(req.body?.bookingId);
  if (!bookingId.success) return res.status(400).json({ success: false, message: 'Booking ID required' });
  const id = bookingId.data;
  const bill = await getBill(admin.supabase, id);
  if (!bill) return res.status(404).json({ success: false, message: 'Booking not found' });
  if (bill.status === 'cancelled') return res.status(409).json({ success: false, code: 'BOOKING_LOCKED', message: 'This booking is cancelled.' });

  const { data: profile, error: profileError } = await admin.supabase.from('profiles').select('fcm_token').eq('user_id', bill.userId).maybeSingle();
  if (profileError) return res.status(500).json({ success: false, message: profileError.message });
  const token = profile?.fcm_token as string | null | undefined;
  if (!token || !/^Expo(nent)?PushToken\[.+\]$/.test(token)) {
    return res.status(409).json({ success: false, code: 'NO_PUSH_TOKEN', message: "The customer's app hasn't turned on notifications yet, so the bill can't be sent." });
  }

  const body = bill.balanceDue > 0
    ? `Your bill is now Rs.${bill.total}. Amount due: Rs.${bill.balanceDue}. Tap to view and pay.`
    : `Your bill is now Rs.${bill.total}. Nothing is due. Tap to view.`;
  let ticket: { status?: string; message?: string; details?: { error?: string } } | undefined;
  try {
    const { data } = await axios.post('https://exp.host/--/api/v2/push/send',
      { to: token, title: 'Your Chill Mechanic bill was updated', body, data: { bookingId: id, type: 'bill_updated' }, channelId: 'booking-updates', sound: 'default', priority: 'high' },
      { headers: { 'Content-Type': 'application/json', ...(process.env.EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` } : {}) }, timeout: 15000 });
    ticket = data?.data;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error('[Admin billing] bill push failed:', message);
    return res.status(502).json({ success: false, message: `Push not sent: ${message}` });
  }
  if (ticket?.details?.error === 'DeviceNotRegistered') {
    // The device dropped the token: stop sending to it.
    await admin.supabase.from('profiles').update({ fcm_token: null }).eq('user_id', bill.userId);
    return res.status(409).json({ success: false, code: 'NO_PUSH_TOKEN', message: 'The app was uninstalled or notifications were turned off.' });
  }
  if (ticket?.status !== 'ok') {
    console.error('[Admin billing] bill push rejected:', JSON.stringify(ticket));
    return res.status(502).json({ success: false, message: `Push not sent: ${ticket?.message || 'unknown error'}` });
  }

  const { error: logError } = await admin.supabase.from('activity_logs').insert({
    user_type: 'admin', user_id: admin.userId, action: 'bill_sent', entity_type: 'booking', entity_id: id,
    details: { total: bill.total, paid: bill.paid, amount_due: bill.balanceDue },
  });
  if (logError) console.error('[Admin billing] bill_sent log failed:', logError.message);
  return res.status(200).json({ success: true, bill, warning: logError ? 'Sent, but the audit log entry could not be written.' : undefined });
}

// GET ?action=parts-catalog[&all=1] -> { parts } the rate card (Services page)
async function handlePartsCatalog(req: VercelRequest, res: VercelResponse, admin: Admin) {
  let q = admin.supabase.from('service_parts').select(PART_COLS)
    .order('category').order('section').order('sort_order', { nullsFirst: false }).order('name');
  if (req.query.all !== '1') q = q.eq('is_active', true);
  const { data, error } = await q;
  if (error) return res.status(500).json({ success: false, message: error.message });
  return res.status(200).json({ success: true, parts: (data as PartRow[]).map(partView) });
}

// POST ?action=rate-card-save { id?, name, category, section, unit, price, price_type, needs_review, is_active }
async function handleRateCardSave(req: VercelRequest, res: VercelResponse, admin: Admin) {
  const parsed = rateCardSchema.safeParse(req.body);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return res.status(400).json({ success: false, message: `${first.path.join('.') || 'payload'}: ${first.message}` });
  }
  const { id, ...fields } = parsed.data;
  const row = { ...fields, section: fields.section || '', unit: fields.unit || null, updated_at: new Date().toISOString() };
  const { data, error } = id
    ? await admin.supabase.from('service_parts').update(row).eq('id', id).select(PART_COLS).maybeSingle()
    : await admin.supabase.from('service_parts').insert(row).select(PART_COLS).single();
  if (error) return res.status(400).json({ success: false, message: `Could not save the part: ${error.message}` });
  if (!data) return res.status(404).json({ success: false, message: 'Part not found' });
  const { error: logError } = await admin.supabase.from('activity_logs').insert({
    user_type: 'admin', user_id: admin.userId, action: id ? 'rate_card_updated' : 'rate_card_added',
    entity_type: 'service_part', entity_id: (data as PartRow).id, details: { part: row },
  });
  if (logError) console.error('[Admin billing] rate card log failed:', logError.message);
  return res.status(200).json({ success: true, part: partView(data as PartRow), warning: logError ? 'Saved, but the audit log entry could not be written.' : undefined });
}

const BILLING_GET: Record<string, (req: VercelRequest, res: VercelResponse, admin: Admin) => Promise<unknown>> = {
  'bill': handleBill,
  'parts-catalog': handlePartsCatalog,
};
const BILLING_POST: typeof BILLING_GET = {
  'send-bill': handleSendBill,
  'rate-card-save': handleRateCardSave,
};


export default async function handler(req: VercelRequest, res: VercelResponse) {
  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    if (req.query.action === 'update') return await handleUpdate(req, res);

    // assign / status / updateAmount used to run for anyone, and updateAmount sets final_amount.
    // Admins only now. The TechnicianApp's updateAmount call gets 401 and falls back to its own
    // direct write until it has real sign-in (see docs/PARTS_BILLING_AUDIT.md 8b).
    const admin = await requireAdmin(req, res);
    if (!admin) return;

    const billing = (req.method === 'GET' ? BILLING_GET : req.method === 'POST' ? BILLING_POST : {})[String(req.query.action)];
    if (billing) return await billing(req, res, admin);

    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseServiceKey) {
      console.error('Missing Supabase credentials');
      return res.status(500).json({ 
        success: false, 
        message: 'Server configuration error' 
      });
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);
    const action = req.query.action as string;

    // ACTION: assign - Assign technician to booking
    if (req.method === 'POST' && action === 'assign') {
      const { bookingId, technicianId } = req.body || {};

      if (!bookingId || !technicianId) {
        return res.status(400).json({ 
          success: false, 
          message: 'Booking ID and Technician ID are required' 
        });
      }

      // Get technician details
      const { data: technician, error: techError } = await supabase
        .from('technicians')
        .select('id, name, phone, email, specialization, status')
        .eq('id', technicianId)
        .single();

      if (techError || !technician) {
        console.error('Technician fetch error:', techError);
        return res.status(404).json({ 
          success: false, 
          message: 'Technician not found' 
        });
      }

      // Update booking with technician assignment
      const updateData: any = {
        technician_id: technicianId,
        status: 'assigned',
        updated_at: new Date().toISOString(),
        assigned_at: new Date().toISOString(),
      };

      const { data: booking, error: bookingError } = await supabase
        .from('bookings')
        .update(updateData)
        .eq('id', bookingId)
        .select(`
          id,
          user_id,
          booking_date,
          booking_time,
          total_amount,
          service_tax,
          travel_charges,
          final_amount,
          status,
          payment_status,
          special_instructions,
          service_address,
          address,
          city,
          pincode,
          landmark,
          assigned_at,
          updated_at
        `)
        .single();

      if (bookingError) {
        console.error('Booking update error:', bookingError);
        return res.status(500).json({ 
          success: false, 
          message: 'Failed to assign technician to booking' 
        });
      }

      // Fetch profiles and booking items separately to avoid join issues
      const { data: profile } = await supabase
        .from('profiles')
        .select('full_name, phone, email, address')
        .eq('user_id', booking.user_id)
        .maybeSingle();

      const { data: items } = await supabase
        .from('booking_items')
        .select('id, service_name, service_description, price, quantity')
        .eq('booking_id', bookingId);

      // Log the assignment activity
      try {
        await supabase.from('activity_logs').insert({
          user_type: 'admin',
          user_id: technicianId,
          action: 'assign_technician',
          entity_type: 'booking',
          entity_id: bookingId,
          details: {
            technician_name: technician.name,
            technician_phone: technician.phone,
            booking_date: booking.booking_date,
            booking_time: booking.booking_time,
            service_name: items?.[0]?.service_name,
            // Full address for technician app
            service_address: booking.service_address,
            address: booking.address,
            city: booking.city,
            pincode: booking.pincode,
            landmark: booking.landmark,
            customer_name: profile?.full_name,
            customer_phone: profile?.phone,
            payment_status: booking.payment_status,
            final_amount: booking.final_amount,
          },
        });
      } catch (logError) {
        // Activity logging is optional, don't fail the request
        console.log('Activity log insert skipped (table may not exist):', logError);
      }

      // Send SMS notification to customer about technician assignment
      console.log('[SMS] Checking SMS conditions:', {
        hasPhone: !!profile?.phone,
        phone: profile?.phone,
        hasApiKey: !!process.env.SMS_API_KEY,
        senderId: process.env.SMS_SENDER_ID
      });

      if (profile?.phone && process.env.SMS_API_KEY) {
        try {
          // Clean phone: remove all non-digits, then handle format
          let formattedPhone = String(profile.phone).replace(/\D/g, '');
          if (formattedPhone.length === 12 && formattedPhone.startsWith('91')) {
            formattedPhone = formattedPhone.substring(2);
          } else if (formattedPhone.length === 11 && formattedPhone.startsWith('0')) {
            formattedPhone = formattedPhone.substring(1);
          }
          
          // Skip if invalid
          if (formattedPhone.length !== 10 || !/^\d{10}$/.test(formattedPhone)) {
            console.warn('[SMS] Invalid phone after cleaning:', formattedPhone, 'original:', profile.phone);
          } else {
            const smsMessage = `Dear Customer,\n\nA technician has been assigned to your service request. The technician will reach your address at the scheduled time. Contact details - +917943444285.\n\nRegards,\nChill Mechanic Team`;

            console.log('[SMS] Sending technician assignment SMS:', {
              to: '91' + formattedPhone,
              templateId: '1007074801259726162'
            });

            const smsResponse = await axios.post(
              'https://api.uniquedigitaloutreach.com/v1/sms',
              {
                sender: process.env.SMS_SENDER_ID || 'CHLMEH',
                to: '91' + formattedPhone,
                text: smsMessage,
                type: 'OTP',
                templateId: '1007074801259726162'
              },
              {
                headers: {
                  'Content-Type': 'application/json',
                  'apikey': process.env.SMS_API_KEY
                },
                timeout: 30000
              }
            );
            console.log('[SMS] Technician assignment SMS sent successfully:', {
              phone: formattedPhone,
              status: smsResponse.status,
              data: smsResponse.data
            });
          }
        } catch (smsError: any) {
          console.error('[SMS] Failed to send technician assignment SMS:', {
            error: smsError.message,
            response: smsError.response?.data,
            status: smsError.response?.status
          });
          // Don't fail the request if SMS fails
        }
      } else {
        console.log('[SMS] SMS not sent - missing requirements:', {
          missingPhone: !profile?.phone,
          missingApiKey: !process.env.SMS_API_KEY
        });
      }

      return res.status(200).json({
        success: true,
        message: 'Technician assigned successfully',
        data: {
          booking: {
            id: booking.id,
            status: booking.status,
            booking_date: booking.booking_date,
            booking_time: booking.booking_time,
            customer: profile?.full_name,
            customer_phone: profile?.phone,
            // Payment information for technician app
            payment_status: booking.payment_status,
            final_amount: booking.final_amount,
            total_amount: booking.total_amount,
            // Service details for technician app
            services: items?.map((item: any) => ({
              service_name: item.service_name,
              service_description: item.service_description,
              price: item.price,
              quantity: item.quantity,
            })) || [],
            // Full address details for technician app (Google Maps)
            service_address: booking.service_address,
            address: booking.address,
            city: booking.city,
            pincode: booking.pincode,
            landmark: booking.landmark,
            special_instructions: booking.special_instructions,
          },
          technician: {
            id: technician.id,
            name: technician.name,
            phone: technician.phone,
          },
        },
      });
    }

    // ACTION: status - Update booking status
    if ((req.method === 'POST' || req.method === 'PUT') && action === 'status') {
      const { bookingId, status, reason } = req.body;

      if (!bookingId || !status) {
        return res.status(400).json({ success: false, message: 'Booking ID and status are required' });
      }

      const validStatuses = ['pending', 'assigned', 'accepted', 'in_progress', 'completed', 'cancelled'];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({ success: false, message: 'Invalid status' });
      }

      if (status === 'completed') {
        const { data: current } = await supabase.from('bookings').select('status, payment_status, collected_via').eq('id', bookingId).maybeSingle();
        const methodSaved = current?.collected_via === 'cash' || current?.collected_via === 'upi' || current?.payment_status === 'paid';
        if (!current || current.payment_status !== 'paid' || !methodSaved) {
          return res.status(400).json({ success: false, message: 'Please update payment status before Service Completion.' });
        }
      }

      const updateData: any = { 
        status,
        updated_at: new Date().toISOString()
      };

      // Add timestamp based on status
      switch (status) {
        case 'assigned': 
          updateData.assigned_at = new Date().toISOString(); 
          break;
        case 'accepted': 
          updateData.accepted_at = new Date().toISOString(); 
          break;
        case 'in_progress': 
          updateData.started_at = new Date().toISOString(); 
          break;
        case 'completed': 
          updateData.completed_at = new Date().toISOString(); 
          break;
        case 'cancelled': 
          updateData.cancelled_at = new Date().toISOString();
          if (reason) updateData.notes = reason;
          break;
      }

      // Get the booking first to access technician_id
      const { data: existingBooking } = await supabase
        .from('bookings')
        .select('technician_id')
        .eq('id', bookingId)
        .single();

      const { data, error } = await supabase
        .from('bookings')
        .update(updateData)
        .eq('id', bookingId)
        .select()
        .single();

      if (error) throw error;

      // If completed or cancelled, update technician availability
      if ((status === 'completed' || status === 'cancelled') && existingBooking?.technician_id) {
        await supabase
          .from('technicians')
          .update({ 
            is_available: true,
            status: 'available',
            updated_at: new Date().toISOString()
          })
          .eq('id', existingBooking.technician_id);
      }

      // Log activity
      try {
        await supabase.from('activity_logs').insert({
          user_type: 'admin',
          user_id: bookingId,
          action: `booking_status_${status}`,
          entity_type: 'booking',
          entity_id: bookingId,
          details: { 
            new_status: status,
            reason: reason || null
          }
        });
      } catch (logError) {
        console.log('Activity log skipped:', logError);
      }

      return res.status(200).json({
        success: true,
        message: `Booking status updated to ${status}`,
        booking: data
      });
    }

    // ACTION: updateAmount - Update final amount (typically by technician based on service changes)
    if ((req.method === 'POST' || req.method === 'PUT') && action === 'updateAmount') {
      const { bookingId, finalAmount } = req.body;

      if (!bookingId || finalAmount === undefined || finalAmount === null) {
        return res.status(400).json({ 
          success: false, 
          message: 'Booking ID and final amount are required' 
        });
      }

      // Validate amount is a number
      const amount = Number(finalAmount);
      if (isNaN(amount) || amount < 0) {
        return res.status(400).json({ 
          success: false, 
          message: 'Final amount must be a valid positive number' 
        });
      }

      // Get current booking to log the change
      const { data: currentBooking, error: fetchError } = await supabase
        .from('bookings')
        .select('final_amount, total_amount, technician_id')
        .eq('id', bookingId)
        .single();

      if (fetchError || !currentBooking) {
        return res.status(404).json({ 
          success: false, 
          message: 'Booking not found' 
        });
      }

      // Update the final amount
      const { data, error } = await supabase
        .from('bookings')
        .update({
          final_amount: amount,
          updated_at: new Date().toISOString()
        })
        .eq('id', bookingId)
        .select()
        .single();

      if (error) {
        console.error('Final amount update error:', error);
        return res.status(500).json({ 
          success: false, 
          message: 'Failed to update final amount' 
        });
      }

      // Log the amount change
      try {
        await supabase.from('activity_logs').insert({
          user_type: 'technician',
          user_id: currentBooking.technician_id || 'unknown',
          action: 'final_amount_updated',
          entity_type: 'booking',
          entity_id: bookingId,
          details: {
            previous_amount: currentBooking.final_amount,
            new_amount: amount,
            difference: amount - currentBooking.final_amount,
            total_amount: currentBooking.total_amount,
            reason: 'Service modification by technician'
          }
        });
      } catch (logError) {
        console.log('Activity log insert skipped:', logError);
      }

      return res.status(200).json({
        success: true,
        message: 'Final amount updated successfully',
        data: {
          booking: {
            id: data.id,
            total_amount: data.total_amount,
            final_amount: data.final_amount,
            difference: data.final_amount - data.total_amount,
            payment_status: data.payment_status,
            updated_at: data.updated_at
          }
        }
      });
    }

    return res.status(400).json({ 
      success: false, 
      message: 'Invalid action. Use ?action=assign, ?action=status, ?action=updateAmount, or ?action=update' 
    });

  } catch (error: any) {
    console.error('Booking admin error:', error);
    return res.status(500).json({ 
      success: false, 
      message: error.message || 'An unexpected error occurred' 
    });
  }
}

