-- פידבק – סניפים, כניסה למשמרת רק מתוך החנות, והתראות פוש
-- מפתחות ההתראות (vapid_public, vapid_private) וסוד התזמון (cron) נשמרים בטבלה app_secrets,
-- ולא בקוד. ראו README.

-- ===== סניפים =====
create table if not exists public.branches (
  id        smallint generated always as identity primary key,
  name      text not null,
  lat       double precision,
  lng       double precision,
  radius_m  integer not null default 150 check (radius_m between 30 and 2000),
  active    boolean not null default true
);
insert into public.branches (name)
select * from (values ('כפר תבור'), ('כפר חיטים')) v(name)
where not exists (select 1 from public.branches);

alter table public.branches enable row level security;
drop policy if exists "branches: read" on public.branches;
create policy "branches: read" on public.branches for select to authenticated using (true);
drop policy if exists "branches: manager" on public.branches;
create policy "branches: manager" on public.branches for all to authenticated
  using (public.is_manager()) with check (public.is_manager());

-- מרחק במטרים בין שתי נקודות
create or replace function public.distance_m(lat1 float8, lng1 float8, lat2 float8, lng2 float8)
returns float8 language sql immutable as $$
  select 2 * 6371000 * asin(sqrt(power(sin(radians(lat2 - lat1) / 2), 2)
    + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)));
$$;

alter table public.attendance add column if not exists branch_id smallint references public.branches(id) on delete set null;
alter table public.attendance add column if not exists lat double precision;
alter table public.attendance add column if not exists lng double precision;

-- כניסה למשמרת: עובד חייב להיות בטווח של אחד הסניפים (אם הוגדר מיקום לסניף כלשהו)
create or replace function public.attendance_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare b record;
begin
  if tg_op = 'INSERT' then
    if not public.is_manager() then new.clock_in := now(); end if;
    if exists (select 1 from branches where active and lat is not null) then
      select id, name, public.distance_m(new.lat, new.lng, lat, lng) as dist, radius_m into b
      from branches where active and lat is not null and new.lat is not null
      order by public.distance_m(new.lat, new.lng, lat, lng) limit 1;
      if b.id is null or b.dist > b.radius_m then
        if not public.is_manager() then
          raise exception 'כניסה למשמרת אפשרית רק מתוך החנות';
        end if;
      else
        new.branch_id := b.id;
      end if;
    end if;
    insert into activity_log (actor_id, action, entity, entity_id, details)
    values (new.user_id, 'shift.in', 'attendance', null,
            jsonb_build_object('title', (select name from branches where id = new.branch_id)));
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

-- ===== התראות פוש =====
create table if not exists public.push_subscriptions (
  endpoint    text primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  p256dh      text not null,
  auth        text not null,
  created_at  timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
drop policy if exists "push: own" on public.push_subscriptions;
create policy "push: own" on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- תזכורות שכבר נשלחו (כדי לא לשלוח פעמיים)
create table if not exists public.push_sent (
  assignment_id  bigint not null references public.assignments(id) on delete cascade,
  kind           text not null check (kind in ('start','end','late_out')),
  sent_at        timestamptz not null default now(),
  primary key (assignment_id, kind)
);
alter table public.push_sent enable row level security;  -- ללא מדיניות: רק השרת

-- המפתח הציבורי להתראות זמין לכל משתמש מחובר
create or replace function public.vapid_public_key() returns text
language sql stable security definer set search_path = public as $$
  select value from app_secrets where key = 'vapid_public' and auth.uid() is not null;
$$;
revoke execute on function public.vapid_public_key() from public, anon;
grant execute on function public.vapid_public_key() to authenticated;

-- הפעלת פונקציית התזכורות כל 5 דקות
create extension if not exists pg_net;
select cron.unschedule('feedback-shift-reminders') where exists (select 1 from cron.job where jobname = 'feedback-shift-reminders');
select cron.schedule('feedback-shift-reminders', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://bwayjtxstzsslzsiptzv.supabase.co/functions/v1/shift-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json',
                 'x-cron-secret', (select value from public.app_secrets where key = 'cron')),
    body := '{}'::jsonb)
$$);
