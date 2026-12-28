alter table public.chores
  add column notify boolean not null default false,
  add column remind_time time not null default '09:00',
  add column reminded_on date;

create function private.send_chore_reminders() returns void
language plpgsql security definer set search_path = '' as $$
declare msgs jsonb; ids uuid[];
begin
  select jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth,
           'title', case when c.assignee is null then 'Chore due today' else 'Your turn today' end,
           'body', c.title)),
         array_agg(distinct c.id)
    into msgs, ids
  from public.chores c
  join public.members m on m.household_id = c.household_id and (c.assignee is null or c.assignee = m.user_id)
  join public.push_subscriptions p on p.user_id = m.user_id
  cross join lateral (select (now() at time zone p.timezone)::date as today) t
  where c.notify and c.next_due = t.today and c.reminded_on is distinct from c.next_due
    and (t.today + c.remind_time) at time zone p.timezone between now() - interval '15 minutes' and now();
  if ids is null then return; end if;
  update public.chores set reminded_on = next_due where id = any(ids);
  perform private.send_push(msgs);
end $$;
revoke all on function private.send_chore_reminders() from public, anon, authenticated;
select cron.schedule('chore-reminders', '* * * * *', 'select private.send_chore_reminders()');
