-- פידבק – דחיית משלוח אחרי "הוכן במחסן" (מנהל בלבד): ליום אחר, או עד שמוצר חסר יגיע (mode='job').
-- רשומת המשלוח נשארת נעולה. משתנה רק משימת השליח, וכל שינוי נרשם ב-delivery_events.
alter table public.shipment_shortages drop constraint shipment_shortages_mode_check;
alter table public.shipment_shortages add constraint shipment_shortages_mode_check check (mode in ('wait','partial','job'));

-- החזרת המשימה לשליח בתאריך חדש, כולל האיסוף מהלקוח
create function public.job_resume(p_job bigint, p_date date, p_type text, p_reason text, p_packages int default null, p_cash numeric default null) returns void
language plpgsql security definer set search_path = public as $$
declare j delivery_jobs; was text;
begin
  select * into j from delivery_jobs where id = p_job for update;
  if j.status = 'delivered' then raise exception 'המשלוח כבר נמסר'; end if;
  if p_packages is not null and p_packages not between 1 and 999 then raise exception 'צריך מספר חבילות תקין'; end if;
  was := coalesce(to_char(j.delivery_date, 'DD.MM'), 'בלי תאריך');
  update delivery_jobs set status = 'ready', delivery_date = p_date, stop_order = null, packages = coalesce(p_packages, packages), cash_due = case when p_cash is null then cash_due else nullif(p_cash, 0) end, version = version + 1, updated_at = now() where id = j.id;
  insert into delivery_events (job_id, actor, event_type, reason, note) values (j.id, auth.uid(), p_type, p_reason, was || ' ← ' || to_char(p_date, 'DD.MM'));
  with c as (update returns set status = 'pending', exception = null where job_id = j.id and status = 'exception' and exception = 'המשלוח בוטל' returning id)
    insert into return_events (return_id, actor, type, reason) select id, auth.uid(), 'retry', 'המשלוח חזר לשליח' from c;
  update returns set job_id = j.id, courier_id = j.courier_id, pickup_date = p_date, updated_at = now() where shipment_id = j.shipment_id and status = 'pending';
  if j.courier_id is not null then
    perform push_notify(array[j.courier_id], '📅 משלוח נקבע ל-' || to_char(p_date, 'DD/MM'), coalesce(j.customer_name, 'משלוח #' || j.shipment_id), './#home');
  end if;
end $$;

create function public.delivery_postpone(p_job bigint, p_reason text, p_date date default null, p_products text[] default null, p_expected date default null) returns void
language plpgsql security definer set search_path = public as $$
declare j delivery_jobs; s shipments; pr text; names text; td date := (now() at time zone 'Asia/Jerusalem')::date;
begin
  if not is_manager() then raise exception 'רק מנהל דוחה משלוח שהוכן'; end if;
  if btrim(coalesce(p_reason,'')) = '' then raise exception 'חובה סיבה'; end if;
  p_reason := left(btrim(p_reason), 200);
  select * into j from delivery_jobs where id = p_job for update;
  if j.id is null then raise exception 'המשלוח לא נמצא'; end if;
  if j.status = 'delivered' then raise exception 'המשלוח כבר נמסר'; end if;
  if exists (select 1 from shipment_shortages where shipment_id = j.shipment_id and mode = 'job' and status = 'open') then raise exception 'המשלוח כבר ממתין למוצר'; end if;
  select * into s from shipments where id = j.shipment_id;
  if p_products is null then
    if p_date is null or p_date < td then raise exception 'צריך לבחור יום אספקה'; end if;
    if p_date is not distinct from j.delivery_date and j.status = 'ready' then raise exception 'זה כבר יום האספקה'; end if;
    perform job_resume(j.id, p_date, 'postponed', p_reason);
  else
    if p_expected < td then raise exception 'התאריך כבר עבר'; end if;
    if cardinality(p_products) not between 1 and 20 then raise exception 'צריך לכתוב מה חסר'; end if;
    foreach pr in array p_products loop
      pr := btrim(regexp_replace(coalesce(pr,''), '\s+', ' ', 'g'));
      if length(pr) not between 2 and 120 then raise exception 'צריך לכתוב מה חסר'; end if;
      insert into shipment_shortages (shipment_id, product, mode, expected, created_by) values (j.shipment_id, pr, 'job', p_expected, auth.uid());
      names := concat_ws(', ', names, pr);
    end loop;
    -- האיסוף מהלקוח ממתין יחד עם המשלוח ולא הופך לחריג
    update returns set job_id = null, courier_id = null, updated_at = now() where job_id = j.id and status = 'pending';
    update delivery_jobs set status = 'cancelled', stop_order = null, version = version + 1, updated_at = now() where id = j.id;
    insert into delivery_events (job_id, actor, event_type, reason, note) values (j.id, auth.uid(), 'paused', p_reason, 'חסר: ' || names);
    if j.courier_id is not null and j.status <> 'cancelled' then
      perform push_notify(array[j.courier_id], '⏳ משלוח ירד מהרשימה', coalesce(j.customer_name, 'משלוח #' || j.shipment_id) || ' · חסר ' || left(names, 80), './#home');
    end if;
    perform push_notify(array(select id from profiles where active and not hidden and id <> auth.uid() and (id = s.created_by or role = 'lead')),
      '⏳ חסר מוצר במשלוח', coalesce(s.customer_name, 'משלוח #' || s.id) || ' · ' || left(names, 100) || ' · לעדכן את הלקוח', './#short');
  end if;
  perform short_log('postpone', j.shipment_id, coalesce('חסר: ' || names, 'ל-' || to_char(p_date, 'DD.MM')) || ' · ' || p_reason);
