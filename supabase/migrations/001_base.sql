-- פידבק – שלב 1: עובדים, הרשאות ויומן פעילות
-- מריצים פעם אחת ב-Supabase: SQL Editor → New query → הדבקה → Run

-- ===== עובדים =====
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null default '',
  username    text unique,
  phone       text,
  role        text not null default 'employee' check (role in ('manager','employee')),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- האם המשתמש המחובר הוא מנהל פעיל (security definer כדי לא ליצור לולאה ב-RLS)
create or replace function public.is_manager()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'manager' and active);
$$;

-- פרופיל נוצר אוטומטית לכל משתמש חדש. המשתמש הראשון במערכת הופך למנהל.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, full_name, username, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data->>'username',
    case when exists (select 1 from profiles) then 'employee' else 'manager' end
  );
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;

drop policy if exists "profiles: read own or manager" on public.profiles;
create policy "profiles: read own or manager" on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_manager());

drop policy if exists "profiles: manager updates" on public.profiles;
create policy "profiles: manager updates" on public.profiles
  for update to authenticated using (public.is_manager()) with check (public.is_manager());
-- אין מדיניות insert/delete: יצירת עובדים רק דרך הפונקציה admin-users (מפתח שירות).

-- ===== יומן פעילות: מי, מה ומתי =====
create table if not exists public.activity_log (
  id          bigint generated always as identity primary key,
  actor_id    uuid references public.profiles(id) on delete set null,
  action      text not null,          -- למשל employee.created
  entity      text,                   -- למשל profiles
  entity_id   text,
  details     jsonb not null default '{}',
  created_at  timestamptz not null default now()
);
create index if not exists activity_log_created_idx on public.activity_log (created_at desc);

alter table public.activity_log enable row level security;

drop policy if exists "log: manager reads all, employee own" on public.activity_log;
create policy "log: manager reads all, employee own" on public.activity_log
  for select to authenticated using (public.is_manager() or actor_id = auth.uid());

drop policy if exists "log: insert as self" on public.activity_log;
create policy "log: insert as self" on public.activity_log
  for insert to authenticated with check (actor_id = auth.uid());

-- עדכונים בזמן אמת ללוח הבקרה
do $$ begin
  alter publication supabase_realtime add table public.activity_log;
exception when duplicate_object then null; end $$;
