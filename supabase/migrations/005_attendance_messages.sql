-- פידבק – שלב 3: נוכחות במשמרת והודעות מהמנהל

-- ===== נוכחות =====
create table if not exists public.attendance (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  clock_in    timestamptz not null default now(),
  clock_out   timestamptz,
  check (clock_out is null or clock_out >= clock_in)
);
-- לכל עובד לכל היותר משמרת פתוחה אחת
create unique index if not exists attendance_one_open on public.attendance (user_id) where clock_out is null;
create index if not exists attendance_in_idx on public.attendance (clock_in desc);

alter table public.attendance enable row level security;
drop policy if exists "attendance: read" on public.attendance;
create policy "attendance: read" on public.attendance for select to authenticated
  using (public.is_manager() or user_id = auth.uid());
drop policy if exists "attendance: clock in" on public.attendance;
create policy "attendance: clock in" on public.attendance for insert to authenticated
  with check (user_id = auth.uid() and clock_out is null);
drop policy if exists "attendance: update" on public.attendance;
create policy "attendance: update" on public.attendance for update to authenticated
  using (public.is_manager() or user_id = auth.uid());
drop policy if exists "attendance: manager delete" on public.attendance;
create policy "attendance: manager delete" on public.attendance for delete to authenticated using (public.is_manager());

-- השעות נקבעות בשרת; עובד יכול רק לסגור את המשמרת שלו. כל פעולה נרשמת ביומן.
create or replace function public.attendance_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not public.is_manager() then new.clock_in := now(); end if;
    insert into activity_log (actor_id, action, entity, entity_id, details)
    values (new.user_id, 'shift.in', 'attendance', null, '{}');
    return new;
  end if;
  if not public.is_manager() then
    if new.user_id <> old.user_id or new.clock_in <> old.clock_in or old.clock_out is not null then
      raise exception 'אפשר רק לסיים משמרת פתוחה';
    end if;
    new.clock_out := now();
  end if;
  if old.clock_out is null and new.clock_out is not null then
    insert into activity_log (actor_id, action, entity, entity_id, details)
    values (new.user_id, 'shift.out', 'attendance', new.id::text,
            jsonb_build_object('minutes', round(extract(epoch from new.clock_out - new.clock_in) / 60)));
  end if;
  return new;
end $$;
revoke execute on function public.attendance_guard() from public, anon, authenticated;
drop trigger if exists attendance_guard on public.attendance;
create trigger attendance_guard before insert or update on public.attendance
  for each row execute function public.attendance_guard();

-- ===== הודעות מהמנהל =====
create table if not exists public.messages (
  id            bigint generated always as identity primary key,
  sender_id     uuid references public.profiles(id) on delete set null default auth.uid(),
  recipient_id  uuid references public.profiles(id) on delete cascade,  -- ריק = כל העובדים
  body          text not null check (length(trim(body)) > 0),
  created_at    timestamptz not null default now()
);
create index if not exists messages_created_idx on public.messages (created_at desc);

alter table public.messages enable row level security;
drop policy if exists "messages: read" on public.messages;
create policy "messages: read" on public.messages for select to authenticated
  using (public.is_manager() or recipient_id is null or recipient_id = auth.uid());
drop policy if exists "messages: manager sends" on public.messages;
create policy "messages: manager sends" on public.messages for insert to authenticated
  with check (public.is_manager() and sender_id = auth.uid());
drop policy if exists "messages: manager deletes" on public.messages;
create policy "messages: manager deletes" on public.messages for delete to authenticated using (public.is_manager());

-- ===== עדכונים בזמן אמת =====
do $$ begin alter publication supabase_realtime add table public.attendance; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.messages;   exception when duplicate_object then null; end $$;
