-- Each gift idea is private unless its owner shares it with the household.
alter table public.gift_ideas add column shared boolean not null default false;

drop policy "own gift ideas" on public.gift_ideas;
revoke update on public.gift_ideas from authenticated;
grant update (checked, shared) on public.gift_ideas to authenticated;

-- The lookup in items runs under the items rules, so ideas on a private list stay with its owner.
create policy "see own or shared ideas" on public.gift_ideas for select to authenticated
  using ((user_id = (select auth.uid()) or shared) and exists (select 1 from public.items i where i.id = item_id));
create policy "add own ideas" on public.gift_ideas for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.items i where i.id = item_id));
-- Either person can tick off a shared idea. Only the owner can make it private again.
create policy "update own or shared ideas" on public.gift_ideas for update to authenticated
  using ((user_id = (select auth.uid()) or shared) and exists (select 1 from public.items i where i.id = item_id))
  with check ((user_id = (select auth.uid()) or shared) and exists (select 1 from public.items i where i.id = item_id));
create policy "remove own ideas" on public.gift_ideas for delete to authenticated
  using (user_id = (select auth.uid()));
