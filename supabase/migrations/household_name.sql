-- A name for the household that either member can change.
alter table public.households add column name text check (length(name) between 1 and 40);
grant update (name) on public.households to authenticated;
create policy "name own household" on public.households for update to authenticated
  using (id = (select private.my_household())) with check (id = (select private.my_household()));
alter publication supabase_realtime add table public.households;
