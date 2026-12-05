-- פידבק – משתמש נסתר (למשל demo לתצוגה כעובד): לא מופיע ברשימות, בסידור ובדוחות
alter table public.profiles add column if not exists hidden boolean not null default false;
create or replace function public.staff_list()
returns table (id uuid, full_name text, role text, active boolean)
language sql stable security definer set search_path = public as $$
  select id, full_name, role, active from profiles where auth.uid() is not null and not hidden order by full_name;
$$;
