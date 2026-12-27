create extension if not exists pg_net;
create extension if not exists pg_cron;

create table private.push_config (
  id int primary key default 1 check (id = 1),
  public_key text,
  private_key text,
  hook_secret text not null default encode(extensions.gen_random_bytes(32), 'hex')
);
alter table private.push_config enable row level security;
insert into private.push_config default values;

create table public.push_subscriptions (
  endpoint text primary key check (endpoint ~ '^https://([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)/'),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  timezone text not null default 'America/Chicago',
  on_partner boolean not null default true,
  on_due boolean not null default true,
  created_at timestamptz not null default now()
);
create index on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
create policy "own subscriptions" on public.push_subscriptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.push_subscriptions from anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

create function private.check_timezone() returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    new.timezone := 'America/Chicago';
  end if;
  return new;
end $$;
create trigger check_timezone before insert or update on public.push_subscriptions
  for each row execute function private.check_timezone();

alter table public.items add column reminded_at timestamptz;
create function private.reset_reminder() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.due_date is distinct from old.due_date or new.due_time is distinct from old.due_time then
    new.reminded_at := null;
  end if;
  return new;
end $$;
create trigger reset_reminder before update on public.items
  for each row execute function private.reset_reminder();

create function private.send_push(messages jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if messages is null then return; end if;
  perform net.http_post(
    url := 'https://atlguqzaewavwgsmopxf.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-hook-secret', (select hook_secret from private.push_config)),
    body := jsonb_build_object('messages', messages),
    timeout_milliseconds := 10000);
end $$;

-- One alert per batch, so pasting twenty groceries does not send twenty.
create function private.notify_added() returns trigger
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
        group by p.endpoint, p.p256dh, p.auth, who.display_name, s.id, s.name
      ) m));
  exception when others then
    raise warning 'push failed: %', sqlerrm;  -- never block adding an item
  end;
  return null;
end $$;
create trigger notify_added after insert on public.items
  referencing new table as added for each statement execute function private.notify_added();

create function private.send_due_reminders() returns void
language plpgsql security definer set search_path = '' as $$
declare msgs jsonb; ids uuid[];
begin
  select jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth,
           'title', 'Due now · ' || s.name, 'body', i.title)),
         array_agg(distinct i.id)
    into msgs, ids
  from public.items i
  join public.spaces s on s.id = i.space_id and s.kind = 'tasks'
  join public.members m on m.household_id = s.household_id and (s.shared or s.owner_id = m.user_id)
  join public.push_subscriptions p on p.user_id = m.user_id and p.on_due
  where i.done_at is null and i.reminded_at is null and i.due_time is not null
    and i.due_date between current_date - 1 and current_date + 1
    and (i.due_date + i.due_time) at time zone p.timezone between now() - interval '15 minutes' and now();
  if ids is null then return; end if;
  update public.items set reminded_at = now() where id = any(ids);
  perform private.send_push(msgs);
end $$;

-- Only the sender function (service role) may use these.
create function public.push_config() returns table (public_key text, private_key text, hook_secret text)
language sql security definer set search_path = '' as $$ select public_key, private_key, hook_secret from private.push_config $$;
create function public.push_save_keys(pub text, priv text) returns void
language sql security definer set search_path = '' as $$ update private.push_config set public_key = pub, private_key = priv where public_key is null $$;
create function public.push_drop(dead text) returns void
language sql security definer set search_path = '' as $$ delete from public.push_subscriptions where endpoint = dead $$;
revoke all on function public.push_config(), public.push_save_keys(text, text), public.push_drop(text) from public, anon, authenticated;
grant execute on function public.push_config(), public.push_save_keys(text, text), public.push_drop(text) to service_role;
revoke all on function private.send_push(jsonb), private.notify_added(), private.send_due_reminders(), private.check_timezone(), private.reset_reminder() from public, anon, authenticated;

select cron.schedule('due-reminders', '* * * * *', 'select private.send_due_reminders()');
