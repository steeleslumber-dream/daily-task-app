-- Bill details, early reminders, and the matching updates to the repeat and reminder functions.
alter table public.items
  add column category text check (length(category) <= 40),
  add column autopay boolean not null default false,
  add column pay_url text check (pay_url ~* '^https://' and length(pay_url) <= 500),
  add column note text check (length(note) <= 500),
  add column remind_days smallint not null default 0 check (remind_days between 0 and 14),
  add column early_reminded date;

create or replace function private.roll_repeat() returns trigger
language plpgsql security definer set search_path = '' as $$
declare today date; after date; nxt date;
begin
  if new.repeat is null or new.is_event then return null; end if;
  if old.done_at is null and new.done_at is not null then
    if exists (select 1 from public.items where spawned_from = new.id) then return null; end if;
    today := (now() at time zone coalesce((select timezone from public.push_subscriptions where user_id = auth.uid() limit 1), 'America/Chicago'))::date;
    -- Missed chores skip ahead; missed monthly or yearly bills each still show up.
    after := case when new.repeat in ('daily','weekly') then greatest(new.due_date, today) else new.due_date end;
    select min(private.nth_date(new.repeat_anchor, new.repeat, n)) into nxt
      from generate_series(0, greatest(after - new.repeat_anchor, 0) + 2) n
      where private.nth_date(new.repeat_anchor, new.repeat, n) > after;
    insert into public.items (space_id, title, due_date, due_time, repeat, repeat_anchor, starred, created_by, spawned_from, kind, amount, assigned_to, category, autopay, pay_url, note, remind_days)
      values (new.space_id, new.title, nxt, new.due_time, new.repeat, new.repeat_anchor, new.starred, new.created_by, new.id, new.kind, new.amount, new.assigned_to, new.category, new.autopay, new.pay_url, new.note, new.remind_days);
  elsif old.done_at is not null and new.done_at is null then
    delete from public.items where spawned_from = new.id and done_at is null;
  end if;
  return null;
end $$;

create or replace function private.send_due_reminders() returns void
language plpgsql security definer set search_path = '' as $$
declare msgs jsonb; ids uuid[];
begin
  select jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth,
           'title', case when i.is_event then 'Today · ' else 'Due now · ' end || s.name, 'body', i.title)),
         array_agg(distinct i.id)
    into msgs, ids
  from public.items i
  join public.spaces s on s.id = i.space_id and s.kind = 'tasks'
  join public.members m on m.household_id = s.household_id and (s.shared or s.owner_id = m.user_id)
  join public.push_subscriptions p on p.user_id = m.user_id and p.on_due
  cross join lateral (select (now() at time zone p.timezone)::date as today) t
  cross join lateral (select case when i.is_event then t.today else coalesce(i.snoozed_until, i.due_date) end as day,
                             coalesce(i.due_time, case when i.repeat is not null or i.is_event or i.kind = 'bill' then time '09:00' end) as at) o
  where i.done_at is null and o.at is not null
    and (case when i.is_event then case when i.repeat is null then i.due_date = t.today else private.occurs_on(i.repeat_anchor, i.repeat, t.today) end
              else coalesce(i.snoozed_until, i.due_date) between current_date - 1 and current_date + 1 end)
    and (i.assigned_to is null or i.assigned_to = m.user_id)
    and (i.reminded_at is null or (i.reminded_at at time zone p.timezone)::date < o.day)
    and (o.day + o.at) at time zone p.timezone between now() - interval '15 minutes' and now();
  if ids is null then return; end if;
  update public.items set reminded_at = now() where id = any(ids);
  perform private.send_push(msgs);
end $$;

create function private.send_bill_reminders() returns void
language plpgsql security definer set search_path = '' as $$
declare msgs jsonb; ids uuid[];
begin
  select jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth,
           'title', 'Bill coming up' || coalesce(' · $' || i.amount, ''),
           'body', i.title || ' is due ' || to_char(i.due_date, 'FMMon FMDD') || case when i.autopay then ' (autopay)' else '' end)),
         array_agg(distinct i.id)
    into msgs, ids
  from public.items i
  join public.spaces s on s.id = i.space_id and s.kind = 'tasks'
  join public.members m on m.household_id = s.household_id and (s.shared or s.owner_id = m.user_id)
  join public.push_subscriptions p on p.user_id = m.user_id and p.on_due
  cross join lateral (select (now() at time zone p.timezone)::date as today) t
  where i.kind = 'bill' and i.done_at is null and i.remind_days > 0
    and i.due_date - i.remind_days = t.today
    and i.early_reminded is distinct from i.due_date
    and (i.assigned_to is null or i.assigned_to = m.user_id)
    and (t.today + time '09:00') at time zone p.timezone between now() - interval '15 minutes' and now();
  if ids is null then return; end if;
  update public.items set early_reminded = due_date where id = any(ids);
  perform private.send_push(msgs);
end $$;
revoke all on function private.send_bill_reminders() from public, anon, authenticated;
select cron.schedule('bill-reminders', '* * * * *', 'select private.send_bill_reminders()');
