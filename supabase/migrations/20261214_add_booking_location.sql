-- Where the customer's device was when they placed the booking (not necessarily the service address).
alter table public.bookings
  add column if not exists latitude double precision,
  add column if not exists longitude double precision,
  add column if not exists location_accuracy double precision;
