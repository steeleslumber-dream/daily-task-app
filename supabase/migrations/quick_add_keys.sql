-- One private key per person for adding tasks by voice. Only a hash of it is stored.
create table public.quick_keys (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
alter table public.quick_keys enable row level security;
revoke all on public.quick_keys from anon, authenticated;
grant select, insert, update, delete on public.quick_keys to authenticated;
create policy "own quick key" on public.quick_keys for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
