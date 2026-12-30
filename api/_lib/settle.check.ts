// Run: npx tsx api/_lib/settle.check.ts  (settleOrderFromRazorpay with fake Razorpay + Supabase, no network)
import assert from 'node:assert/strict';
import { settleOrderFromRazorpay } from '../payment';

function fakeSupabase(bookingId: string | null) {
  const writes: any[] = [];
  const chain = (table: string, op: any) => {
    const c: any = {
      eq: (k: string, v: any) => ((op.where[k] = v), c),
      in: (k: string, v: any) => ((op.where[k] = v), c),
      maybeSingle: async () => ({ data: { booking_id: bookingId } }),
      then: (r: any) => r({ error: null }),
    };
    return c;
  };
  return {
    writes,
    from: (table: string) => ({
      update: (values: any) => { const op = { table, values, where: {} }; writes.push(op); return chain(table, op); },
      select: () => chain(table, { where: {} }),
    }),
  };
}
const rzp = (items: any[]) => ({ orders: { fetchPayments: async () => ({ items }) } }) as any;

// Paid with Razorpay but verify never arrived: payment and booking both become paid.
let db = fakeSupabase('b1');
assert.equal(await settleOrderFromRazorpay(db as any, 'order_1', rzp([{ id: 'pay_1', status: 'captured', created_at: 1700000000 }])), true);
assert.deepEqual(db.writes.map((w) => [w.table, w.values.status ?? w.values.payment_status]), [['payments', 'paid'], ['bookings', 'paid']]);
assert.equal(db.writes[0].values.razorpay_payment_id, 'pay_1');
assert.deepEqual(db.writes[1].values, { payment_status: 'paid', collected_via: 'upi' });
assert.deepEqual(db.writes[1].where, { id: 'b1', payment_status: ['pending', 'failed'] }); // never overwrites refunded

// Not paid (failed / still open): nothing is written.
db = fakeSupabase('b1');
assert.equal(await settleOrderFromRazorpay(db as any, 'order_2', rzp([{ id: 'pay_2', status: 'failed', created_at: 1 }])), false);
assert.equal(db.writes.length, 0);

// Authorized but not captured: Razorpay may still refund it, so nothing is written.
db = fakeSupabase('b1');
assert.equal(await settleOrderFromRazorpay(db as any, 'order_4', rzp([{ id: 'pay_4', status: 'authorized', created_at: 1 }])), false);
assert.equal(db.writes.length, 0);

// Payment without a booking: only the payment row changes.
db = fakeSupabase(null);
assert.equal(await settleOrderFromRazorpay(db as any, 'order_3', rzp([{ id: 'pay_3', status: 'captured', created_at: 1 }])), true);
assert.deepEqual(db.writes.map((w) => w.table), ['payments']);
console.log('settle ok');
