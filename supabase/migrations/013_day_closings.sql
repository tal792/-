-- סגירת יום: מי שיוצא אחרון מהסניף מצלם 3–5 תמונות של החנות
create table if not exists public.day_closings (
  id         bigint generated always as identity primary key,
  branch_id  smallint references public.branches(id) on delete set null,
  closed_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  closed_at  timestamptz not null default now(),
  photos     text[] not null check (cardinality(photos) between 3 and 5),
  note       text
);
create index if not exists day_closings_at_idx on public.day_closings (closed_at desc);
alter table public.day_closings enable row level security;
drop policy if exists "closings: read" on public.day_closings;
create policy "closings: read" on public.day_closings for select to authenticated
  using (public.is_manager() or closed_by = auth.uid());
drop policy if exists "closings: insert self" on public.day_closings;
create policy "closings: insert self" on public.day_closings for insert to authenticated
  with check (closed_by = auth.uid());
drop policy if exists "closings: manager delete" on public.day_closings;
create policy "closings: manager delete" on public.day_closings for delete to authenticated using (public.is_manager());

-- כמה עובדים אחרים עדיין במשמרת באותו סניף (עובד לא רואה נוכחות של אחרים, לכן פונקציה)
create or replace function public.others_on_shift(p_branch smallint)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int from attendance where clock_out is null and branch_id = p_branch and user_id <> auth.uid();
$$;
revoke execute on function public.others_on_shift(smallint) from public, anon;
grant execute on function public.others_on_shift(smallint) to authenticated;

-- יומן פעילות + פוש למנהלים
create or replace function public.day_closing_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare bname text; who text;
begin
  select name into bname from branches where id = new.branch_id;
  select full_name into who from profiles where id = new.closed_by;
  insert into activity_log (actor_id, action, entity, entity_id, details)
  values (new.closed_by, 'day.closed', 'day_closings', new.id::text, jsonb_build_object('title', coalesce(bname, '')));
  perform push_notify(array(select id from profiles where active and role = 'manager' and id <> new.closed_by),
    '🌙 ' || coalesce(bname, 'הסניף') || ' נסגר',
    coalesce(who, '') || ' · ' || cardinality(new.photos) || ' תמונות' || coalesce(' · ' || left(new.note, 120), ''), './#home');
  return new;
end $$;
revoke execute on function public.day_closing_notify() from public, anon, authenticated;
drop trigger if exists day_closing_notify on public.day_closings;
create trigger day_closing_notify after insert on public.day_closings for each row execute function public.day_closing_notify();
