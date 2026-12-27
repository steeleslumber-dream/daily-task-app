-- Who fronted a split bill, settling up, paydays and savings goals.
alter table public.items add column paid_by uuid references auth.users(id) on delete set null;
create function private.clear_payer() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.done_at is null then new.paid_by := null; end if;
  return new;
end $$;
create trigger clear_payer before insert or update on public.items for each row execute function private.clear_payer();

create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household() references public.households(id) on delete cascade,
  from_user uuid not null references auth.users(id) on delete cascade,
  to_user uuid not null references auth.users(id) on delete cascade,
  amount numeric(9,2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  check (from_user <> to_user)
);
create table public.paydays (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  frequency text not null check (frequency in ('weekly', 'biweekly', 'semimonthly', 'monthly')),
  next_day date not null,
  second_day smallint check (second_day between 1 and 31),
  created_at timestamptz not null default now()
);
create table public.goals (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household() references public.households(id) on delete cascade,
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (length(title) between 1 and 100),
  target numeric(9,2) not null check (target > 0),
  saved numeric(9,2) not null default 0 check (saved >= 0),
  due date,
  shared boolean not null default false,
  created_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['settlements', 'paydays', 'goals'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end $$;

grant select, insert, delete on public.settlements to authenticated;
create policy "see settlements" on public.settlements for select to authenticated
  using (household_id = (select private.my_household()));
create policy "record own settlements" on public.settlements for insert to authenticated
  with check (household_id = (select private.my_household()) and (select auth.uid()) in (from_user, to_user)
    and (select count(*) from public.members m where m.household_id = settlements.household_id and m.user_id in (from_user, to_user)) = 2);
create policy "remove own settlements" on public.settlements for delete to authenticated
  using (household_id = (select private.my_household()) and (select auth.uid()) in (from_user, to_user));

grant select, insert, update, delete on public.paydays to authenticated;
create policy "own payday" on public.paydays for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, insert, delete on public.goals to authenticated;
grant update (title, target, saved, due, shared) on public.goals to authenticated;
create policy "see goals" on public.goals for select to authenticated
  using (household_id = (select private.my_household()) and (created_by = (select auth.uid()) or shared));
create policy "add goals" on public.goals for insert to authenticated
  with check (household_id = (select private.my_household()) and created_by = (select auth.uid()));
create policy "change goals" on public.goals for update to authenticated
  using (household_id = (select private.my_household()) and (created_by = (select auth.uid()) or shared))
  with check (household_id = (select private.my_household()) and (created_by = (select auth.uid()) or shared));
create policy "remove own goals" on public.goals for delete to authenticated
  using (created_by = (select auth.uid()));
