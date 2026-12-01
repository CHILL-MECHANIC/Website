-- A booking that becomes 'completed' is marked paid.
-- Done in the database so every path is covered: the admin list (Close / Mark completed),
-- the admin booking API and edit page, and the TechnicianApp, which writes bookings directly.
--
-- Only on the change INTO 'completed', so an admin can still set payment back to pending afterwards.
-- 'refunded' is never overwritten.
-- Bill maths (api/_lib/balance.ts) is unaffected for prepaid bookings: once payment rows exist,
-- the balance comes from them, so extra parts added after an online payment still show as due.

create or replace function public.mark_completed_booking_paid()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'completed'
     and (tg_op = 'INSERT' or old.status is distinct from 'completed')
     and new.payment_status not in ('paid', 'refunded') then
    new.payment_status := 'paid';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_completed_marks_paid on public.bookings;
create trigger trg_completed_marks_paid
  before insert or update of status on public.bookings
  for each row execute function public.mark_completed_booking_paid();

-- Rollback:
-- drop trigger if exists trg_completed_marks_paid on public.bookings;
-- drop function if exists public.mark_completed_booking_paid();
