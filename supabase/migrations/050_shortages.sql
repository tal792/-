-- פידבק – מוצר חסר במשלוח: לחכות עם הכול (held) או לשלוח מה שיש (partial) ולהשלים כשיגיע.
-- לא תלוי ב-049. כתיבה רק דרך RPC. לא נוגע במלאי או בהזמנות מספקים.
alter table public.shipments add column held boolean not null default false;
alter table public.shipments add column followup_of bigint references public.shipments(id) on delete restrict;
create index shipments_followup_idx on public.shipments(followup_of) where followup_of is not null;

create table public.shipment_shortages (
  id           bigint generated always as identity primary key,
  shipment_id  bigint not null references public.shipments(id) on delete cascade,
  product      text not null check (length(product) between 2 and 120),
  mode         text not null check (mode in ('wait','partial')),
  expected     date,
  cash_later   numeric not null default 0 check (cash_later >= 0),   -- partial: כמה לגבות עם המוצר החסר
  status       text not null default 'open' check (status in ('open','arrived','cancelled')),
  created_by   uuid references public.profiles(id), created_at timestamptz not null default now(),
  closed_by    uuid references public.profiles(id), closed_at timestamptz, close_reason text,
  told_by      uuid references public.profiles(id), told_at timestamptz,     -- הלקוח עודכן
  followup_id  bigint references public.shipments(id) on delete set null
);
create index shortages_open_idx on public.shipment_shortages(status, expected) where status = 'open';
create index shortages_ship_idx on public.shipment_shortages(shipment_id);
create index shortages_followup_idx on public.shipment_shortages(followup_id) where followup_id is not null;
alter table public.shipment_shortages enable row level security;
revoke all on public.shipment_shortages from anon, authenticated;
grant select on public.shipment_shortages to authenticated;
create policy "shortages: read" on public.shipment_shortages for select to authenticated
  using ((select is_warehouse()) or (select can_manage_tasks())
         or exists (select 1 from delivery_jobs j where j.shipment_id = shipment_shortages.shipment_id and j.courier_id = (select auth.uid())));

-- השדות held / followup_of משתנים רק מתוך ה-RPC, ומשלוח ממתין לא נכנס להכנה
create function public.shipments_held_rule() returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated','anon') then
    if tg_op = 'INSERT' and (new.held or new.followup_of is not null) or tg_op = 'UPDATE' and (new.held, new.followup_of) is distinct from (old.held, old.followup_of) then
      raise exception 'אי אפשר לשנות את זה ישירות'; end if;
  end if;
  if new.held and new.status <> 'pending' then raise exception 'חסר מוצר במשלוח הזה. קודם לסמן שהמוצר הגיע.'; end if;
  return new;
end $$;
create trigger shipments_held_rule before insert or update on public.shipments for each row execute function public.shipments_held_rule();

-- הנעילה הקיימת נשארת. תוספת אחת: כשמשתחררת ההמתנה (held, רק מה-RPC) מותר למחסן לקבוע יום אספקה
do $$ declare f text := pg_get_functiondef('public.shipments_guard()'::regprocedure); a text := 'if not (public.is_manager() or (old.created_by = auth.uid() and old.status = ''pending''))'; begin
  if position(a in f) = 0 then raise exception 'shipments_guard שונה מהצפוי'; end if;
  execute replace(f, a, 'if not (public.is_manager() or (old.held and not new.held) or (old.created_by = auth.uid() and old.status = ''pending''))');
end $$;

create function public.short_log(p_act text, p_ship bigint, p_title text) returns void language sql security definer set search_path = public as $$
  insert into activity_log (actor_id, action, entity, entity_id, details) values (auth.uid(), 'shortage.' || p_act, 'shipments', p_ship::text, jsonb_build_object('title', '#' || p_ship || ' · ' || p_title));
$$;

