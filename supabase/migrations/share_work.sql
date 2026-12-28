-- Work is visible to the whole household by default. Errands stays private.
create or replace function private.add_private_spaces(h uuid) returns void language sql security definer set search_path = '' as $$
  insert into public.spaces (household_id, owner_id, name, color, shared) values
    (h, auth.uid(), 'Work', '#4338ca', true),
    (h, auth.uid(), 'Errands', '#0f6b63', false)
$$;
update public.spaces set shared = true where name = 'Work' and kind = 'tasks';
