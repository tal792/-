-- פידבק – שלב 2: משמרות, משימות, דיווחים ותמונות
-- מריצים אחרי 001_base.sql: SQL Editor → New query → הדבקה → Run

-- ===== סוגי משמרות =====
create table if not exists public.shift_types (
  id          smallint generated always as identity primary key,
  name        text not null,
  start_time  time not null,
  end_time    time not null,
  sort        smallint not null default 0,
  active      boolean not null default true
);
insert into public.shift_types (name, start_time, end_time, sort)
select * from (values ('יום מלא', time '09:00', time '19:00', 1),
                      ('בוקר',    time '09:00', time '14:00', 2),
                      ('ערב',     time '14:00', time '19:00', 3)) v
where not exists (select 1 from public.shift_types);

alter table public.shift_types enable row level security;
drop policy if exists "shift_types: read" on public.shift_types;
create policy "shift_types: read" on public.shift_types for select to authenticated using (true);
drop policy if exists "shift_types: manager writes" on public.shift_types;
create policy "shift_types: manager writes" on public.shift_types for all to authenticated
  using (public.is_manager()) with check (public.is_manager());

-- שמות העובדים גלויים לכל העובדים (למשל "בוצע ע"י נועה"); שאר הפרטים נשארים מוגנים
create or replace view public.staff_names with (security_invoker = false) as
  select id, full_name, role, active from public.profiles;
grant select on public.staff_names to authenticated;

-- ===== תבניות למשימות חוזרות =====
create table if not exists public.task_templates (
  id              bigint generated always as identity primary key,
  title           text not null,
  description     text,
  recurrence      text not null check (recurrence in ('daily','weekly')),
  weekdays        smallint[] not null default '{}',  -- 0=ראשון … 6=שבת (לשבועי)
  due_time        time,
  assignee_id     uuid references public.profiles(id) on delete set null,
  shift_type_id   smallint references public.shift_types(id) on delete set null,
  requires_photo  boolean not null default false,
  active          boolean not null default true,
  created_by      uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now()
);
alter table public.task_templates enable row level security;
drop policy if exists "templates: manager" on public.task_templates;
create policy "templates: manager" on public.task_templates for all to authenticated
  using (public.is_manager()) with check (public.is_manager());

-- ===== משימות (כל מופע של משימה ביום מסוים) =====
create table if not exists public.tasks (
  id              bigint generated always as identity primary key,
  template_id     bigint references public.task_templates(id) on delete set null,
  title           text not null,
  description     text,
  task_date       date not null default (now() at time zone 'Asia/Jerusalem')::date,
  due_at          timestamptz,
  assignee_id     uuid references public.profiles(id) on delete set null,  -- ריק = כל העובדים
  shift_type_id   smallint references public.shift_types(id) on delete set null,
  requires_photo  boolean not null default false,
  status          text not null default 'open' check (status in ('open','done')),
  note            text,
  photo_path      text,
  done_by         uuid references public.profiles(id) on delete set null,
  done_at         timestamptz,
  created_by      uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  unique (template_id, task_date)
);
create index if not exists tasks_date_idx on public.tasks (task_date);

alter table public.tasks enable row level security;
drop policy if exists "tasks: read" on public.tasks;
create policy "tasks: read" on public.tasks for select to authenticated
  using (public.is_manager() or assignee_id is null or assignee_id = auth.uid());
drop policy if exists "tasks: manager insert" on public.tasks;
create policy "tasks: manager insert" on public.tasks for insert to authenticated with check (public.is_manager());
drop policy if exists "tasks: manager delete" on public.tasks;
create policy "tasks: manager delete" on public.tasks for delete to authenticated using (public.is_manager());
drop policy if exists "tasks: update visible" on public.tasks;
create policy "tasks: update visible" on public.tasks for update to authenticated
  using (public.is_manager() or assignee_id is null or assignee_id = auth.uid());

-- עובד יכול לשנות רק סטטוס, הערה ותמונה. מי ומתי נרשמים אוטומטית.
create or replace function public.tasks_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager() then
    if (new.title, new.description, new.task_date, new.due_at, new.assignee_id, new.shift_type_id, new.requires_photo, new.template_id)
       is distinct from
       (old.title, old.description, old.task_date, old.due_at, old.assignee_id, old.shift_type_id, old.requires_photo, old.template_id) then
      raise exception 'רק מנהל יכול לערוך את פרטי המשימה';
    end if;
  end if;
  if new.status = 'done' and old.status <> 'done' then
    if new.requires_photo and new.photo_path is null then
      raise exception 'המשימה דורשת תמונה';
    end if;
    new.done_by := auth.uid();
    new.done_at := now();
    insert into activity_log (actor_id, action, entity, entity_id, details)
    values (auth.uid(), 'task.done', 'tasks', new.id::text,
            jsonb_build_object('title', new.title, 'note', new.note, 'photo', new.photo_path is not null));
  elsif new.status = 'open' and old.status = 'done' then
    new.done_by := null; new.done_at := null;
    insert into activity_log (actor_id, action, entity, entity_id, details)
    values (auth.uid(), 'task.reopened', 'tasks', new.id::text, jsonb_build_object('title', new.title));
  end if;
  return new;
end $$;
drop trigger if exists tasks_guard on public.tasks;
create trigger tasks_guard before update on public.tasks for each row execute function public.tasks_guard();

create or replace function public.tasks_log_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.template_id is null then
    insert into activity_log (actor_id, action, entity, entity_id, details)
    values (auth.uid(), 'task.created', 'tasks', new.id::text,
            jsonb_build_object('title', new.title, 'assignee_id', new.assignee_id));
  end if;
  return new;
end $$;
drop trigger if exists tasks_log_insert on public.tasks;
create trigger tasks_log_insert after insert on public.tasks for each row execute function public.tasks_log_insert();

-- יצירת המשימות החוזרות של יום מסוים. בטוח להריץ שוב ושוב.
create or replace function public.generate_tasks(p_date date default (now() at time zone 'Asia/Jerusalem')::date)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  insert into tasks (template_id, title, description, task_date, due_at, assignee_id, shift_type_id, requires_photo, created_by)
  select t.id, t.title, t.description, p_date,
         case when t.due_time is null then null else (p_date + t.due_time) at time zone 'Asia/Jerusalem' end,
         t.assignee_id, t.shift_type_id, t.requires_photo, t.created_by
  from task_templates t
  where t.active
    and (t.recurrence = 'daily' or extract(dow from p_date)::smallint = any (t.weekdays))
  on conflict (template_id, task_date) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function public.generate_tasks(date) to authenticated;

-- הרצה אוטומטית כל שעה (מכסה את חצות בשעון ישראל). דורש את ההרחבה pg_cron.
create extension if not exists pg_cron;
select cron.unschedule('feedback-generate-tasks') where exists (select 1 from cron.job where jobname = 'feedback-generate-tasks');
select cron.schedule('feedback-generate-tasks', '5 * * * *', $$select public.generate_tasks()$$);

-- ===== דיווחים מהחנות =====
create table if not exists public.reports (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('problem','shortage','damaged','received')),
  title       text not null,
  details     text,
  quantity    text,
  photo_path  text,
  status      text not null default 'open' check (status in ('open','handled')),
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  handled_by  uuid references public.profiles(id) on delete set null,
  handled_at  timestamptz
);
create index if not exists reports_created_idx on public.reports (created_at desc);

