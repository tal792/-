-- פידבק – רשימות סחורה מהמחסן לסניפים: בקשה ← ליקוט ← נשלח ← התקבל
create table if not exists public.goods_requests (
  id           bigint generated always as identity primary key,
  branch_id    smallint references public.branches(id) on delete set null,
  status       text not null default 'open' check (status in ('open','picking','sent','received')),
  note         text,
  created_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  sent_by      uuid references public.profiles(id) on delete set null,
  sent_at      timestamptz,
  received_by  uuid references public.profiles(id) on delete set null,
  received_at  timestamptz
);
create table if not exists public.goods_request_items (
  id          bigint generated always as identity primary key,
  request_id  bigint not null references public.goods_requests(id) on delete cascade,
  product_id  bigint references public.products(id) on delete set null,
  name        text not null,
  unit        text,
  size        text,
  qty         integer not null check (qty > 0),
  picked      boolean not null default false,
  picked_qty  integer check (picked_qty is null or picked_qty >= 0),
  missing     boolean not null default false
);
create index if not exists goods_items_req_idx on public.goods_request_items (request_id);

-- כל הצוות רואה ועובד על הרשימות (סניף מבקש, מחסן מלקט)
alter table public.goods_requests enable row level security;
alter table public.goods_request_items enable row level security;
drop policy if exists "goods: read" on public.goods_requests;
create policy "goods: read" on public.goods_requests for select to authenticated using (true);
drop policy if exists "goods: create" on public.goods_requests;
create policy "goods: create" on public.goods_requests for insert to authenticated with check (created_by = auth.uid() and status = 'open');
drop policy if exists "goods: update" on public.goods_requests;
create policy "goods: update" on public.goods_requests for update to authenticated using (true);
drop policy if exists "goods: delete" on public.goods_requests;
create policy "goods: delete" on public.goods_requests for delete to authenticated
  using (public.is_manager() or (created_by = auth.uid() and status = 'open'));
drop policy if exists "goods items: read" on public.goods_request_items;
create policy "goods items: read" on public.goods_request_items for select to authenticated using (true);
-- פריטים ניתנים לעריכה רק עד שהרשימה נשלחה
drop policy if exists "goods items: write" on public.goods_request_items;
create policy "goods items: write" on public.goods_request_items for all to authenticated
  using (exists (select 1 from public.goods_requests r where r.id = request_id and r.status in ('open','picking')))
  with check (exists (select 1 from public.goods_requests r where r.id = request_id and r.status in ('open','picking')));

-- יומן פעילות והתראות בכל שלב
create or replace function public.goods_flow()
returns trigger language plpgsql security definer set search_path = public as $$
declare bname text; who text;
begin
  select name into bname from branches where id = new.branch_id;
  select full_name into who from profiles where id = auth.uid();
  if tg_op = 'INSERT' then
    insert into activity_log (actor_id, action, entity, entity_id, details)
    values (new.created_by, 'goods.requested', 'goods_requests', new.id::text, jsonb_build_object('title', coalesce(bname, '')));
    perform push_notify(array(select id from profiles where active and role = 'manager' and id <> new.created_by),
      '📋 רשימת סחורה חדשה', coalesce(who, '') || ' ביקש/ה סחורה מהמחסן' || coalesce(' לסניף ' || bname, ''), './#goods');
    return new;
  end if;
  if new.status = 'sent' and old.status <> 'sent' then
    new.sent_by := auth.uid(); new.sent_at := now();
    insert into activity_log (actor_id, action, entity, entity_id, details)
    values (auth.uid(), 'goods.sent', 'goods_requests', new.id::text, jsonb_build_object('title', coalesce(bname, '')));
    perform push_notify(array_remove(array[new.created_by], auth.uid()), '🚚 הסחורה נשלחה מהמחסן',
      'רשימת הסחורה' || coalesce(' לסניף ' || bname, '') || ' לוקטה ונשלחה', './#goods');
  elsif new.status = 'received' and old.status <> 'received' then
    new.received_by := auth.uid(); new.received_at := now();
    insert into activity_log (actor_id, action, entity, entity_id, details)
    values (auth.uid(), 'goods.received', 'goods_requests', new.id::text, jsonb_build_object('title', coalesce(bname, '')));
  end if;
  return new;
end $$;
revoke execute on function public.goods_flow() from public, anon, authenticated;
drop trigger if exists goods_flow_ins on public.goods_requests;
create trigger goods_flow_ins after insert on public.goods_requests for each row execute function public.goods_flow();
drop trigger if exists goods_flow_upd on public.goods_requests;
create trigger goods_flow_upd before update on public.goods_requests for each row execute function public.goods_flow();

do $$ begin alter publication supabase_realtime add table public.goods_requests; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.goods_request_items; exception when duplicate_object then null; end $$;
