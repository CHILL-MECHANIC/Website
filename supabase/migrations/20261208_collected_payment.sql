-- How the admin collected money after closing a booking, and how many rupees that was.
ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS collected_via text CHECK (collected_via IN ('cash', 'upi')),
  ADD COLUMN IF NOT EXISTS collected_amount integer;
