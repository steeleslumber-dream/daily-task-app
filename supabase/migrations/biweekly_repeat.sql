-- Repeats every two weeks.
alter table public.items drop constraint items_repeat_check;
alter table public.items add constraint items_repeat_check check (repeat in ('daily','weekly','biweekly','monthly','yearly'));

create or replace function private.nth_date(anchor date, rep text, n int) returns date
language sql immutable set search_path = '' as $$
  select case rep when 'daily' then anchor + n when 'weekly' then anchor + 7 * n when 'biweekly' then anchor + 14 * n
    when 'monthly' then (anchor + make_interval(months => n))::date
    else (anchor + make_interval(years => n))::date end
$$;
create or replace function private.occurs_on(anchor date, rep text, d date) returns boolean
language sql immutable set search_path = '' as $$
  select d >= anchor and case rep
    when 'daily' then true when 'weekly' then (d - anchor) % 7 = 0 when 'biweekly' then (d - anchor) % 14 = 0
    when 'monthly' then d = private.nth_date(anchor, rep, ((extract(year from d) - extract(year from anchor)) * 12 + extract(month from d) - extract(month from anchor))::int)
    when 'yearly' then d = private.nth_date(anchor, rep, (extract(year from d) - extract(year from anchor))::int)
    else false end
$$;
