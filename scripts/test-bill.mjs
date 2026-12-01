// End-to-end check of "Send updated bill" + pay the difference, against a deployed site in RAZORPAY
// TEST MODE. It writes data: it pays whatever is due on TEST_BOOKING_ID with a test signature.
// First, on /admin/bookings/<id>, add an extra service or part line to a booking of TEST_CUSTOMER_ID
// and save, so something is due.
//
//   BASE_URL=https://<preview>.vercel.app TEST_ADMIN_ID=<admin user id> TEST_CUSTOMER_ID=<customer user id> \
//   TEST_BOOKING_ID=<booking id> node scripts/test-bill.mjs
//
// Reads JWT_SECRET / SUPABASE_JWT_SECRET and RAZORPAY_KEY_SECRET (the TEST secret) from the
// environment, .env or .env.local. Exits 1 on the first failure.
import fs from 'node:fs';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

const env = { ...process.env };
for (const f of ['.env', '.env.local']) {
  if (!fs.existsSync(f)) continue;
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && env[m[1]] === undefined) env[m[1]] = m[2].replace(/^"|"$/g, '');
  }
}
const need = ['BASE_URL', 'TEST_ADMIN_ID', 'TEST_CUSTOMER_ID', 'TEST_BOOKING_ID', 'RAZORPAY_KEY_SECRET'];
const missing = need.filter((k) => !env[k]);
const secret = env.SUPABASE_JWT_SECRET || env.JWT_SECRET;
if (missing.length || !secret) {
  console.error(`Missing: ${[...missing, ...(secret ? [] : ['SUPABASE_JWT_SECRET or JWT_SECRET'])].join(', ')}`);
  process.exit(1);
}

const base = env.BASE_URL.replace(/\/$/, '');
const bookingId = env.TEST_BOOKING_ID;
const token = (sub) => {
  const now = Math.floor(Date.now() / 1000);
  return jwt.sign({ aud: 'authenticated', role: 'authenticated', sub, iat: now, exp: now + 600 }, secret, { algorithm: 'HS256' });
};
const admin = token(env.TEST_ADMIN_ID);
const customer = token(env.TEST_CUSTOMER_ID);

const call = async (path, { bearer, body } = {}) => {
  const r = await fetch(`${base}/api/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) process.exit(1);
};

// 1. Admin actions: 401 without a token, 403 with a customer token.
for (const [action, body] of [[`bill&bookingId=${bookingId}`], ['send-bill', {}], ['parts-catalog'], ['rate-card-save', {}]]) {
  const name = action.split('&')[0];
  check(`${name} without token is 401`, (await call(`admin/booking?action=${action}`, { body })).status === 401);
  check(`${name} as customer is 403`, (await call(`admin/booking?action=${action}`, { bearer: customer, body })).status === 403);
}

// 2. The admin's bill and the customer's bill agree, and add up.
const a = await call(`admin/booking?action=bill&bookingId=${bookingId}`, { bearer: admin });
check('admin bill loads', a.status === 200, a.data.message);
const t = a.data.bill;
check('something is due (add a line on the edit page first)', t.balanceDue > 0, JSON.stringify(t));
check('due = total - paid', t.balanceDue === Math.max(0, t.total - t.paid), JSON.stringify(t));
const c = await call(`payment?action=booking-balance&bookingId=${bookingId}`, { bearer: customer });
check('customer sees the same bill', c.status === 200 && c.data.balance.balanceDue === t.balanceDue && c.data.balance.total === t.total);
const lines = c.data.balance.items.reduce((s, i) => s + i.lineTotal, 0) + c.data.balance.charges.reduce((s, x) => s + x.amount, 0);
check('lines add up to the total', lines === t.total, `${lines} vs ${t.total}`);
check('another user gets 404', (await call(`payment?action=booking-balance&bookingId=${bookingId}`, { bearer: admin })).status === 404);

// 3. Send: a push, or a clear refusal when the app has no token.
const sent = await call('admin/booking?action=send-bill', { bearer: admin, body: { bookingId } });
check('send-bill pushes or says why not', sent.status === 200 || sent.data.code === 'NO_PUSH_TOKEN', `${sent.status} ${sent.data.message || ''}`);

// 4. Pay only the difference.
const order = await call('payment?action=create-order', { bearer: customer, body: { bookingId, amount: 1 } });
check('order created', order.status === 200, order.data.message);
check('Razorpay is in test mode', order.data.mode === 'test', order.data.mode);
check('order is for the difference, not the request', order.data.order.amount === t.balanceDue * 100, `${order.data.order.amount} paise`);

const paymentId = `pay_test${Date.now()}`;
const signature = crypto.createHmac('sha256', env.RAZORPAY_KEY_SECRET).update(`${order.data.order.id}|${paymentId}`).digest('hex');
const verifyBody = { bookingId, razorpay_order_id: order.data.order.id, razorpay_payment_id: paymentId, razorpay_signature: signature };
const verified = await call('payment?action=verify', { bearer: customer, body: verifyBody });
check('verify succeeds', verified.status === 200 && verified.data.alreadyVerified === false, verified.data.message);
check('nothing due after paying', verified.data.balance?.balanceDue === 0, JSON.stringify(verified.data.balance));
const again = await call('payment?action=create-order', { bearer: customer, body: { bookingId } });
check('nothing left to pay', again.status === 409 && again.data.code === 'NOTHING_DUE', `got ${again.status}`);

console.log('\nAll checks passed. The test booking is now fully paid.');
