alter table public.items
  add column repeat text check (repeat in ('daily','weekly','monthly','yearly')),
  add column repeat_anchor date,
  add column is_event boolean not null default false,
  add column spawned_from uuid references public.items(id) on delete set null,
  add constraint repeat_needs_date check (repeat is null or due_date is not null),
  add constraint event_needs_repeat check (not is_event or repeat is not null);
create index on public.items(spawned_from);

-- Adding months or years clamps to month end (Jan 31 -> Feb 28 -> Mar 31) because we always count from the anchor.
create function private.nth_date(anchor date, rep text, n int) returns date
language sql immutable set search_path = '' as $$
  select case rep when 'daily' then anchor + n when 'weekly' then anchor + 7 * n
    when 'monthly' then (anchor + make_interval(months => n))::date
    else (anchor + make_interval(years => n))::date end
$$;
create function private.occurs_on(anchor date, rep text, d date) returns boolean
language sql immutable set search_path = '' as $$
  select d >= anchor and case rep
    when 'daily' then true when 'weekly' then (d - anchor) % 7 = 0
    when 'monthly' then d = private.nth_date(anchor, rep, ((extract(year from d) - extract(year from anchor)) * 12 + extract(month from d) - extract(month from anchor))::int)
    when 'yearly' then d = private.nth_date(anchor, rep, (extract(year from d) - extract(year from anchor))::int)
    else false end
$$;

create function private.set_anchor() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.repeat is null then new.repeat_anchor := null;
  elsif tg_op = 'INSERT' then new.repeat_anchor := coalesce(new.repeat_anchor, new.due_date);
  elsif new.due_date is distinct from old.due_date or new.repeat is distinct from old.repeat then new.repeat_anchor := new.due_date;
  end if;
  return new;
end $$;
create trigger set_anchor before insert or update on public.items
  for each row execute function private.set_anchor();

-- Checking off a repeating task creates the next one; undoing removes it again.
create function private.roll_repeat() returns trigger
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
    insert into public.items (space_id, title, due_date, due_time, repeat, repeat_anchor, starred, created_by, spawned_from)
      values (new.space_id, new.title, nxt, new.due_time, new.repeat, new.repeat_anchor, new.starred, new.created_by, new.id);
  elsif old.done_at is not null and new.done_at is null then
    delete from public.items where spawned_from = new.id and done_at is null;
  end if;
  return null;
end $$;
create trigger roll_repeat after update of done_at on public.items
  for each row execute function private.roll_repeat();

create or replace function private.notify_added() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform private.send_push((
      select jsonb_agg(m) from (
        select p.endpoint, p.p256dh, p.auth,
          who.display_name || ' added to ' || s.name as title,
          case when count(*) = 1 then min(n.title)
               else count(*) || ' items: ' || left(string_agg(n.title, ', ' order by n.created_at desc), 150) end as body
        from added n
        join public.spaces s on s.id = n.space_id
        join public.members who on who.user_id = n.created_by
        join public.members them on them.household_id = s.household_id and them.user_id <> n.created_by
          and (s.shared or s.owner_id = them.user_id)
        join public.push_subscriptions p on p.user_id = them.user_id and p.on_partner
        where n.spawned_from is null
        group by p.endpoint, p.p256dh, p.auth, who.display_name, s.id, s.name
      ) m));
  exception when others then
    raise warning 'push failed: %', sqlerrm;
  end;
  return null;
end $$;

-- Timed tasks alert at their time; repeating dates without a time alert at 9am.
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
  cross join lateral (select case when i.is_event then t.today else i.due_date end as day,
                             coalesce(i.due_time, case when i.repeat is not null then time '09:00' end) as at) o
  where i.done_at is null and o.at is not null
    and (case when i.is_event then private.occurs_on(i.repeat_anchor, i.repeat, t.today)
              else i.due_date between current_date - 1 and current_date + 1 end)
    and (i.reminded_at is null or (i.reminded_at at time zone p.timezone)::date < o.day)
    and (o.day + o.at) at time zone p.timezone between now() - interval '15 minutes' and now();
  if ids is null then return; end if;
  update public.items set reminded_at = now() where id = any(ids);
  perform private.send_push(msgs);
end $$;

revoke all on function private.nth_date(date, text, int), private.occurs_on(date, text, date), private.set_anchor(), private.roll_repeat() from public, anon, authenticated;
