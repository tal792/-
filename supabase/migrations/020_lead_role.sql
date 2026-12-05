-- פידבק – תפקיד "אחראית משמרת" (lead): משימות, הודעות וטיפול בדיווחים; בלי סידור, דוחות, הזמנות וניהול עובדים
-- (הוחל ב-Supabase כ-021_lead_role; תיקון avail_deadline הוחל כ-020_avail_deadline_fix ומתועד ב-019)
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('manager','lead','employee'));
create or replace function public.can_manage_tasks()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role in ('manager','lead') and active);
$$;
-- מדיניות: task_templates, tasks (insert/delete/read/update), messages (insert), reports (read/update) עברו ל-can_manage_tasks().
-- tasks_guard: עריכת פרטי משימה מותרת למנהל ולאחראית.
