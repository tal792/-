-- הוחל בייצור 29.12 אחרי אישור המשתמש.
-- פידבק – משלוח לסניף ("🏪 לסניף") ושינוי יעד ע"י מנהל, לפני או אחרי "הוכן". רשומת מחסן שהוכנה נשארת נעולה, משתנה רק משימת השליח.
alter table public.shipments add column to_branch smallint references public.branches(id) on delete set null;
alter table public.delivery_jobs add column to_branch smallint references public.branches(id) on delete set null;

-- יעד סניף: הכתובת נקבעת בשרת לפי הסניף. משלוח השלמה יורש את היעד העדכני של המשלוח המקורי.
create function public.shipments_dest_rule() returns trigger language plpgsql security definer set search_path = public as $$
declare j delivery_jobs; b text;
begin
  if tg_op = 'INSERT' and new.followup_of is not null then
    select * into j from delivery_jobs where shipment_id = new.followup_of;
    if j.id is not null then new.to_branch := j.to_branch; new.address := j.address; new.city := j.city; new.routing := j.routing; end if;
  end if;
  if new.external then new.to_branch := null; end if;
  if new.to_branch is not null then
    select name into b from branches where id = new.to_branch;
    if b is null then raise exception 'הסניף לא נמצא'; end if;
    new.address := 'סניף פידבק'; new.city := b; new.routing := null;
  end if;
  return new;
end $$;
create trigger shipments_dest_rule before insert or update of to_branch, external on public.shipments for each row execute function public.shipments_dest_rule();

-- המשימה נוצרת עם המיקום השמור של הסניף, כדי שסדר העצירות לא יסתמך על חיפוש כתובת
create function public.jobs_dest_rule() returns trigger language plpgsql security definer set search_path = public as $$
begin
  select s.to_branch, b.lat, b.lng into new.to_branch, new.lat, new.lng from shipments s join branches b on b.id = s.to_branch where s.id = new.shipment_id and not s.external;
  return new;
end $$;
create trigger jobs_dest_rule before insert on public.delivery_jobs for each row execute function public.jobs_dest_rule();

create function public.shipment_destination(p_ship bigint, p_branch smallint default null, p_address text default null, p_city text default null, p_cash numeric default null) returns void
language plpgsql security definer set search_path = public as $$
declare s shipments; j delivery_jobs; b branches; was text; dest text; due numeric; a text := nullif(left(btrim(coalesce(p_address,'')), 200), ''); c text := nullif(left(btrim(coalesce(p_city,'')), 100), '');
begin
  if not is_manager() then raise exception 'רק מנהל משנה יעד'; end if;
  select * into s from shipments where id = p_ship for update;
  if s.id is null then raise exception 'המשלוח לא נמצא'; end if;
  if s.external then raise exception 'במשלוח חיצוני אין יעד לשליח'; end if;
  if p_branch is not null then
    select * into b from branches where id = p_branch and active;
    if b.id is null then raise exception 'הסניף לא נמצא'; end if;
    a := 'סניף פידבק'; c := b.name;
  elsif c is null then raise exception 'צריך לכתוב יישוב'; end if;
  dest := concat_ws(', ', a, c);
  if s.status = 'ready' then
    select * into j from delivery_jobs where shipment_id = s.id for update;
    if j.id is null then raise exception 'המשלוח לא נמצא'; end if;
    if j.status = 'delivered' then raise exception 'המשלוח כבר נמסר'; end if;
    was := concat_ws(', ', j.address, j.city); due := coalesce(j.cash_due, 0);
  else was := concat_ws(', ', s.address, s.city); due := coalesce(s.cash_due, 0); end if;
  if p_cash < 0 or p_cash > due or p_cash = 'NaN' then raise exception 'הסכום לגבייה לא תקין'; end if;
  if dest = was and (case when j.id is null then s.to_branch else j.to_branch end) is not distinct from p_branch and coalesce(p_cash, due) = due then raise exception 'זה כבר היעד של המשלוח'; end if;
  if j.id is null then
    update shipments set to_branch = p_branch, address = a, city = c, routing = null, cash_due = nullif(coalesce(p_cash, due), 0) where id = s.id;
  else
    update delivery_jobs set to_branch = p_branch, address = a, city = c, routing = null, lat = b.lat, lng = b.lng, stop_order = null, cash_due = nullif(coalesce(p_cash, due), 0),
      status = case status when 'arrived' then 'out' when 'failed' then 'ready' else status end, version = version + 1, updated_at = now() where id = j.id;
    insert into delivery_events (job_id, actor, event_type, note) values (j.id, auth.uid(), 'destination',
      coalesce(nullif(was, ''), 'בלי כתובת') || ' ← ' || dest || case when coalesce(p_cash, due) <> due then ' · לגבות ₪' || p_cash || ' במקום ₪' || due else '' end);
    if j.courier_id is not null and j.status <> 'cancelled' then
      perform push_notify(array[j.courier_id], '📍 היעד השתנה', coalesce(j.customer_name, 'משלוח #' || s.id) || ' · ' || dest || ' · לחשב שוב את סדר העצירות', './#home');
    end if;
  end if;
  insert into activity_log (actor_id, action, entity, entity_id, details) values (auth.uid(), 'shipment.destination', 'shipments', s.id::text, jsonb_build_object('title', '#' || s.id || ' · ' || dest));
end $$;
revoke execute on function public.shipments_dest_rule(), public.jobs_dest_rule(), public.shipment_destination(bigint, smallint, text, text, numeric) from public, anon, authenticated;
grant execute on function public.shipment_destination(bigint, smallint, text, text, numeric) to authenticated;
