-- How a booking was created: admin dashboard, website, or mobile app.
ALTER TABLE public.bookings
ADD COLUMN IF NOT EXISTS created_via TEXT;

ALTER TABLE public.bookings
DROP CONSTRAINT IF EXISTS bookings_created_via_check;

ALTER TABLE public.bookings
ADD CONSTRAINT bookings_created_via_check
CHECK (created_via IS NULL OR created_via IN ('admin', 'website', 'mobile'));

UPDATE public.bookings
SET created_via = 'admin'
WHERE created_by_admin = TRUE
  AND (created_via IS NULL OR created_via <> 'admin');

CREATE INDEX IF NOT EXISTS idx_bookings_created_via
  ON public.bookings(created_via);
