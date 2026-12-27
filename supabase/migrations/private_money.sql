-- Spending and budgets belong to one person. The others can read them only while every member has agreed to combine.
alter table public.members add column share_money boolean not null default false;
grant update (share_money) on public.members to authenticated;

create function private.money_combined() returns boolean language sql stable security definer set search_path = '' as $$
  select count(*) > 1 and bool_and(share_money) from public.members where household_id = private.my_household();
$$;
revoke all on function private.money_combined() from public;
grant execute on function private.money_combined() to authenticated;

drop policy "household spending" on public.spending;
create policy "see own or combined spending" on public.spending for select to authenticated
  using (household_id = (select private.my_household()) and (created_by = (select auth.uid()) or (select private.money_combined())));
create policy "add own spending" on public.spending for insert to authenticated
  with check (household_id = (select private.my_household()) and created_by = (select auth.uid()));
create policy "change own spending" on public.spending for update to authenticated
  using (created_by = (select auth.uid())) with check (created_by = (select auth.uid()) and household_id = (select private.my_household()));
create policy "remove own spending" on public.spending for delete to authenticated
  using (created_by = (select auth.uid()));

-- The table was empty when this ran, so no budgets needed moving.
drop policy "household budgets" on public.budgets;
alter table public.budgets drop constraint budgets_pkey;
alter table public.budgets add column user_id uuid not null default auth.uid() references auth.users(id) on delete cascade;
alter table public.budgets add primary key (user_id, category);
create policy "see own or combined budgets" on public.budgets for select to authenticated
  using (household_id = (select private.my_household()) and (user_id = (select auth.uid()) or (select private.money_combined())));
create policy "add own budgets" on public.budgets for insert to authenticated
  with check (household_id = (select private.my_household()) and user_id = (select auth.uid()));
create policy "change own budgets" on public.budgets for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and household_id = (select private.my_household()));
create policy "remove own budgets" on public.budgets for delete to authenticated
  using (user_id = (select auth.uid()));
