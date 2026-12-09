// Run: npx tsx api/_lib/balance.check.ts  (the bill maths, no network)
import assert from 'node:assert/strict';
import { billFrom } from './balance';

const b = (o: object) => ({ user_id: 'u', final_amount: 700, travel_charges: 0, service_tax: 0, status: 'assigned', payment_status: 'pending', ...o });
const items = [{ service_name: 'AC service', quantity: 1, price: 500 }, { service_name: 'Capacitor', quantity: 1, price: 200 }];

// Pay later, nothing paid: the whole total is due.
assert.equal(billFrom(b({}), items, []).balanceDue, 700);
// Paid online Rs.500, admin added a Rs.200 part: only the difference is due.
assert.deepEqual([billFrom(b({ payment_status: 'paid' }), items, [500]).paid, billFrom(b({ payment_status: 'paid' }), items, [500]).balanceDue], [500, 200]);
// Paid offline (no rows), never edited: nothing due.
assert.equal(billFrom(b({ payment_status: 'paid' }), items, []).balanceDue, 0);
// Offline paid, edited: the recorded old total (offline row) counts, the rest is due.
assert.equal(billFrom(b({ payment_status: 'paid' }), items, [500]).balanceDue, 200);
// Paid the difference too: nothing due, and overpayment never goes negative.
assert.equal(billFrom(b({ payment_status: 'paid' }), items, [500, 200]).balanceDue, 0);
assert.equal(billFrom(b({ payment_status: 'paid' }), items, [900]).balanceDue, 0);
// Rs.500 online, Rs.200 collected in cash/UPI: nothing due.
assert.equal(billFrom(b({ payment_status: 'paid', collected_amount: 200 }), items, [500]).balanceDue, 0);
// Rs.500 collected with no online payment, price then raised to 700: only the extra is due.
assert.equal(billFrom(b({ payment_status: 'paid', collected_amount: 500 }), items, []).balanceDue, 200);
// ...and once that extra is paid online, nothing is due.
assert.equal(billFrom(b({ payment_status: 'paid', collected_amount: 500 }), items, [200]).balanceDue, 0);
// Cancelled: nothing due.
assert.equal(billFrom(b({ status: 'cancelled' }), items, []).balanceDue, 0);
// Travel, tax and a discount make the lines add up to the total.
const withCharges = billFrom(b({ final_amount: 680, travel_charges: 50, service_tax: 30 }), items, []);
assert.deepEqual(withCharges.charges, [{ label: 'Travel charges', amount: 50 }, { label: 'Service tax', amount: 30 }, { label: 'Discount', amount: -100 }]);
assert.equal(withCharges.items.reduce((s, i) => s + i.lineTotal, 0) + withCharges.charges.reduce((s, c) => s + c.amount, 0), 680);
console.log('balance ok');
