-- No travel charges on any booking.
-- 1. New rows: the column defaulted to 50; any insert that omitted it got ₹50 travel.
alter table public.bookings alter column travel_charges set default 0;

-- 2. Open bookings: take travel out of what the customer owes. Paid and cancelled bookings keep
--    their history (their totals were already settled). final_amount is what the bill and
--    Razorpay orders charge (api/_lib/balance.ts), so it drops by the same amount.
update public.bookings
set final_amount = final_amount - travel_charges,
    travel_charges = 0,
    updated_at = now()
where travel_charges <> 0
  and payment_status <> 'paid'
  and status <> 'cancelled';
