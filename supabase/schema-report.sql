-- Read-only. Paste into the Supabase SQL editor, run, and send back the result (all rows).
-- It lists structure only (columns, types, constraints, indexes, triggers, policies, enum labels),
-- plus counts of rate-card rows per price_type. No customer data.

select 'column' as kind, table_name as tbl,
       column_name || ' ' || udt_name
         || case when is_nullable = 'NO' then ' not null' else '' end
         || coalesce(' default ' || column_default, '')
         || case when is_generated = 'ALWAYS' then ' generated as ' || generation_expression else '' end as detail
from information_schema.columns
where table_schema = 'public'
  and table_name in ('service_parts', 'part_labour_caps') -- the others were reported on 2026-11-24

union all
select 'constraint', conrelid::regclass::text, conname || ': ' || pg_get_constraintdef(oid)
from pg_constraint
where conrelid::regclass::text in ('service_parts', 'booking_parts', 'part_labour_caps', 'payments', 'bookings')

union all
select 'index', tablename, indexdef
from pg_indexes
where schemaname = 'public' and tablename in ('service_parts', 'booking_parts', 'part_labour_caps', 'payments')

union all
select 'trigger', tgrelid::regclass::text, pg_get_triggerdef(oid)
from pg_trigger
where not tgisinternal and tgrelid::regclass::text in ('service_parts', 'booking_parts', 'bookings', 'payments')

union all
select 'policy', tablename, policyname || ' ' || cmd || ' to ' || array_to_string(roles, ',')
         || coalesce(' using (' || qual || ')', '') || coalesce(' check (' || with_check || ')', '')
from pg_policies
where schemaname = 'public'

union all
select 'enum', t.typname, string_agg(e.enumlabel, ', ' order by e.enumsortorder)
from pg_type t join pg_enum e on e.enumtypid = t.oid
group by t.typname

union all
select 'rate card', 'service_parts', coalesce(price_type::text, 'null') || ': ' || count(*) || ' rows, '
         || count(*) filter (where price is null) || ' without price, '
         || count(*) filter (where needs_review) || ' need review'
from public.service_parts
group by price_type

order by 1, 2, 3;