-- p_items: [{product, later}]
create function public.shortage_open(p_ship bigint, p_items jsonb, p_mode text, p_expected date default null, p_courier uuid default null, p_packages int default null)
returns void language plpgsql security definer set search_path = public as $$
declare s shipments; it jsonb; pr text; lt numeric; tot numeric := 0; names text := ''; n int := 0; td date := (now() at time zone 'Asia/Jerusalem')::date;
begin
  if not is_warehouse() then raise exception 'רק עובד מחסן או מנהל מסמנים חוסר'; end if;
  if p_mode is null or p_mode not in ('wait','partial') then raise exception 'צריך לבחור מה עושים עם השאר'; end if;
  if p_expected < td then raise exception 'התאריך כבר עבר'; end if;
  select * into s from shipments where id = p_ship for update;
  if s.id is null then raise exception 'המשלוח לא נמצא'; end if;
  if s.status = 'ready' then raise exception 'המשלוח כבר הוכן'; end if;
  if s.status = 'preparing' and s.claimed_by <> auth.uid() and not is_manager() then raise exception 'המשלוח בהכנה אצל עובד אחר'; end if;
  if s.held and p_mode = 'partial' then raise exception 'המשלוח כבר ממתין למוצר'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 20 then raise exception 'צריך לכתוב מה חסר'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    pr := btrim(regexp_replace(coalesce(it->>'product',''), '\s+', ' ', 'g')); lt := 0;
    if length(pr) not between 2 and 120 then raise exception 'צריך לכתוב מה חסר'; end if;
    if p_mode = 'partial' and coalesce(s.cash_due,0) > 0 then
      begin lt := (it->>'later')::numeric; exception when others then lt := null; end;
      if lt is null or lt < 0 or lt = 'NaN' then raise exception 'צריך לכתוב כמה מהסכום שייך למוצר החסר'; end if;
      lt := round(lt, 2);
    end if;
    insert into shipment_shortages (shipment_id, product, mode, expected, cash_later, created_by) values (p_ship, pr, p_mode, p_expected, lt, auth.uid());
    tot := tot + lt; names := names || case when n > 0 then ', ' else '' end || pr; n := n + 1;
  end loop;
  if tot > coalesce(s.cash_due,0) then raise exception 'הסכום של המוצרים החסרים גדול מהסכום לגבייה'; end if;
  if p_mode = 'wait' then
    update shipments set status = 'pending', held = true where id = p_ship;
  else
    if tot > 0 then update shipments set cash_due = cash_due - tot where id = p_ship; end if;
    perform shipment_mark_ready(p_ship, p_courier, p_packages);
  end if;
  perform short_log('open', p_ship, 'חסר: ' || names);
  perform push_notify(array(select id from profiles where active and not hidden and id <> auth.uid() and (id = s.created_by or role = 'lead')),
    '⏳ חסר מוצר במשלוח', coalesce(s.customer_name, 'משלוח #' || p_ship) || ' · ' || left(names, 100) || ' · לעדכן את הלקוח', './#short');
end $$;

-- המוצר הגיע: "לחכות" חוזר להכנה כשלא חסר עוד כלום; "חלקי" מקבל משלוח השלמה חדש (המקורי נעול)
create function public.shortage_arrived(p_ids bigint[], p_date date) returns int language plpgsql security definer set search_path = public as $$
declare g record; s shipments; nid bigint; n int := 0; cnt int; td date := (now() at time zone 'Asia/Jerusalem')::date;
begin
  if not is_warehouse() then raise exception 'רק עובד מחסן או מנהל מסמנים שהמוצר הגיע'; end if;
  if p_date is null or p_date < td then raise exception 'צריך לבחור יום אספקה'; end if;
  if coalesce(cardinality(p_ids),0) = 0 then raise exception 'צריך לבחור לפחות לקוח אחד'; end if;
  perform 1 from shipments where id in (select shipment_id from shipment_shortages where id = any(p_ids)) order by id for update;
  perform 1 from shipment_shortages where id = any(p_ids) order by id for update;
  select count(*) into cnt from shipment_shortages where id = any(p_ids) and status = 'open';
  if cnt <> (select count(distinct x) from unnest(p_ids) x) then raise exception 'מישהו כבר עדכן את הרשימה. לרענן ולנסות שוב.'; end if;
  for g in select shipment_id, mode, string_agg(product, ', ' order by id) names, sum(cash_later) cash, array_agg(id) ids from shipment_shortages where id = any(p_ids) group by 1, 2 order by 1 loop
    select * into s from shipments where id = g.shipment_id; nid := null;
    if g.mode = 'partial' then
      insert into shipments (branch_id, created_by, photos, invoice_no, delivery_date, notes, customer_name, external, phone, city, address, routing, cash_due, followup_of)
        values (s.branch_id, s.created_by, s.photos, s.invoice_no, p_date, 'השלמה למשלוח #' || s.id || '. לספק רק: ' || g.names, s.customer_name, s.external, s.phone, s.city, s.address, s.routing, nullif(g.cash, 0), s.id) returning id into nid;
      n := n + 1;
    end if;
    update shipment_shortages set status = 'arrived', closed_by = auth.uid(), closed_at = now(), followup_id = nid where id = any(g.ids);
    if g.mode = 'wait' and not exists (select 1 from shipment_shortages where shipment_id = s.id and status = 'open' and mode = 'wait') then
      update shipments set held = false, delivery_date = p_date where id = s.id;
      update returns set pickup_date = p_date, updated_at = now() where shipment_id = s.id and status = 'pending';
      n := n + 1;
    end if;
    perform short_log('arrived', s.id, 'הגיע: ' || g.names || coalesce(' · השלמה #' || nid, ''));
  end loop;
  return n;
