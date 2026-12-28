-- "School" is its own event type, so school dates can be filtered.
alter table public.items drop constraint items_kind_check;
alter table public.items add constraint items_kind_check check (kind in ('birthday','anniversary','vacation','holiday','appointment','school','bill'));

create or replace function private.set_kind() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.kind is null and new.is_event then
    new.kind := case when new.title ilike '%anniversary' then 'anniversary' else 'birthday' end;
  end if;
  new.is_event := coalesce(new.kind in ('birthday','anniversary','vacation','holiday','appointment','school'), false);
  if new.is_event then new.done_at := null; end if;
  return new;
end $$;
