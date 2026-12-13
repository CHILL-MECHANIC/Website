-- Second contact number for a customer, edited from the admin booking page.
alter table public.profiles add column if not exists alternate_phone text;
