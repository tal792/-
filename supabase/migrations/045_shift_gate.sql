-- נעילת האפליקציה לעובדים מסומנים (must_clock): עד כניסה למשמרת, ומ-14:00 עד ספירת קופה בסניף
alter table public.profiles add column if not exists must_clock boolean not null default false;

create table if not exists public.cash_counts (
  id         bigint generated always as identity primary key,
  day        date not null,
  branch_id  smallint references public.branches(id),
  amount     numeric(10,2) not null check (amount >= 0),
  note       text,
  counted_by uuid not null references public.profiles(id),
  counted_at timestamptz not null default now()
);
create unique index if not exists cash_counts_day_branch on public.cash_counts (day, coalesce(branch_id, 0));
create index if not exists cash_counts_counted_by on public.cash_counts (counted_by);
alter table public.cash_counts enable row level security;
revoke all on public.cash_counts from anon;
revoke insert, update on public.cash_counts from authenticated;
create policy "cash: manager read" on public.cash_counts for select to authenticated using ((select is_manager()));
create policy "cash: manager delete" on public.cash_counts for delete to authenticated using ((select is_manager()));

-- מה נעול עכשיו למשתמש המחובר: clock / cash / null
create or replace function public.my_gate() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare n timestamp := now() at time zone 'Asia/Jerusalem'; att attendance; st record;
begin
  if not exists (select 1 from profiles where id = auth.uid() and active and must_clock) then return jsonb_build_object('lock', null); end if;
  select * into att from attendance where user_id = auth.uid() and clock_out is null order by clock_in desc limit 1;
  if att.id is null then
    if exists (select 1 from attendance where user_id = auth.uid() and (clock_in at time zone 'Asia/Jerusalem')::date = n::date)
      or exists (select 1 from leave_requests where user_id = auth.uid() and status = 'approved' and n::date between start_date and end_date)
      then return jsonb_build_object('lock', null); end if;
    select t.name, coalesce(a.start_time, t.start_time) s into st
      from assignments a join shift_types t on t.id = a.shift_type_id join schedule_weeks w on w.week_start = week_of(a.day) and w.status = 'published'
      where a.user_id = auth.uid() and a.day = n::date and n::time >= coalesce(a.start_time, t.start_time) and n::time < coalesce(a.end_time, t.end_time)
      order by 2 limit 1;
    if found then return jsonb_build_object('lock', 'clock', 'shift', st.name, 'start', to_char(st.s, 'HH24:MI')); end if;
  elsif n::time >= time '14:00' and not exists (select 1 from cash_counts c where c.day = n::date and c.branch_id is not distinct from att.branch_id) then
    return jsonb_build_object('lock', 'cash', 'branch', (select name from branches where id = att.branch_id));
  end if;
  return jsonb_build_object('lock', null);
end $$;

-- רישום ספירה: הסניף והיום נקבעים בשרת לפי המשמרת הפתוחה
create or replace function public.count_cash(p_amount numeric, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare att attendance;
begin
  select * into att from attendance where user_id = auth.uid() and clock_out is null order by clock_in desc limit 1;
  if att.id is null then raise exception 'צריך להיות במשמרת כדי לספור קופה'; end if;
  if p_amount is null or p_amount < 0 then raise exception 'סכום לא תקין'; end if;
  insert into cash_counts (day, branch_id, amount, note, counted_by)
    values ((now() at time zone 'Asia/Jerusalem')::date, att.branch_id, p_amount, nullif(trim(p_note), ''), auth.uid())
    on conflict do nothing;
end $$;
revoke execute on function public.my_gate(), public.count_cash(numeric, text) from public, anon;
grant execute on function public.my_gate(), public.count_cash(numeric, text) to authenticated;

update public.profiles set must_clock = true where username in ('lin', 'yarden', 'ori');
do $$ begin alter publication supabase_realtime add table public.cash_counts; exception when duplicate_object then null; end $$;
