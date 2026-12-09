import type { SupabaseClient } from '@supabase/supabase-js';

// The bill for a booking, on today's schema (bookings, booking_items, payments). Whole rupees.
//   total   = bookings.final_amount (services + parts lines, travel, tax, minus discounts)
//   paid    = sum of payments with status 'paid'. A booking marked paid with no payment rows was
//             paid offline, so its whole total counts as paid. When an admin raises the price of
//             such a booking, admin/booking?action=update first records the old total as an
//             'offline' payment row, so the extra shows up as due.
//             Cash/UPI recorded by the admin (bookings.collected_amount) is added while status is paid.
//   due     = total - paid, never below 0; 0 for cancelled bookings. Refunds are ignored.

export type BillLine = { name: string; quantity: number; price: number; lineTotal: number };
export type Bill = {
  total: number;
  paid: number;
  balanceDue: number;
  status: string;
  paymentStatus: string;
  userId: string;
  items: BillLine[];
  /** Travel, tax and discounts, so the lines add up to the total. */
  charges: { label: string; amount: number }[];
};

type BookingRow = { user_id: string; final_amount: number | null; travel_charges: number | null; service_tax: number | null; status: string; payment_status: string; collected_amount?: number | null };
type ItemRow = { service_name: string | null; quantity: number | null; price: number | null };

export function billFrom(b: BookingRow, rows: ItemRow[], paidAmounts: number[]): Bill {
  const total = Math.round(Number(b.final_amount || 0));
  const items = rows.map(i => {
    const quantity = Number(i.quantity || 1), price = Number(i.price || 0);
    return { name: i.service_name || 'Service', quantity, price, lineTotal: Math.round(price * quantity) };
  });
  const travel = Math.round(Number(b.travel_charges || 0));
  const tax = Math.round(Number(b.service_tax || 0));
  const rest = total - items.reduce((s, i) => s + i.lineTotal, 0) - travel - tax;
  const charges = [
    { label: 'Travel charges', amount: travel },
    { label: 'Service tax', amount: tax },
    { label: rest < 0 ? 'Discount' : 'Other charges', amount: rest },
  ].filter(c => c.amount !== 0);

  const recorded = paidAmounts.reduce((s, a) => s + Number(a || 0), 0);
  const collected = b.payment_status === 'paid' ? Number(b.collected_amount || 0) : 0;
  const paid = b.payment_status === 'paid' && paidAmounts.length === 0 && !collected ? total : Math.round(recorded + collected);
  const balanceDue = b.status === 'cancelled' ? 0 : Math.max(0, total - paid);
  return { total, paid, balanceDue, status: b.status, paymentStatus: b.payment_status, userId: b.user_id, items, charges };
}

/** Amounts of the booking's paid payment rows. Throws on a database error. */
export async function paidPayments(supabase: SupabaseClient, bookingId: string): Promise<number[]> {
  const { data, error } = await supabase.from('payments').select('amount').eq('booking_id', bookingId).eq('status', 'paid');
  if (error) throw new Error(`payments read failed: ${error.message}`);
  return (data || []).map((p: { amount: number }) => Number(p.amount));
}

/** null when the booking does not exist. Throws on a database error. */
export async function getBill(supabase: SupabaseClient, bookingId: string): Promise<Bill | null> {
  const [booking, items, paid] = await Promise.all([
    supabase.from('bookings').select('*').eq('id', bookingId).maybeSingle(),
    supabase.from('booking_items').select('service_name, quantity, price').eq('booking_id', bookingId).order('created_at'),
    paidPayments(supabase, bookingId),
  ]);
  if (booking.error) throw new Error(`booking read failed: ${booking.error.message}`);
  if (items.error) throw new Error(`booking items read failed: ${items.error.message}`);
  if (!booking.data) return null;
  return billFrom(booking.data as BookingRow, (items.data || []) as ItemRow[], paid);
}
