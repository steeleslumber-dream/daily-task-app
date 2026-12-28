-- Children's names, used to tag and filter entries that mention them.
alter table public.households add column kids text check (length(kids) <= 200);
grant update (kids) on public.households to authenticated;
