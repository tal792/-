-- פידבק – שיבוץ לפי שעות: לכל שיבוץ שעות משלו (ריק = שעות המשמרת), בלי חפיפה לאותו עובד באותו יום
alter table public.assignments add column if not exists start_time time;
alter table public.assignments add column if not exists end_time time;
alter table public.assignments drop constraint if exists assignments_hours_check;
alter table public.assignments add constraint assignments_hours_check
  check ((start_time is null) = (end_time is null) and (end_time is null or end_time > start_time));

create or replace function public.assignments_no_overlap()
returns trigger language plpgsql security definer set search_path = public as $$
declare s time; e time; c record;
begin
  select coalesce(new.start_time, st.start_time), coalesce(new.end_time, st.end_time) into s, e
  from shift_types st where st.id = new.shift_type_id;
  select a.id, coalesce(a.start_time, st.start_time) cs, coalesce(a.end_time, st.end_time) ce, p.full_name into c
  from assignments a join shift_types st on st.id = a.shift_type_id join profiles p on p.id = a.user_id
  where a.user_id = new.user_id and a.day = new.day and a.id <> coalesce(new.id, -1)
    and coalesce(a.start_time, st.start_time) < e and s < coalesce(a.end_time, st.end_time)
  limit 1;
  if c.id is not null then
    raise exception '% כבר משובץ/ת % – %', c.full_name, to_char(c.cs, 'HH24:MI'), to_char(c.ce, 'HH24:MI');
  end if;
  return new;
end $$;
revoke execute on function public.assignments_no_overlap() from public, anon, authenticated;
drop trigger if exists assignments_no_overlap on public.assignments;
create trigger assignments_no_overlap before insert or update on public.assignments
  for each row execute function public.assignments_no_overlap();
