-- Splitting a bill between household members, and who has paid their part.
alter table public.items add column split jsonb check (split is null or jsonb_typeof(split -> 'shares') = 'object');

create table public.bill_paid (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (item_id, user_id)
);
alter table public.bill_paid enable row level security;
revoke all on public.bill_paid from anon, authenticated;
grant select, insert, delete on public.bill_paid to authenticated;
-- The lookup in items runs under the items rules, so marks are only visible with their bill.
create policy "see share marks" on public.bill_paid for select to authenticated
  using (exists (select 1 from public.items i where i.id = item_id));
create policy "add share marks" on public.bill_paid for insert to authenticated
  with check (exists (select 1 from public.items i where i.id = item_id and i.split -> 'shares' ? user_id::text));
create policy "remove share marks" on public.bill_paid for delete to authenticated
  using (exists (select 1 from public.items i where i.id = item_id));
alter publication supabase_realtime add table public.bill_paid;

-- The next copy of a repeating bill keeps the same split.
create function private.keep_split() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.spawned_from is not null and new.split is null then
    select split into new.split from public.items where id = new.spawned_from;
  end if;
  return new;
end $$;
create trigger keep_split before insert on public.items for each row execute function private.keep_split();

-- Once everyone in the split has paid, the bill is paid.
create function private.finish_split() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.items i set done_at = now()
   where i.id = new.item_id and i.done_at is null and i.split is not null
     and not exists (select 1 from jsonb_object_keys(i.split -> 'shares') k
                     where not exists (select 1 from public.bill_paid p where p.item_id = i.id and p.user_id::text = k));
  return null;
end $$;
create trigger finish_split after insert on public.bill_paid for each row execute function private.finish_split();
