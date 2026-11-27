-- פידבק – הקשחת אבטחה (לפי בדיקת האבטחה של Supabase)

-- שמות העובדים לכל עובד מחובר, דרך פונקציה במקום view שעוקף RLS
drop view if exists public.staff_names;
create or replace function public.staff_list()
returns table (id uuid, full_name text, role text, active boolean)
language sql stable security definer set search_path = public as $$
  select id, full_name, role, active from profiles where auth.uid() is not null order by full_name;
$$;

-- אף פונקציה לא זמינה למי שלא מחובר
revoke execute on function public.staff_list(), public.is_manager(), public.generate_tasks(date),
  public.handle_new_user(), public.tasks_guard(), public.tasks_log_insert(), public.reports_log()
  from public, anon;
-- פונקציות טריגר לא נקראות ישירות גם ע"י משתמשים מחוברים
revoke execute on function public.handle_new_user(), public.tasks_guard(), public.tasks_log_insert(), public.reports_log()
  from authenticated;
grant execute on function public.staff_list(), public.is_manager(), public.generate_tasks(date) to authenticated;