alter table public.reports enable row level security;
drop policy if exists "reports: read" on public.reports;
create policy "reports: read" on public.reports for select to authenticated
  using (public.is_manager() or created_by = auth.uid());
drop policy if exists "reports: insert self" on public.reports;
create policy "reports: insert self" on public.reports for insert to authenticated
  with check (created_by = auth.uid() and status = 'open');
drop policy if exists "reports: manager update" on public.reports;
create policy "reports: manager update" on public.reports for update to authenticated
  using (public.is_manager()) with check (public.is_manager());

create or replace function public.reports_log()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into activity_log (actor_id, action, entity, entity_id, details)
    values (new.created_by, 'report.' || new.kind, 'reports', new.id::text,
            jsonb_build_object('title', new.title, 'quantity', new.quantity, 'photo', new.photo_path is not null));
  elsif new.status = 'handled' and old.status <> 'handled' then
    new.handled_by := auth.uid(); new.handled_at := now();
    insert into activity_log (actor_id, action, entity, entity_id, details)
    values (auth.uid(), 'report.handled', 'reports', new.id::text, jsonb_build_object('title', new.title));
  end if;
  return new;
end $$;
drop trigger if exists reports_log_ins on public.reports;
create trigger reports_log_ins after insert on public.reports for each row execute function public.reports_log();
drop trigger if exists reports_log_upd on public.reports;
create trigger reports_log_upd before update on public.reports for each row execute function public.reports_log();

-- ===== תמונות: דלי פרטי, כל עובד מעלה לתיקייה שלו =====
insert into storage.buckets (id, name, public) values ('photos', 'photos', false)
on conflict (id) do nothing;

drop policy if exists "photos: upload own folder" on storage.objects;
create policy "photos: upload own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "photos: read own or manager" on storage.objects;
create policy "photos: read own or manager" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_manager()));

-- עדכונים בזמן אמת
do $$ begin alter publication supabase_realtime add table public.tasks;   exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.reports; exception when duplicate_object then null; end $$;
