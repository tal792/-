-- פידבק – מודול משלוחים (שלב 1): חנות שולחת צילום חשבונית, המחסן מכין, ובסיום הרשומה ננעלת בשרת.
-- תפקיד חדש "מחסן" (warehouse). תיקון = רשומה חדשה עם correction_of, המקור לא משתנה.

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('manager','lead','employee','warehouse'));

-- מי מכין משלוחים: עובד מחסן או מנהל
create or replace function public.is_warehouse()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role in ('warehouse','manager') and active);
$$;
revoke execute on function public.is_warehouse() from public, anon;
grant execute on function public.is_warehouse() to authenticated;

create table if not exists public.shipments (
  id                 bigint generated always as identity primary key,
  branch_id          smallint references public.branches(id) on delete set null,
  created_by         uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at         timestamptz not null default now(),
  photos             text[] not null default '{}',
  invoice_no         text,
  delivery_date      date,
  notes              text,
  status             text not null default 'pending' check (status in ('pending','preparing','ready')),
  claimed_by         uuid references public.profiles(id) on delete set null,
  claimed_at         timestamptz,
  done_by            uuid references public.profiles(id) on delete set null,
  done_at            timestamptz,
  correction_of      bigint references public.shipments(id) on delete restrict,
  correction_reason  text
);
create index if not exists shipments_status_idx on public.shipments (status, created_at desc);
create index if not exists shipments_invoice_idx on public.shipments (invoice_no) where invoice_no is not null;

create table if not exists public.shipment_tasks (
  id           bigint generated always as identity primary key,
  shipment_id  bigint not null references public.shipments(id) on delete restrict,
  body         text not null check (length(trim(body)) > 0),
  required     boolean not null default true,
  created_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  done_by      uuid references public.profiles(id) on delete set null,
  done_at      timestamptz
);
create index if not exists shipment_tasks_ship_idx on public.shipment_tasks (shipment_id);

alter table public.shipments enable row level security;
alter table public.shipment_tasks enable row level security;
drop policy if exists "ship: read" on public.shipments;
create policy "ship: read" on public.shipments for select to authenticated using (true);
drop policy if exists "ship: create" on public.shipments;
create policy "ship: create" on public.shipments for insert to authenticated
  with check (created_by = auth.uid() and status = 'pending' and (correction_of is null or public.is_manager()));
drop policy if exists "ship: update" on public.shipments;
create policy "ship: update" on public.shipments for update to authenticated using (true);
drop policy if exists "ship: delete" on public.shipments;
create policy "ship: delete" on public.shipments for delete to authenticated
  using (status = 'pending' and (created_by = auth.uid() or public.is_manager()));
drop policy if exists "ship tasks: read" on public.shipment_tasks;
create policy "ship tasks: read" on public.shipment_tasks for select to authenticated using (true);
drop policy if exists "ship tasks: add" on public.shipment_tasks;
create policy "ship tasks: add" on public.shipment_tasks for insert to authenticated with check (created_by = auth.uid());
drop policy if exists "ship tasks: update" on public.shipment_tasks;
create policy "ship tasks: update" on public.shipment_tasks for update to authenticated using (true);
drop policy if exists "ship tasks: delete" on public.shipment_tasks;
create policy "ship tasks: delete" on public.shipment_tasks for delete to authenticated
  using (done_at is null and (created_by = auth.uid() or public.is_manager()));

-- כללי המשלוח, כולל נעילה אחרי "הוכן במחסן" – לכל תפקיד, גם מנהל
create or replace function public.shipments_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare open_req int; bname text; who text;
begin
  if tg_op = 'DELETE' then
    if old.status = 'ready' then raise exception 'משלוח שהוכן נעול ואי אפשר למחוק אותו'; end if;
    return old;
  end if;
  if old.status = 'ready' then raise exception 'משלוח שהוכן נעול. לתיקון יוצרים רשומת תיקון.'; end if;
  if new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at
     or new.correction_of is distinct from old.correction_of then
    raise exception 'אי אפשר לשנות את פרטי המקור של המשלוח';
  end if;
  -- פרטי המשלוח: רק השולח או מנהל, וכל עוד לא נלקח להכנה
  if (new.photos, new.invoice_no, new.delivery_date, new.notes, new.branch_id)
     is distinct from (old.photos, old.invoice_no, old.delivery_date, old.notes, old.branch_id) then
    if not (public.is_manager() or (old.created_by = auth.uid() and old.status = 'pending')) then
      raise exception 'אפשר לערוך את המשלוח רק לפני שהמחסן התחיל להכין';
    end if;
  end if;
  if new.status is distinct from old.status then
    if not public.is_warehouse() then raise exception 'רק עובד מחסן או מנהל משנים סטטוס הכנה'; end if;
    if new.status = 'preparing' then
      if old.status <> 'pending' then raise exception 'המשלוח כבר בהכנה'; end if;
      new.claimed_by := auth.uid(); new.claimed_at := now();
    elsif new.status = 'pending' then  -- שחרור
      if old.claimed_by <> auth.uid() and not public.is_manager() then raise exception 'רק מי שלקח את המשלוח יכול לשחרר אותו'; end if;
      new.claimed_by := null; new.claimed_at := null;
    elsif new.status = 'ready' then
      if old.status = 'preparing' and old.claimed_by <> auth.uid() and not public.is_manager() then
        raise exception 'המשלוח בהכנה אצל עובד אחר';
      end if;
      select count(*) into open_req from shipment_tasks where shipment_id = new.id and required and done_at is null;
      if open_req > 0 then raise exception 'יש % הערות חובה שעוד לא טופלו', open_req; end if;
      if new.claimed_by is null then new.claimed_by := auth.uid(); new.claimed_at := now(); end if;
      new.done_by := auth.uid(); new.done_at := now();
    end if;
    select name into bname from branches where id = new.branch_id;
    insert into activity_log (actor_id, action, entity, entity_id, details)
    values (auth.uid(), 'shipment.' || new.status, 'shipments', new.id::text,
            jsonb_build_object('title', '#' || new.id || coalesce(' · ' || bname, '') || coalesce(' · חשבונית ' || new.invoice_no, '')));
    if new.status = 'ready' then
      select full_name into who from profiles where id = auth.uid();
      perform push_notify(array_remove(array[new.created_by], auth.uid()), '✅ המשלוח הוכן במחסן',
        '#' || new.id || coalesce(' · חשבונית ' || new.invoice_no, '') || ' · הוכן ע״י ' || coalesce(who, ''), './#ship');
    end if;
  else
    if not (new.claimed_by, new.claimed_at, new.done_by, new.done_at) is not distinct from (old.claimed_by, old.claimed_at, old.done_by, old.done_at) then
      raise exception 'אי אפשר לשנות את פרטי ההכנה ישירות';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.shipments_guard() from public, anon, authenticated;
