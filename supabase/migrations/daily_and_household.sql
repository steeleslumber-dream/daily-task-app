alter table public.items
  add column assigned_to uuid references public.members(user_id) on delete set null,
  add column snoozed_until date,
  add column amount numeric(10,2) check (amount >= 0);

-- Only people who can see a list can be given something on it. A new date ends a snooze.
create function private.check_item_extras() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.assigned_to is not null and not exists (
    select 1 from public.spaces s join public.members m on m.household_id = s.household_id
    where s.id = new.space_id and m.user_id = new.assigned_to and (s.shared or s.owner_id = m.user_id)) then
    new.assigned_to := null;
  end if;
  if tg_op = 'UPDATE' then
    if new.due_date is distinct from old.due_date then new.snoozed_until := null; end if;
    if new.snoozed_until is distinct from old.snoozed_until then new.reminded_at := null; end if;
  end if;
  return new;
end $$;
create trigger check_item_extras before insert or update on public.items
  for each row execute function private.check_item_extras();

create table public.favorites (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces(id) on delete cascade,
  title text not null check (length(title) between 1 and 500),
  created_at timestamptz not null default now()
);
create unique index on public.favorites(space_id, lower(title));

create table public.meals (
  household_id uuid not null default private.my_household() references public.households(id) on delete cascade,
  day date not null,
  name text not null check (length(name) between 1 and 200),
  ingredients text not null default '' check (length(ingredients) <= 3000),
  primary key (household_id, day)
);

create table public.packing (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.items(id) on delete cascade,
  title text not null check (length(title) between 1 and 200),
  checked boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.packing(trip_id);

-- Gift ideas belong to the person who wrote them; nobody else in the household can read them.
create table public.gift_ideas (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (length(title) between 1 and 200),
  checked boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.gift_ideas(item_id);
create index on public.gift_ideas(user_id);

alter table public.favorites enable row level security;
alter table public.meals enable row level security;
alter table public.packing enable row level security;
alter table public.gift_ideas enable row level security;
revoke all on public.favorites, public.meals, public.packing, public.gift_ideas from anon, authenticated;
grant select, insert, update, delete on public.favorites, public.meals, public.packing, public.gift_ideas to authenticated;
create policy "household favorites" on public.favorites for all to authenticated
  using (private.can_see_space(space_id)) with check (private.can_see_space(space_id));
create policy "household meals" on public.meals for all to authenticated
  using (household_id = (select private.my_household())) with check (household_id = (select private.my_household()));
-- The lookup in items runs under the items rules, so a list is only visible with its trip.
create policy "packing follows trip" on public.packing for all to authenticated
  using (exists (select 1 from public.items i where i.id = trip_id))
  with check (exists (select 1 from public.items i where i.id = trip_id));
create policy "own gift ideas" on public.gift_ideas for all to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.items i where i.id = item_id))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.items i where i.id = item_id));
alter publication supabase_realtime add table public.favorites, public.meals, public.packing, public.gift_ideas;

-- Morning summary. The rounded location is only stored if the summary is turned on, to add the forecast.
alter table public.push_subscriptions
  add column summary_time time,
  add column last_summary date,
  add column lat numeric(5,2),
  add column lon numeric(5,2);

create function private.send_summaries() returns void
language plpgsql security definer set search_path = '' as $$
declare sub record; plans text; tasks text; dinner text; msgs jsonb := '[]';
begin
  for sub in
    select p.*, m.household_id, t.today from public.push_subscriptions p
    join public.members m on m.user_id = p.user_id
    cross join lateral (select (now() at time zone p.timezone)::date as today) t
    where p.summary_time is not null and (p.last_summary is null or p.last_summary < t.today)
      and (t.today + p.summary_time) at time zone p.timezone between now() - interval '15 minutes' and now()
  loop
    select 'Plans: ' || string_agg(i.title, ', ') into plans
    from public.items i join public.spaces s on s.id = i.space_id
    where s.household_id = sub.household_id and (s.shared or s.owner_id = sub.user_id) and i.is_event
      and case when i.repeat is null then sub.today between i.due_date and coalesce(i.end_date, i.due_date)
               else private.occurs_on(i.repeat_anchor, i.repeat, sub.today) end;
    select count(*) || ' to do: ' || left(string_agg(i.title, ', ' order by i.starred desc, i.due_date), 140) into tasks
    from public.items i join public.spaces s on s.id = i.space_id and s.kind = 'tasks'
    where s.household_id = sub.household_id and (s.shared or s.owner_id = sub.user_id)
      and not i.is_event and i.done_at is null
      and (coalesce(i.snoozed_until, i.due_date) is null or coalesce(i.snoozed_until, i.due_date) <= sub.today)
      and (i.assigned_to is null or i.assigned_to = sub.user_id)
    having count(*) > 0;
    select 'Dinner: ' || name into dinner from public.meals where household_id = sub.household_id and day = sub.today;
    msgs := msgs || jsonb_build_object('endpoint', sub.endpoint, 'p256dh', sub.p256dh, 'auth', sub.auth,
      'title', 'Your day', 'body', coalesce(nullif(concat_ws(E'\n', plans, tasks, dinner), ''), 'Nothing planned today.'),
      'lat', sub.lat, 'lon', sub.lon);
    update public.push_subscriptions set last_summary = sub.today where endpoint = sub.endpoint;
  end loop;
  if jsonb_array_length(msgs) > 0 then perform private.send_push(msgs); end if;
end $$;
revoke all on function private.check_item_extras(), private.send_summaries() from public, anon, authenticated;
select cron.schedule('daily-summary', '* * * * *', 'select private.send_summaries()');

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
    insert into public.items (space_id, title, due_date, due_time, repeat, repeat_anchor, starred, created_by, spawned_from, kind, amount, assigned_to)
      values (new.space_id, new.title, nxt, new.due_time, new.repeat, new.repeat_anchor, new.starred, new.created_by, new.id, new.kind, new.amount, new.assigned_to);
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
                             coalesce(i.due_time, case when i.repeat is not null or i.is_event then time '09:00' end) as at) o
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
