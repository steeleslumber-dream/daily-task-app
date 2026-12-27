-- One linked bank account per person. Only the server function can read this table: it holds Plaid access tokens.
create table public.bank_links (
  user_id uuid primary key references auth.users(id) on delete cascade,
  env text not null,
  access_token text not null,
  item_id text not null,
  institution text,
  account_id text,
  account_name text,
  mask text,
  balance numeric(14,2),
  available numeric(14,2),
  updated_at timestamptz
);
alter table public.bank_links enable row level security;
revoke all on public.bank_links from anon, authenticated;
grant select, insert, update, delete on public.bank_links to service_role;
