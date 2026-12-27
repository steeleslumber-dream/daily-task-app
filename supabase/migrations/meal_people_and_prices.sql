alter table public.meals add column people smallint not null default 4 check (people between 1 and 30);

-- Prices the household has entered, per store. Shared by both people.
create table public.prices (
  household_id uuid not null default private.my_household() references public.households(id) on delete cascade,
  store text not null check (store in ('ALDI', 'Walmart', 'Target', 'Hy-Vee', 'Cub Foods')),
  item text not null check (length(item) between 1 and 500),
  price numeric(7,2) not null check (price > 0),
  primary key (household_id, store, item)
);
alter table public.prices enable row level security;
revoke all on public.prices from anon, authenticated;
grant select, insert, update, delete on public.prices to authenticated;
create policy "household prices" on public.prices for all to authenticated
  using (household_id = (select private.my_household())) with check (household_id = (select private.my_household()));
alter publication supabase_realtime add table public.prices;
