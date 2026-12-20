-- פידבק – שם לקוח במשלוח (מוצע אוטומטית מהפתק בטלפון, חינם; העובד מאשר/מתקן)
alter table public.shipments add column if not exists customer_name text;

create or replace function public.chat_shipment_post()
returns trigger language plpgsql security definer set search_path = public as $$
declare cid bigint; bname text; who text := coalesce(new.customer_name || ' (#' || new.id || ')', '#' || new.id);
begin
  select id into cid from chat_channels where kind = 'shipments' order by id limit 1;
  if cid is null then return new; end if;
  select name into bname from branches where id = new.branch_id;
  if tg_op = 'INSERT' then
    insert into chat_messages (channel_id, sender_id, kind, shipment_id, body)
    values (cid, new.created_by, 'system', new.id, '📦 משלוח ' || who || ' נשלח מ' || coalesce(bname, 'הסניף') || coalesce(' · ' || left(new.notes, 100), ''));
  elsif new.status = 'ready' and old.status <> 'ready' then
    insert into chat_messages (channel_id, sender_id, kind, shipment_id, body)
    values (cid, new.done_by, 'system', new.id, '✅ משלוח ' || who || ' הוכן במחסן');
  end if;
  return new;
end $$;

create or replace function public.shipments_created()
returns trigger language plpgsql security definer set search_path = public as $$
declare bname text; who text;
begin
  select name into bname from branches where id = new.branch_id;
  select full_name into who from profiles where id = new.created_by;
  insert into activity_log (actor_id, action, entity, entity_id, details)
  values (new.created_by, case when new.correction_of is null then 'shipment.created' else 'shipment.correction' end, 'shipments', new.id::text,
          jsonb_build_object('title', coalesce(new.customer_name || ' · ', '') || '#' || new.id || coalesce(' · ' || bname, '') || coalesce(' · תיקון ל-#' || new.correction_of, '')));
  perform push_notify(array(select id from profiles where active and not hidden),
    case when new.correction_of is null then '📦 משלוח חדש' || coalesce(' – ' || new.customer_name, '') else '🔁 רשומת תיקון למשלוח #' || new.correction_of end,
    coalesce(bname, 'סניף') || ' · ' || coalesce(who, '') || coalesce(' · ' || left(new.notes, 80), ''), './#ship', new.sent_from);
  return new;
end $$;