end $$;

create function public.shortage_date(p_ids bigint[], p_date date) returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if not is_warehouse() then raise exception 'רק עובד מחסן או מנהל משנים תאריך'; end if;
  if p_date < (now() at time zone 'Asia/Jerusalem')::date then raise exception 'התאריך כבר עבר'; end if;
  for r in update shipment_shortages set expected = p_date where id = any(p_ids) and status = 'open' and expected is distinct from p_date returning shipment_id, product loop
    perform short_log('date', r.shipment_id, r.product || ' · ' || coalesce('צפוי ' || to_char(p_date, 'DD.MM'), 'בלי תאריך'));
  end loop;
end $$;

-- הלקוח עודכן: חנות, מחסן או מנהל
create function public.shortage_told(p_ship bigint) returns void language plpgsql security definer set search_path = public as $$
begin
  if not (is_warehouse() or can_manage_tasks()) then raise exception 'אין הרשאה'; end if;
  update shipment_shortages set told_by = auth.uid(), told_at = now() where shipment_id = p_ship and status = 'open' and told_at is null;
  if found then perform short_log('told', p_ship, 'הלקוח עודכן'); end if;
end $$;

-- הלקוח ויתר על המוצר: מנהל בלבד. במשלוח ממתין אפשר לעדכן את הסכום לגבייה
create function public.shortage_cancel(p_id bigint, p_reason text, p_date date default null, p_cash numeric default null) returns void language plpgsql security definer set search_path = public as $$
declare h shipment_shortages; s shipments; last_ boolean; sid bigint;
begin
  if not is_manager() then raise exception 'רק מנהל מבטל מוצר חסר'; end if;
  if btrim(coalesce(p_reason,'')) = '' then raise exception 'חובה סיבה'; end if;
  select shipment_id into sid from shipment_shortages where id = p_id;
  select * into s from shipments where id = sid for update;
  select * into h from shipment_shortages where id = p_id for update;
  if h.id is null or h.status <> 'open' then raise exception 'השורה כבר נסגרה'; end if;
  update shipment_shortages set status = 'cancelled', closed_by = auth.uid(), closed_at = now(), close_reason = left(btrim(p_reason), 200) where id = p_id;
  if h.mode = 'wait' then
    last_ := not exists (select 1 from shipment_shortages where shipment_id = s.id and status = 'open' and mode = 'wait');
    if last_ and (p_date is null or p_date < (now() at time zone 'Asia/Jerusalem')::date) then raise exception 'צריך לבחור יום אספקה'; end if;
    if p_cash is null and coalesce(s.cash_due,0) > 0 then raise exception 'צריך לאשר כמה לגבות בלי המוצר'; end if;
    if p_cash < 0 or p_cash > coalesce(s.cash_due,0) then raise exception 'הסכום לגבייה לא תקין'; end if;
    update shipments set held = not last_, delivery_date = case when last_ then p_date else delivery_date end, cash_due = case when p_cash is null then cash_due else nullif(p_cash, 0) end,
      notes = concat_ws(E'\n', nullif(notes, ''), 'בלי ' || h.product || ' (בוטל)') where id = s.id;
    if last_ then update returns set pickup_date = p_date, updated_at = now() where shipment_id = s.id and status = 'pending'; end if;
  end if;
  perform short_log('cancel', s.id, h.product || ' · ' || btrim(p_reason));
end $$;

revoke execute on function public.shipments_held_rule(), public.short_log(text, bigint, text), public.shortage_open(bigint, jsonb, text, date, uuid, int), public.shortage_arrived(bigint[], date), public.shortage_date(bigint[], date), public.shortage_told(bigint), public.shortage_cancel(bigint, text, date, numeric) from public, anon, authenticated;
grant execute on function public.shortage_open(bigint, jsonb, text, date, uuid, int), public.shortage_arrived(bigint[], date), public.shortage_date(bigint[], date), public.shortage_told(bigint), public.shortage_cancel(bigint, text, date, numeric) to authenticated;
do $$ begin alter publication supabase_realtime add table public.shipment_shortages; exception when duplicate_object then null; end $$;
