create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household() references public.households(id) on delete cascade,
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 200),
  phone text check (length(phone) <= 40),
  phone2 text check (length(phone2) <= 40),
  email text check (length(email) <= 200),
  address text check (length(address) <= 400),
  notes text check (length(notes) <= 2000),
  shared boolean not null default true,
  created_at timestamptz not null default now()
);
create index on public.contacts(household_id);
alter table public.contacts enable row level security;
revoke all on public.contacts from anon, authenticated;
grant select, insert, delete on public.contacts to authenticated;
grant update (name, phone, phone2, email, address, notes, shared) on public.contacts to authenticated;
create policy "see own or shared contacts" on public.contacts for select to authenticated
  using (household_id = (select private.my_household()) and (created_by = (select auth.uid()) or shared));
create policy "add own contacts" on public.contacts for insert to authenticated
  with check (household_id = (select private.my_household()) and created_by = (select auth.uid()));
-- Either person can correct a shared contact. Only whoever added it can make it private or delete it.
create policy "change own or shared contacts" on public.contacts for update to authenticated
  using (household_id = (select private.my_household()) and (created_by = (select auth.uid()) or shared))
  with check (household_id = (select private.my_household()) and (created_by = (select auth.uid()) or shared));
create policy "remove own contacts" on public.contacts for delete to authenticated
  using (created_by = (select auth.uid()));
alter publication supabase_realtime add table public.contacts;
