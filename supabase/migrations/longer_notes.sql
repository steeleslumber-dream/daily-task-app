alter table public.items drop constraint items_note_check;
alter table public.items add constraint items_note_check check (length(note) <= 2000);
