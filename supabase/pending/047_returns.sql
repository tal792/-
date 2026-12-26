-- ⚠️ TEST בלבד – עוד לא הוחל בייצור. להחיל רק אחרי אישור מפורש.
-- החזרות ואיסוף מוצרים מלקוחות, מקושר למשלוח ולמשימת השליח.
-- לא נוגע בטבלאות, בטריגרים או בפונקציות הקיימים של המשלוחים.

create table public.returns (
  id             bigint generated always as identity primary key,
  shipment_id    bigint not null references public.shipments(id) on delete cascade,
  job_id         bigint references public.delivery_jobs(id),
  courier_id     uuid references public.profiles(id),
  kind           text not null check (kind in ('credit','exchange','damaged','other')),
  product        text not null check (length(trim(product)) between 1 and 200),
  qty            integer not null check (qty between 1 and 999),
  reason         text not null check (length(trim(reason)) between 1 and 300),
  status         text not null default 'pending' check (status in ('pending','picked','received','credit_pending','credit_approved','exception','closed')),
  exception      text,
  pickup_date    date,
  qty_picked     integer check (qty_picked between 1 and 999),
  picked_by      uuid references public.profiles(id),
  picked_at      timestamptz,
  qty_received   integer check (qty_received between 0 and 999),
  received_by    uuid references public.profiles(id),
  received_at    timestamptz,
  credit_amount  numeric(10,2) check (credit_amount >= 0),
  credit_ref     text,
  credit_by      uuid references public.profiles(id),
  credit_at      timestamptz,
  created_by     uuid not null references public.profiles(id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index returns_shipment on public.returns (shipment_id);
create index returns_job on public.returns (job_id);
create index returns_courier on public.returns (courier_id) where status = 'pending';
create index returns_status on public.returns (status, updated_at desc);

-- יומן: כל פעולה, מי, מתי, כמה ולמה. אין עריכה ואין מחיקה.
create table public.return_events (
  id         bigint generated always as identity primary key,
  return_id  bigint not null references public.returns(id) on delete cascade,
  actor      uuid references public.profiles(id),
  type       text not null,
  qty        integer,
  reason     text,
  note       text,
  proof      text,
  lat        double precision,
  lng        double precision,
  idem       text,
  at         timestamptz not null default now()
);
create index return_events_return on public.return_events (return_id, at);
create unique index return_events_idem on public.return_events (return_id, idem) where idem is not null;

alter table public.returns enable row level security;
alter table public.return_events enable row level security;
revoke all on public.returns, public.return_events from anon, authenticated;
grant select on public.returns, public.return_events to authenticated;
create policy "returns: read" on public.returns for select to authenticated
  using (courier_id = (select auth.uid()) or created_by = (select auth.uid()) or (select is_warehouse()) or (select can_manage_tasks()));
create policy "return events: read" on public.return_events for select to authenticated
  using (exists (select 1 from public.returns r where r.id = return_id));

-- יצירה: רק יחד עם המשלוח או כל עוד הוא "ממתין", ע"י מי ששלח אותו או מנהל. הכול או כלום.
create or replace function public.returns_add(p_shipment bigint, p_items jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare s shipments; it jsonb; rid bigint; n int := 0;
begin
  select * into s from shipments where id = p_shipment for update;
  if s.id is null or not (s.created_by = auth.uid() or is_manager()) or not exists (select 1 from profiles where id = auth.uid() and active) then raise exception 'אין הרשאה'; end if;
  if s.status <> 'pending' then raise exception 'המשלוח כבר בהכנה או נעול. אי אפשר להוסיף איסוף'; end if;
  if s.external then raise exception 'איסוף אפשרי רק במשלוח של שליח פנימי'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then raise exception 'צריך לפרט לפחות מוצר אחד לאיסוף'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    insert into returns (shipment_id, kind, product, qty, reason, pickup_date, created_by)
      values (s.id, it->>'kind', trim(it->>'product'), (it->>'qty')::int, trim(it->>'reason'), s.delivery_date, auth.uid()) returning id into rid;
    insert into return_events (return_id, actor, type, qty, reason) values (rid, auth.uid(), 'created', (it->>'qty')::int, trim(it->>'reason'));
    n := n + 1;
  end loop;
  return n;
end $$;

-- "הוכן במחסן": האיסוף מתחבר למשימת השליח שנוצרה. (רץ אחרי shipments_to_delivery, לפי סדר השמות)
create or replace function public.shipments_to_returns() returns trigger
language plpgsql security definer set search_path = public as $$
declare j delivery_jobs; n int;
begin
  if new.status = 'ready' and old.status <> 'ready' then
    select * into j from delivery_jobs where shipment_id = new.id;
    update returns set job_id = j.id, courier_id = j.courier_id, updated_at = now() where shipment_id = new.id and status = 'pending';
    get diagnostics n = row_count;
    if n > 0 and j.courier_id is not null then
      perform push_notify(array[j.courier_id], '↩️ יש גם איסוף מהלקוח', coalesce(new.customer_name, 'משלוח #' || new.id) || ' · ' || n || ' מוצרים לאסוף', './#home');
    end if;
  end if;
  return new;
end $$;
create trigger shipments_to_returns after update of status on public.shipments for each row execute function public.shipments_to_returns();

-- סימון משלוח כחיצוני אחרי שנרשם איסוף: אין שליח שיאסוף
create or replace function public.shipments_returns_rule() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.external and not old.external and exists (select 1 from returns where shipment_id = new.id) then raise exception 'יש איסוף מהלקוח במשלוח הזה, ולכן הוא לא יכול להפוך לחיצוני'; end if;
  return new;
end $$;
create trigger shipments_returns_rule before update of external on public.shipments for each row execute function public.shipments_returns_rule();

-- שיוך לשליח אחר מעביר גם את האיסוף; ביטול המשלוח הופך איסוף פתוח לחריג
create or replace function public.jobs_to_returns() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.courier_id is distinct from old.courier_id then
    update returns set courier_id = new.courier_id, updated_at = now() where job_id = new.id and status = 'pending';
  end if;
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    with c as (update returns set status = 'exception', exception = 'המשלוח בוטל', updated_at = now() where job_id = new.id and status = 'pending' returning id)
    insert into return_events (return_id, actor, type, reason) select id, auth.uid(), 'failed', 'המשלוח בוטל' from c;
  end if;
  return new;
end $$;
create trigger jobs_to_returns after update of courier_id, status on public.delivery_jobs for each row execute function public.jobs_to_returns();

-- כל שינוי בהחזרה עובר כאן. הרשאות, סדר השלבים, סיבות חובה ותיעוד – בשרת.
-- אין כאן שום זיכוי כספי: אישור זיכוי הוא רישום בלבד.
create or replace function public.return_event(p_id bigint, p_type text, p_qty integer default null, p_reason text default null, p_note text default null,
  p_proof text default null, p_courier uuid default null, p_date date default null, p_amount numeric default null, p_ref text default null,
  p_lat double precision default null, p_lng double precision default null, p_idem text default null) returns text
language plpgsql security definer set search_path = public as $$
declare r returns; js text; wh boolean := is_warehouse(); mg boolean := is_manager(); who text; cust text; st text; ex text; mgr uuid[];
begin
  if not exists (select 1 from profiles where id = auth.uid() and active) then raise exception 'אין הרשאה'; end if;
  select * into r from returns where id = p_id for update;
  if r.id is null then raise exception 'ההחזרה לא נמצאה'; end if;
  if not (wh or coalesce(r.courier_id = auth.uid(), false)) then raise exception 'אין הרשאה'; end if;
  if p_idem is not null and exists (select 1 from return_events where return_id = p_id and idem = p_idem) then return r.status; end if;
  p_reason := nullif(trim(p_reason), ''); p_note := nullif(trim(p_note), ''); st := r.status;

  if p_type in ('picked', 'failed') then
    if not (mg or coalesce(r.courier_id = auth.uid(), false)) then raise exception 'רק השליח או מנהל מאשרים איסוף'; end if;
    if r.status <> 'pending' then raise exception 'האיסוף כבר טופל'; end if;
    if r.job_id is null then raise exception 'המשלוח עוד לא הועבר לשליח'; end if;
    if p_type = 'failed' then
      if p_reason is null then raise exception 'חובה לבחור סיבה לאי-האיסוף'; end if;
      st := 'exception'; ex := 'לא נאסף: ' || p_reason;
      update returns set status = st, exception = ex, updated_at = now() where id = p_id;
    else
      if p_qty is null or p_qty < 1 or p_qty > r.qty then raise exception 'הכמות שנאספה חייבת להיות בין 1 ל-%', r.qty; end if;
      if p_qty < r.qty and p_reason is null then raise exception 'נאסף פחות מהמבוקש – חובה לרשום סיבה'; end if;
      st := 'picked';
      update returns set status = st, qty_picked = p_qty, picked_by = auth.uid(), picked_at = now(), exception = null, updated_at = now() where id = p_id;
    end if;

  elsif p_type = 'received' then
    if not wh then raise exception 'רק עובד מחסן או מנהל מאשרים קבלה במחסן'; end if;
    if r.status <> 'picked' then raise exception 'אפשר לאשר קבלה רק אחרי שהשליח אסף'; end if;
    if p_qty is null or p_qty < 0 or p_qty > 999 then raise exception 'צריך לרשום כמה יחידות התקבלו'; end if;
    if p_qty <> r.qty_picked and p_note is null then raise exception 'התקבלה כמות שונה ממה שהשליח אסף – חובה לרשום הערה'; end if;
    if p_qty <> r.qty_picked then st := 'exception'; ex := 'השליח אסף ' || r.qty_picked || ', התקבלו ' || p_qty || ': ' || p_note; else st := 'received'; end if;
    update returns set status = st, exception = ex, qty_received = p_qty, received_by = auth.uid(), received_at = now(), updated_at = now() where id = p_id;

  elsif p_type = 'credit_request' then
    if not wh then raise exception 'אין הרשאה'; end if;
    if not (r.status = 'received' or (r.status = 'exception' and r.received_at is not null and mg)) then raise exception 'אפשר להעביר לזיכוי רק מוצר שהתקבל במחסן'; end if;
    if r.qty_received = 0 then raise exception 'לא התקבל שום מוצר, אין מה לזכות'; end if;
    st := 'credit_pending'; update returns set status = st, exception = null, updated_at = now() where id = p_id;

  elsif p_type = 'credit_approve' then
    if not mg then raise exception 'רק מנהל מאשר זיכוי'; end if;
    if r.status <> 'credit_pending' then raise exception 'ההחזרה לא ממתינה לזיכוי'; end if;
    st := 'credit_approved';
    update returns set status = st, credit_amount = p_amount, credit_ref = nullif(trim(p_ref), ''), credit_by = auth.uid(), credit_at = now(), updated_at = now() where id = p_id;

  elsif p_type = 'credit_reject' then
    if not mg then raise exception 'רק מנהל דוחה זיכוי'; end if;
    if r.status <> 'credit_pending' then raise exception 'ההחזרה לא ממתינה לזיכוי'; end if;
    if p_reason is null then raise exception 'חובה לרשום סיבה'; end if;
    st := 'exception'; ex := 'זיכוי נדחה: ' || p_reason; update returns set status = st, exception = ex, updated_at = now() where id = p_id;

  elsif p_type = 'retry' then
    if not mg then raise exception 'רק מנהל שולח לאיסוף חוזר'; end if;
    if r.status <> 'exception' or r.picked_at is not null then raise exception 'איסוף חוזר אפשרי רק כשהמוצר לא נאסף'; end if;
    if not exists (select 1 from profiles where id = p_courier and role = 'courier' and active) then raise exception 'צריך לבחור שליח פעיל'; end if;
    st := 'pending'; update returns set status = st, exception = null, courier_id = p_courier, pickup_date = p_date, updated_at = now() where id = p_id;
    perform push_notify(array[p_courier], '↩️ איסוף מהלקוח', r.product || ' × ' || r.qty, './#home');

  elsif p_type = 'close' then
    if not (mg or (wh and r.status = 'received')) then raise exception 'אין הרשאה'; end if;
    if r.status not in ('received', 'exception') then raise exception 'אי אפשר לסגור בשלב הזה'; end if;
    if p_reason is null then raise exception 'חובה לרשום איך זה נסגר'; end if;
    st := 'closed'; update returns set status = st, updated_at = now() where id = p_id;
  else raise exception 'פעולה לא מוכרת'; end if;

  insert into return_events (return_id, actor, type, qty, reason, note, proof, lat, lng, idem)
    values (p_id, auth.uid(), p_type, case when p_type in ('picked', 'received') then p_qty end, p_reason,
      nullif(concat_ws(' · ', p_note, case when p_type = 'credit_approve' and p_amount is not null then '₪' || p_amount end, case when p_type = 'credit_approve' then nullif(trim(p_ref), '') end), ''), p_proof, p_lat, p_lng, p_idem);

  if p_type in ('picked', 'failed', 'received', 'credit_request') then
    select full_name into who from profiles where id = auth.uid();
    select customer_name into cust from shipments where id = r.shipment_id;
    select array_agg(id) into mgr from profiles where active and not hidden and id <> auth.uid() and (role = 'manager' or (role = 'warehouse' and p_type = 'picked'));
    perform push_notify(mgr, case when st = 'exception' then '⚠️ חריג בהחזרה' when p_type = 'picked' then '↩️ מוצר נאסף מהלקוח' when p_type = 'received' then '📥 החזרה התקבלה במחסן' else 'החזרה ממתינה לזיכוי' end,
      coalesce(cust || ' · ', '') || r.product || ' × ' || coalesce(p_qty, r.qty) || ' · ' || coalesce(who, '') || coalesce(' · ' || ex, ''), './#returns');
  end if;
  return st;
end $$;

revoke execute on function public.returns_add(bigint, jsonb), public.return_event(bigint, text, integer, text, text, text, uuid, date, numeric, text, double precision, double precision, text) from public, anon;
revoke execute on function public.shipments_to_returns(), public.shipments_returns_rule(), public.jobs_to_returns() from public, anon, authenticated;
grant execute on function public.returns_add(bigint, jsonb), public.return_event(bigint, text, integer, text, text, text, uuid, date, numeric, text, double precision, double precision, text) to authenticated;
do $$ begin alter publication supabase_realtime add table public.returns; exception when duplicate_object then null; end $$;
