-- פידבק – שלב 4: סידור עבודה, אילוצים, החלפות משמרות

-- ראשון של השבוע שבו נמצא התאריך
create or replace function public.week_of(d date) returns date
language sql immutable as $$ select d - extract(dow from d)::int $$;

-- ===== כמה עובדים צריך בכל משמרת בכל יום בשבוע =====
create table if not exists public.staffing (
  weekday        smallint not null check (weekday between 0 and 6),  -- 0=ראשון
  shift_type_id  smallint not null references public.shift_types(id) on delete cascade,
  needed         smallint not null default 0 check (needed between 0 and 20),
  primary key (weekday, shift_type_id)
);
-- ברירת מחדל: עובד אחד ביום מלא, ראשון עד שישי. המנהל משנה במסך הסידור.
insert into public.staffing (weekday, shift_type_id, needed)
select d, st.id, case when st.name = 'יום מלא' and d < 6 then 1 else 0 end
from generate_series(0, 6) d cross join public.shift_types st
on conflict do nothing;

alter table public.staffing enable row level security;
drop policy if exists "staffing: read" on public.staffing;
create policy "staffing: read" on public.staffing for select to authenticated using (true);
drop policy if exists "staffing: manager" on public.staffing;
create policy "staffing: manager" on public.staffing for all to authenticated
  using (public.is_manager()) with check (public.is_manager());

-- ===== אילוצים: לכל עובד ולכל יום =====
create table if not exists public.availability (
  user_id      uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  day          date not null,
  status       text not null check (status in ('all','partial','cant')),
  allowed      smallint[] not null default '{}',   -- למצב partial: סוגי המשמרות האפשריים
  primary key (user_id, day)
);
create table if not exists public.availability_weeks (
  user_id      uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  week_start   date not null,
  note         text,
  submitted_at timestamptz not null default now(),
  primary key (user_id, week_start)
);
alter table public.availability enable row level security;
alter table public.availability_weeks enable row level security;
drop policy if exists "availability: read" on public.availability;
create policy "availability: read" on public.availability for select to authenticated
  using (public.is_manager() or user_id = auth.uid());
drop policy if exists "availability: own" on public.availability;
create policy "availability: own" on public.availability for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "availability_weeks: read" on public.availability_weeks;
create policy "availability_weeks: read" on public.availability_weeks for select to authenticated
  using (public.is_manager() or user_id = auth.uid());
drop policy if exists "availability_weeks: own" on public.availability_weeks;
create policy "availability_weeks: own" on public.availability_weeks for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ===== סידור העבודה =====
create table if not exists public.schedule_weeks (
  week_start    date primary key check (extract(dow from week_start) = 0),
  status        text not null default 'draft' check (status in ('draft','published')),
  published_at  timestamptz
);
create table if not exists public.assignments (
  id             bigint generated always as identity primary key,
  day            date not null,
  shift_type_id  smallint not null references public.shift_types(id) on delete cascade,
  user_id        uuid not null references public.profiles(id) on delete cascade,
  unique (day, shift_type_id, user_id)
);
create index if not exists assignments_day_idx on public.assignments (day);

alter table public.schedule_weeks enable row level security;
alter table public.assignments enable row level security;
drop policy if exists "weeks: read" on public.schedule_weeks;
create policy "weeks: read" on public.schedule_weeks for select to authenticated using (true);
drop policy if exists "weeks: manager" on public.schedule_weeks;
create policy "weeks: manager" on public.schedule_weeks for all to authenticated
  using (public.is_manager()) with check (public.is_manager());
-- עובדים רואים רק סידור שפורסם
drop policy if exists "assignments: read" on public.assignments;
create policy "assignments: read" on public.assignments for select to authenticated
  using (public.is_manager() or exists (
    select 1 from public.schedule_weeks w where w.week_start = public.week_of(day) and w.status = 'published'));
drop policy if exists "assignments: manager" on public.assignments;
create policy "assignments: manager" on public.assignments for all to authenticated
  using (public.is_manager()) with check (public.is_manager());