drop trigger if exists shipments_guard on public.shipments;
create trigger shipments_guard before update or delete on public.shipments
  for each row execute function public.shipments_guard();

create or replace function public.shipments_created()
returns trigger language plpgsql security definer set search_path = public as $$
declare bname text; who text;
begin
  select name into bname from branches where id = new.branch_id;
  select full_name into who from profiles where id = new.created_by;
  insert into activity_log (actor_id, action, entity, entity_id, details)
  values (new.created_by, case when new.correction_of is null then 'shipment.created' else 'shipment.correction' end, 'shipments', new.id::text,
          jsonb_build_object('title', '#' || new.id || coalesce(' · ' || bname, '') || coalesce(' · תיקון ל-#' || new.correction_of, '')));
  perform push_notify(array(select id from profiles where active and role = 'warehouse' and id <> new.created_by),
    case when new.correction_of is null then '📦 משלוח חדש' else '🔁 רשומת תיקון למשלוח #' || new.correction_of end,
    coalesce(bname, 'סניף') || ' · ' || coalesce(who, '') || coalesce(' · ' || left(new.notes, 80), ''), './#ship');
  return new;
end $$;
revoke execute on function public.shipments_created() from public, anon, authenticated;
drop trigger if exists shipments_created on public.shipments;
create trigger shipments_created after insert on public.shipments for each row execute function public.shipments_created();

-- הערות/משימות: נעולות כשהמשלוח הוכן; סימון ✅ רק ע"י מחסן/מנהל, ומי ומתי נרשם אוטומטית
create or replace function public.shipment_tasks_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare st text;
begin
  select status into st from shipments where id = coalesce(new.shipment_id, old.shipment_id);
  if st = 'ready' then raise exception 'משלוח שהוכן נעול'; end if;
  if tg_op = 'DELETE' then return old; end if;
  if tg_op = 'UPDATE' then
    if new.shipment_id <> old.shipment_id or new.created_by is distinct from old.created_by then raise exception 'שינוי לא מורשה'; end if;
    if (new.body, new.required) is distinct from (old.body, old.required)
       and not (public.is_manager() or (old.created_by = auth.uid() and old.done_at is null)) then
      raise exception 'אפשר לערוך רק הערה שכתבת ושעוד לא טופלה';
    end if;
    if (new.done_at is null) <> (old.done_at is null) then
      if not public.is_warehouse() then raise exception 'רק עובד מחסן או מנהל מסמנים הערה כטופלה'; end if;
      if new.done_at is not null then new.done_by := auth.uid(); new.done_at := now();
      else new.done_by := null; end if;
    else
      new.done_by := old.done_by; new.done_at := old.done_at;
    end if;
  else
    new.done_by := null; new.done_at := null;
  end if;
  return new;
end $$;
revoke execute on function public.shipment_tasks_guard() from public, anon, authenticated;
drop trigger if exists shipment_tasks_guard on public.shipment_tasks;
create trigger shipment_tasks_guard before insert or update or delete on public.shipment_tasks
  for each row execute function public.shipment_tasks_guard();

-- תמונות משלוחים (<uid>/shipments/...) גלויות לכל הצוות; אין מדיניות מחיקה – לא ניתן למחוק
drop policy if exists "photos: shipments readable" on storage.objects;
create policy "photos: shipments readable" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[2] = 'shipments');

do $$ begin alter publication supabase_realtime add table public.shipments; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.shipment_tasks; exception when duplicate_object then null; end $$;
