-- Analytics reads filter bookings by lifecycle time, status, and technician.
-- These indexes do not change booking data or row-level security.
CREATE INDEX IF NOT EXISTS idx_bookings_created_at ON public.bookings (created_at);
CREATE INDEX IF NOT EXISTS idx_bookings_completed_at ON public.bookings (completed_at);
CREATE INDEX IF NOT EXISTS idx_bookings_cancelled_at ON public.bookings (cancelled_at);
CREATE INDEX IF NOT EXISTS idx_bookings_assigned_at ON public.bookings (assigned_at);
CREATE INDEX IF NOT EXISTS idx_bookings_status_technician ON public.bookings (status, technician_id);
CREATE INDEX IF NOT EXISTS idx_booking_items_booking_id ON public.booking_items (booking_id);
CREATE INDEX IF NOT EXISTS idx_payments_booking_status ON public.payments (booking_id, status);
