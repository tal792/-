-- פידבק – שיפורים: התראות פוש על משימות, הודעות ודיווחים; רשימת הזמנות מספקים

-- ===== התראות פוש מיידיות =====
-- שולח בקשה לפונקציה shift-reminders במצב notify (ברקע, דרך pg_net)
create or replace function public.push_notify(p_users uuid[], p_title text, p_body text, p_url text default './#home')
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_users is null or cardinality(p_users) = 0 then return; end if;
  perform net.http_post(
    url := 'https://bwayjtxstzsslzsiptzv.supabase.co/functions/v1/shift-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json',
                 'x-cron-secret', (select value from app_secrets where key = 'cron')),
    body := jsonb_build_object('notify', jsonb_build_object('users', p_users, 'title', p_title, 'body', p_body, 'url', p_url)));
end $$;
revoke execute on function public.push_notify(uuid[], text, text, text) from public, anon, authenticated;

create or replace function public.notify_on_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare users uuid[]; sender text;
begin
  select full_name into sender from profiles where id = auth.uid();
  if tg_table_name = 'messages' then
    users := case when new.recipient_id is not null then array[new.recipient_id]
      else array(select id from profiles where active and id <> coalesce(new.sender_id, '00000000-0000-0000-0000-000000000000')) end;
    perform push_notify(users, '💬 הודעה מ' || coalesce(sender, 'המנהל'), left(new.body, 180), './#messages');
  elsif tg_table_name = 'tasks' then
    if new.template_id is not null then return new; end if;  -- משימות חוזרות לא שולחות התראה
    users := case when new.assignee_id is not null then array[new.assignee_id]
      else array(select id from profiles where active and role = 'employee') end;
    perform push_notify(users, '✅ משימה חדשה', new.title ||
      coalesce(' · יעד ' || to_char(new.due_at at time zone 'Asia/Jerusalem', 'HH24:MI'), ''), './#tasks');
  elsif tg_table_name = 'reports' then
    users := array(select id from profiles where active and role = 'manager' and id <> new.created_by);
    perform push_notify(users,
      case new.kind when 'problem' then '⚠️ בעיה בחנות' when 'shortage' then '📦 חוסר במלאי'
                    when 'damaged' then '💔 מוצר פגום' else '🚚 סחורה התקבלה' end,
      coalesce(sender, '') || ': ' || new.title || coalesce(' · ' || new.quantity, ''), './#home');
  end if;
  return new;
end $$;
revoke execute on function public.notify_on_insert() from public, anon, authenticated;

drop trigger if exists notify_messages on public.messages;
create trigger notify_messages after insert on public.messages for each row execute function public.notify_on_insert();
drop trigger if exists notify_tasks on public.tasks;
create trigger notify_tasks after insert on public.tasks for each row execute function public.notify_on_insert();
drop trigger if exists notify_reports on public.reports;
create trigger notify_reports after insert on public.reports for each row execute function public.notify_on_insert();

-- ===== רשימת הזמנות: חוסרים שהוזמנו מספק =====
alter table public.reports add column if not exists ordered_at timestamptz;
alter table public.reports add column if not exists ordered_by uuid references public.profiles(id) on delete set null;
-- מנהל יכול להוסיף פריט לרשימה בעצמו (כבר מכוסה ע"י "reports: insert self")
