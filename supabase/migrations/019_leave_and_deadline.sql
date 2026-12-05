-- פידבק – בקשות חופש/מחלה באישור מנהל, ונעילת אילוצים: לשבוע הבא אפשר להגיש עד יום שלישי (כולל)

-- ===== נעילת אילוצים =====
-- שבוע שמתחיל בראשון W נסגר להגשה בסוף יום שלישי שלפניו (W-5). מנהל פטור.
create or replace function public.avail_deadline()
returns trigger language plpgsql security definer set search_path = public as $$
declare rec jsonb := to_jsonb(coalesce(new, old)); wk date;
begin
  if public.is_manager() then return coalesce(new, old); end if;
  wk := case when tg_table_name = 'availability' then public.week_of((rec->>'day')::date) else (rec->>'week_start')::date end;
  if (now() at time zone 'Asia/Jerusalem')::date > wk - 5 then
    raise exception 'הגשת האילוצים לשבוע הזה נסגרה ביום שלישי';
  end if;
  return coalesce(new, old);
end $$;
revoke execute on function public.avail_deadline() from public, anon, authenticated;
drop trigger if exists avail_deadline on public.availability;
create trigger avail_deadline before insert or update or delete on public.availability
  for each row execute function public.avail_deadline();
drop trigger if exists avail_deadline on public.availability_weeks;
create trigger avail_deadline before insert or update or delete on public.availability_weeks
  for each row execute function public.avail_deadline();

-- ===== בקשות חופש / מחלה =====
create table if not exists public.leave_requests (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  kind        text not null check (kind in ('vacation','sick','personal','reserve','other')),
  start_date  date not null,
  end_date    date not null,
  note        text,
  photo_path  text,                       -- אישור מחלה (לא חובה)
  status      text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at  timestamptz not null default now(),
  decided_by  uuid references public.profiles(id) on delete set null,
  decided_at  timestamptz,
  check (end_date >= start_date)
);
create index if not exists leave_dates_idx on public.leave_requests (start_date, end_date);

alter table public.leave_requests enable row level security;
drop policy if exists "leave: read" on public.leave_requests;
create policy "leave: read" on public.leave_requests for select to authenticated
  using (public.is_manager() or user_id = auth.uid());
drop policy if exists "leave: request" on public.leave_requests;
create policy "leave: request" on public.leave_requests for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending');
drop policy if exists "leave: cancel pending" on public.leave_requests;
create policy "leave: cancel pending" on public.leave_requests for delete to authenticated
  using ((user_id = auth.uid() and status = 'pending') or public.is_manager());
drop policy if exists "leave: manager decides" on public.leave_requests;
create policy "leave: manager decides" on public.leave_requests for update to authenticated
  using (public.is_manager()) with check (public.is_manager());

create or replace function public.leave_flow()
returns trigger language plpgsql security definer set search_path = public as $$
declare who text; k text; dates text;
begin
  select full_name into who from profiles where id = new.user_id;
  k := case new.kind when 'vacation' then 'חופש' when 'sick' then 'מחלה' when 'personal' then 'יום אישי'
                     when 'reserve' then 'מילואים' else 'היעדרות' end;
  dates := to_char(new.start_date, 'DD.MM') || case when new.end_date > new.start_date then '–' || to_char(new.end_date, 'DD.MM') else '' end;
  if tg_op = 'INSERT' then
    insert into activity_log (actor_id, action, entity, entity_id, details)
    values (new.user_id, 'leave.requested', 'leave_requests', new.id::text, jsonb_build_object('title', k || ' ' || dates));
    perform push_notify(array(select id from profiles where active and role = 'manager' and id <> new.user_id),
      '🏖️ בקשת ' || k, coalesce(who, '') || ': ' || dates || coalesce(' · ' || new.note, ''), './#schedule');
    return new;
  end if;
  if new.status <> old.status and new.status in ('approved', 'rejected') then
    new.decided_by := auth.uid(); new.decided_at := now();
    insert into activity_log (actor_id, action, entity, entity_id, details)
    values (auth.uid(), 'leave.' || new.status, 'leave_requests', new.id::text, jsonb_build_object('title', coalesce(who, '') || ' ' || k || ' ' || dates));
    perform push_notify(array[new.user_id],
      case when new.status = 'approved' then '✅ בקשת ה' || k || ' אושרה' else '❌ בקשת ה' || k || ' נדחתה' end, dates, './#shifts');
  end if;
  return new;
end $$;
revoke execute on function public.leave_flow() from public, anon, authenticated;
drop trigger if exists leave_flow_ins on public.leave_requests;
create trigger leave_flow_ins after insert on public.leave_requests for each row execute function public.leave_flow();
drop trigger if exists leave_flow_upd on public.leave_requests;
create trigger leave_flow_upd before update on public.leave_requests for each row execute function public.leave_flow();

do $$ begin alter publication supabase_realtime add table public.leave_requests; exception when duplicate_object then null; end $$;
