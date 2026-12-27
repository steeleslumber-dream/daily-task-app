create table public.recipes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household() references public.households(id) on delete cascade,
  title text not null check (length(title) between 1 and 200),
  type text not null default 'Comfort' check (length(type) <= 40),
  servings smallint not null default 4 check (servings between 1 and 30),
  ingredients text not null default '' check (length(ingredients) <= 3000),
  steps text not null default '' check (length(steps) <= 6000),
  created_at timestamptz not null default now()
);
create table public.chores (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household() references public.households(id) on delete cascade,
  title text not null check (length(title) between 1 and 200),
  repeat text not null default 'weekly' check (repeat in ('daily', 'weekly', 'biweekly', 'monthly', 'quarterly')),
  next_due date not null,
  assignee uuid references auth.users(id) on delete set null,
  rotate boolean not null default false,
  last_done_at timestamptz,
  last_done_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.spending (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household() references public.households(id) on delete cascade,
  day date not null,
  amount numeric(9,2) not null check (amount > 0),
  category text not null check (category in ('Groceries', 'Dining out', 'Gas', 'Household', 'Fun', 'Other')),
  note text not null default '' check (length(note) <= 200),
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table public.budgets (
  household_id uuid not null default private.my_household() references public.households(id) on delete cascade,
  category text not null check (category in ('Bills', 'Groceries', 'Dining out', 'Gas', 'Household', 'Fun', 'Other')),
  amount numeric(9,2) not null check (amount >= 0),
  created_at timestamptz not null default now(),
  primary key (household_id, category)
);
do $$
declare t text;
begin
  foreach t in array array['recipes', 'chores', 'spending', 'budgets'] loop
    execute format('create index on public.%I(household_id)', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy "household %s" on public.%I for all to authenticated using (household_id = (select private.my_household())) with check (household_id = (select private.my_household()))', t, t);
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end $$;