end $$;

-- "הגיע": תוספת למצב job – המשימה חוזרת לשליח. p_packages: {"<מספר משלוח>": חבילות}
drop function public.shortage_arrived(bigint[], date);
create function public.shortage_arrived(p_ids bigint[], p_date date, p_packages jsonb default null) returns int language plpgsql security definer set search_path = public as $$
declare g record; s shipments; nid bigint; n int := 0; cnt int; pk int; td date := (now() at time zone 'Asia/Jerusalem')::date;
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
    if g.mode = 'job' and not exists (select 1 from shipment_shortages where shipment_id = s.id and status = 'open' and mode = 'job') then
      begin pk := (p_packages->>s.id::text)::int; exception when others then raise exception 'צריך מספר חבילות תקין'; end;
      perform job_resume((select id from delivery_jobs where shipment_id = s.id), p_date, 'resumed', 'הגיע: ' || g.names, pk);
      n := n + 1;
    end if;
    perform short_log('arrived', s.id, 'הגיע: ' || g.names || coalesce(' · השלמה #' || nid, ''));
  end loop;
  return n;
end $$;

-- "הלקוח ויתר": תוספת למצב job – שאר ההזמנה חוזרת לשליח עם הסכום המעודכן
create or replace function public.shortage_cancel(p_id bigint, p_reason text, p_date date default null, p_cash numeric default null) returns void language plpgsql security definer set search_path = public as $$
declare h shipment_shortages; s shipments; j delivery_jobs; last_ boolean; sid bigint; due numeric;
begin
  if not is_manager() then raise exception 'רק מנהל מבטל מוצר חסר'; end if;
  if btrim(coalesce(p_reason,'')) = '' then raise exception 'חובה סיבה'; end if;
  select shipment_id into sid from shipment_shortages where id = p_id;
  select * into s from shipments where id = sid for update;
  select * into h from shipment_shortages where id = p_id for update;
  if h.id is null or h.status <> 'open' then raise exception 'השורה כבר נסגרה'; end if;
  update shipment_shortages set status = 'cancelled', closed_by = auth.uid(), closed_at = now(), close_reason = left(btrim(p_reason), 200) where id = p_id;
  if h.mode in ('wait','job') then
    select * into j from delivery_jobs where shipment_id = s.id for update;
    due := coalesce(case when h.mode = 'job' then j.cash_due else s.cash_due end, 0);
    last_ := not exists (select 1 from shipment_shortages where shipment_id = s.id and status = 'open' and mode = h.mode);
    if last_ and (p_date is null or p_date < (now() at time zone 'Asia/Jerusalem')::date) then raise exception 'צריך לבחור יום אספקה'; end if;
    if p_cash is null and due > 0 then raise exception 'צריך לאשר כמה לגבות בלי המוצר'; end if;
    if p_cash < 0 or p_cash > due or p_cash = 'NaN' then raise exception 'הסכום לגבייה לא תקין'; end if;
  end if;
  if h.mode = 'wait' then
    update shipments set held = not last_, delivery_date = case when last_ then p_date else delivery_date end, cash_due = case when p_cash is null then cash_due else nullif(p_cash, 0) end,
      notes = concat_ws(E'\n', nullif(notes, ''), 'בלי ' || h.product || ' (בוטל)') where id = s.id;
    if last_ then update returns set pickup_date = p_date, updated_at = now() where shipment_id = s.id and status = 'pending'; end if;
  elsif h.mode = 'job' then
    update delivery_jobs set notes = concat_ws(E'\n', nullif(notes, ''), 'בלי ' || h.product || ' (בוטל)'), cash_due = case when p_cash is null then cash_due else nullif(p_cash, 0) end where id = j.id;
    if last_ then perform job_resume(j.id, p_date, 'resumed', 'הלקוח ויתר על ' || h.product); end if;
  end if;
  perform short_log('cancel', s.id, h.product || ' · ' || btrim(p_reason));
end $$;

revoke execute on function public.job_resume(bigint, date, text, text, int, numeric), public.delivery_postpone(bigint, text, date, text[], date), public.shortage_arrived(bigint[], date, jsonb) from public, anon, authenticated;
grant execute on function public.delivery_postpone(bigint, text, date, text[], date), public.shortage_arrived(bigint[], date, jsonb) to authenticated;
