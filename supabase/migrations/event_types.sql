alter table public.items
  add column kind text check (kind in ('birthday','anniversary','vacation','holiday','appointment','bill')),
  add column end_date date,
  drop constraint event_needs_repeat;
update public.items set kind = case when title ilike '%anniversary' then 'anniversary' else 'birthday' end where is_event;
alter table public.items
  add constraint event_needs_date check (not is_event or due_date is not null),
  add constraint end_after_start check (end_date is null or (due_date is not null and end_date >= due_date));

-- The type decides whether something is an event (shown on its day, never checked off).
create function private.set_kind() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.kind is null and new.is_event then
    new.kind := case when new.title ilike '%anniversary' then 'anniversary' else 'birthday' end;
  end if;
  new.is_event := coalesce(new.kind in ('birthday','anniversary','vacation','holiday','appointment'), false);
  if new.is_event then new.done_at := null; end if;
  return new;
end $$;
revoke all on function private.set_kind() from public, anon, authenticated;
create trigger set_kind before insert or update on public.items
  for each row execute function private.set_kind();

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
    insert into public.items (space_id, title, due_date, due_time, repeat, repeat_anchor, starred, created_by, spawned_from, kind)
      values (new.space_id, new.title, nxt, new.due_time, new.repeat, new.repeat_anchor, new.starred, new.created_by, new.id, new.kind);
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
  cross join lateral (select case when i.is_event then t.today else i.due_date end as day,
                             coalesce(i.due_time, case when i.repeat is not null or i.is_event then time '09:00' end) as at) o
  where i.done_at is null and o.at is not null
    and (case when i.is_event then case when i.repeat is null then i.due_date = t.today else private.occurs_on(i.repeat_anchor, i.repeat, t.today) end
              else i.due_date between current_date - 1 and current_date + 1 end)
    and (i.reminded_at is null or (i.reminded_at at time zone p.timezone)::date < o.day)
    and (o.day + o.at) at time zone p.timezone between now() - interval '15 minutes' and now();
  if ids is null then return; end if;
  update public.items set reminded_at = now() where id = any(ids);
  perform private.send_push(msgs);
end $$;