-- פרסום: רישום ביומן והודעה לכל העובדים
create or replace function public.publish_week(p_week date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager() then raise exception 'רק מנהל יכול לפרסם'; end if;
  insert into schedule_weeks (week_start, status, published_at) values (p_week, 'published', now())
  on conflict (week_start) do update set status = 'published', published_at = now();
  insert into activity_log (actor_id, action, entity, entity_id, details)
  values (auth.uid(), 'schedule.published', 'schedule_weeks', p_week::text,
          jsonb_build_object('title', to_char(p_week, 'DD.MM') || '–' || to_char(p_week + 6, 'DD.MM')));
  insert into messages (sender_id, recipient_id, body)
  values (auth.uid(), null, '🗓️ סידור העבודה לשבוע ' || to_char(p_week, 'DD.MM') || '–' || to_char(p_week + 6, 'DD.MM') || ' פורסם. אפשר לראות אותו במסך משמרות.');
end $$;

-- ===== בקשות החלפה =====
create table if not exists public.swap_requests (
  id              bigint generated always as identity primary key,
  assignment_id   bigint not null references public.assignments(id) on delete cascade,
  requester_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  target_id       uuid not null references public.profiles(id) on delete cascade,
  note            text,
  status          text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at      timestamptz not null default now(),
  decided_by      uuid references public.profiles(id) on delete set null,
  decided_at      timestamptz
);
alter table public.swap_requests enable row level security;
drop policy if exists "swaps: read" on public.swap_requests;
create policy "swaps: read" on public.swap_requests for select to authenticated
  using (public.is_manager() or requester_id = auth.uid() or target_id = auth.uid());
drop policy if exists "swaps: request own shift" on public.swap_requests;
create policy "swaps: request own shift" on public.swap_requests for insert to authenticated
  with check (requester_id = auth.uid() and status = 'pending' and target_id <> auth.uid()
    and exists (select 1 from public.assignments a where a.id = assignment_id and a.user_id = auth.uid()));
drop policy if exists "swaps: cancel own" on public.swap_requests;
create policy "swaps: cancel own" on public.swap_requests for delete to authenticated
  using (requester_id = auth.uid() and status = 'pending');

create or replace function public.swaps_log()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into activity_log (actor_id, action, entity, entity_id, details)
  select new.requester_id, 'swap.requested', 'swap_requests', new.id::text,
         jsonb_build_object('title', to_char(a.day, 'DD.MM') || ' ' || st.name || ' → ' || p.full_name)
  from assignments a join shift_types st on st.id = a.shift_type_id join profiles p on p.id = new.target_id
  where a.id = new.assignment_id;
  return new;
end $$;
drop trigger if exists swaps_log on public.swap_requests;
create trigger swaps_log after insert on public.swap_requests for each row execute function public.swaps_log();

-- אישור או דחייה של החלפה (מנהל בלבד). באישור המשמרת עוברת לעובד המחליף.
create or replace function public.decide_swap(p_id bigint, p_approve boolean)
returns void language plpgsql security definer set search_path = public as $$
declare r swap_requests;
begin
  if not public.is_manager() then raise exception 'רק מנהל יכול לאשר החלפות'; end if;
  select * into r from swap_requests where id = p_id and status = 'pending' for update;
  if not found then raise exception 'הבקשה כבר טופלה'; end if;
  if p_approve then
    update assignments set user_id = r.target_id where id = r.assignment_id;
  end if;
  update swap_requests set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = auth.uid(), decided_at = now() where id = p_id;
  insert into activity_log (actor_id, action, entity, entity_id, details)
  values (auth.uid(), case when p_approve then 'swap.approved' else 'swap.rejected' end, 'swap_requests', p_id::text, '{}');
  insert into messages (sender_id, recipient_id, body)
  select auth.uid(), u, case when p_approve then '✅ בקשת ההחלפה אושרה' else '❌ בקשת ההחלפה נדחתה' end
  from unnest(array[r.requester_id] || case when p_approve then array[r.target_id] else '{}'::uuid[] end) u;
end $$;

revoke execute on function public.publish_week(date), public.decide_swap(bigint, boolean), public.swaps_log()
  from public, anon;
revoke execute on function public.swaps_log() from authenticated;
grant execute on function public.publish_week(date), public.decide_swap(bigint, boolean) to authenticated;

do $$ begin alter publication supabase_realtime add table public.assignments;   exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.swap_requests; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.availability_weeks; exception when duplicate_object then null; end $$;
