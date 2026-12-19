-- פידבק – צ'אט עובדים בסגנון וואטסאפ: קבוצות, צ'אט פרטי, תמונות, תגובה, תיוג, נקרא (✓✓), השתקה, חיפוש.
create table if not exists public.chat_channels (
  id          bigint generated always as identity primary key,
  name        text not null,
  icon        text not null default '💬',
  kind        text not null default 'group' check (kind in ('group','dm','shipments','announce')),
  branch_id   smallint references public.branches(id) on delete set null,
  auto_join   boolean not null default false,       -- עובד חדש מצטרף אוטומטית
  sort        smallint not null default 50,
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create table if not exists public.chat_members (
  channel_id    bigint not null references public.chat_channels(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  last_read_at  timestamptz not null default now(),
  muted         boolean not null default false,
  joined_at     timestamptz not null default now(),
  primary key (channel_id, user_id)
);
create table if not exists public.chat_messages (
  id           bigint generated always as identity primary key,
  channel_id   bigint not null references public.chat_channels(id) on delete cascade,
  sender_id    uuid references public.profiles(id) on delete set null default auth.uid(),
  body         text,
  photos       text[] not null default '{}',
  reply_to     bigint references public.chat_messages(id) on delete set null,
  mentions     uuid[] not null default '{}',
  kind         text not null default 'text' check (kind in ('text','system')),
  shipment_id  bigint references public.shipments(id) on delete set null,
  sent_from    text,
  created_at   timestamptz not null default now(),
  check (kind = 'system' or coalesce(length(trim(body)), 0) > 0 or cardinality(photos) > 0)
);
create index if not exists chat_messages_ch_idx on public.chat_messages (channel_id, created_at desc);
create index if not exists chat_messages_search_idx on public.chat_messages using gin (to_tsvector('simple', coalesce(body, '')));

create or replace function public.is_chat_member(p_channel bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from chat_members where channel_id = p_channel and user_id = auth.uid());
$$;
revoke execute on function public.is_chat_member(bigint) from public, anon;
grant execute on function public.is_chat_member(bigint) to authenticated;

alter table public.chat_channels enable row level security;
alter table public.chat_members enable row level security;
alter table public.chat_messages enable row level security;
drop policy if exists "chat ch: read" on public.chat_channels;
create policy "chat ch: read" on public.chat_channels for select to authenticated using (public.is_chat_member(id) or public.is_manager());
drop policy if exists "chat ch: manager" on public.chat_channels;
create policy "chat ch: manager" on public.chat_channels for all to authenticated using (public.is_manager()) with check (public.is_manager());
drop policy if exists "chat mem: read" on public.chat_members;
create policy "chat mem: read" on public.chat_members for select to authenticated using (public.is_chat_member(channel_id) or public.is_manager());
drop policy if exists "chat mem: own" on public.chat_members;
create policy "chat mem: own" on public.chat_members for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "chat mem: manager" on public.chat_members;
create policy "chat mem: manager" on public.chat_members for all to authenticated using (public.is_manager()) with check (public.is_manager());
drop policy if exists "chat msg: read" on public.chat_messages;
create policy "chat msg: read" on public.chat_messages for select to authenticated using (public.is_chat_member(channel_id));
drop policy if exists "chat msg: send" on public.chat_messages;
create policy "chat msg: send" on public.chat_messages for insert to authenticated
  with check (sender_id = auth.uid() and kind = 'text' and public.is_chat_member(channel_id)
    and (public.is_manager() or not exists (select 1 from chat_channels c where c.id = channel_id and c.kind = 'announce')));

-- צ'אט פרטי: פותח (או מחזיר) ערוץ בין שני עובדים
create or replace function public.open_dm(p_other uuid) returns bigint
language plpgsql security definer set search_path = public as $$
declare cid bigint;
begin
  if p_other = auth.uid() or not exists (select 1 from profiles where id = p_other and active) then raise exception 'עובד לא תקין'; end if;
  select c.id into cid from chat_channels c
   where c.kind = 'dm' and exists (select 1 from chat_members m where m.channel_id = c.id and m.user_id = auth.uid())
     and exists (select 1 from chat_members m where m.channel_id = c.id and m.user_id = p_other) limit 1;
  if cid is null then
    insert into chat_channels (name, icon, kind, sort, created_by) values ('dm', '👤', 'dm', 90, auth.uid()) returning id into cid;
    insert into chat_members (channel_id, user_id) values (cid, auth.uid()), (cid, p_other);
  end if;
  return cid;
end $$;
revoke execute on function public.open_dm(uuid) from public, anon;
grant execute on function public.open_dm(uuid) to authenticated;

-- מספר הודעות שלא נקראו בכל ערוץ שלי
create or replace function public.chat_unread() returns table (channel_id bigint, unread bigint)
language sql stable security definer set search_path = public as $$
  select m.channel_id, count(x.id) from chat_members m
  left join chat_messages x on x.channel_id = m.channel_id and x.created_at > m.last_read_at and x.sender_id is distinct from m.user_id
  where m.user_id = auth.uid() group by m.channel_id;
$$;
revoke execute on function public.chat_unread() from public, anon;
grant execute on function public.chat_unread() to authenticated;

-- התראה לחברי הערוץ (לא מושתקים, לא השולח, לא הטלפון ששלח); תיוג מתריע גם בערוץ מושתק
create or replace function public.chat_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare ch record; who text; txt text; users uuid[]; tagged uuid[];
begin
  if new.kind = 'system' then return new; end if;
  select * into ch from chat_channels where id = new.channel_id;
  select full_name into who from profiles where id = new.sender_id;
  txt := coalesce(nullif(left(new.body, 140), ''), '📷 תמונה');
  tagged := array(select unnest(new.mentions) intersect select user_id from chat_members where channel_id = new.channel_id);
  users := array(select user_id from chat_members where channel_id = new.channel_id and not muted and user_id <> new.sender_id and not (user_id = any(tagged)));
  perform push_notify(users, case when ch.kind = 'dm' then coalesce(who, '') else ch.icon || ' ' || ch.name end,
    case when ch.kind = 'dm' then txt else coalesce(who, '') || ': ' || txt end, './#chat', new.sent_from);
  tagged := array_remove(tagged, new.sender_id);
  if cardinality(tagged) > 0 then
    perform push_notify(tagged, '@ ' || coalesce(who, '') || ' תייג/ה אותך · ' || ch.name, txt, './#chat', new.sent_from);
  end if;
  return new;
end $$;
revoke execute on function public.chat_notify() from public, anon, authenticated;
drop trigger if exists chat_notify on public.chat_messages;
create trigger chat_notify after insert on public.chat_messages for each row execute function public.chat_notify();

-- עובד חדש מצטרף לקבוצות הקבועות
create or replace function public.chat_autojoin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into chat_members (channel_id, user_id) select id, new.id from chat_channels where auto_join on conflict do nothing;
  return new;
end $$;
revoke execute on function public.chat_autojoin() from public, anon, authenticated;
drop trigger if exists chat_autojoin on public.profiles;
create trigger chat_autojoin after insert on public.profiles for each row execute function public.chat_autojoin();

-- משלוח חדש/הוכן: הודעת מערכת בערוץ "משלוחים למחסן" (בלי התראה נוספת)
create or replace function public.chat_shipment_post() returns trigger
language plpgsql security definer set search_path = public as $$
declare cid bigint; bname text;
begin
  select id into cid from chat_channels where kind = 'shipments' order by id limit 1;
  if cid is null then return new; end if;
  select name into bname from branches where id = new.branch_id;
  if tg_op = 'INSERT' then
    insert into chat_messages (channel_id, sender_id, kind, shipment_id, body)
    values (cid, new.created_by, 'system', new.id, '📦 משלוח #' || new.id || ' נשלח מ' || coalesce(bname, 'הסניף') || coalesce(' · ' || left(new.notes, 100), ''));
  elsif new.status = 'ready' and old.status <> 'ready' then
    insert into chat_messages (channel_id, sender_id, kind, shipment_id, body)
    values (cid, new.done_by, 'system', new.id, '✅ משלוח #' || new.id || ' הוכן במחסן');
  end if;
  return new;
end $$;
revoke execute on function public.chat_shipment_post() from public, anon, authenticated;
drop trigger if exists chat_shipment_post_ins on public.shipments;
create trigger chat_shipment_post_ins after insert on public.shipments for each row execute function public.chat_shipment_post();
drop trigger if exists chat_shipment_post_upd on public.shipments;
create trigger chat_shipment_post_upd after update on public.shipments for each row execute function public.chat_shipment_post();

-- תמונות צ'אט: <uid>/chat/... גלויות לצוות
drop policy if exists "photos: chat readable" on storage.objects;
create policy "photos: chat readable" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[2] = 'chat');

-- ערוצים התחלתיים + כל הצוות
insert into public.chat_channels (name, icon, kind, auto_join, sort, branch_id)
select * from (values
  ('כללי', '💬', 'group', true, 1, null::smallint),
  ('הודעות הנהלה', '📢', 'announce', true, 2, null),
  ('משלוחים למחסן', '📦', 'shipments', true, 3, null),
  ('כפר תבור', '🏪', 'group', true, 10, (select id from public.branches where name = 'כפר תבור')),
  ('כפר חיטים', '🏪', 'group', true, 11, (select id from public.branches where name = 'כפר חיטים')),
  ('מחסן', '🏭', 'group', true, 12, null)) v(name, icon, kind, auto_join, sort, branch_id)
where not exists (select 1 from public.chat_channels);
insert into public.chat_members (channel_id, user_id)
select c.id, p.id from public.chat_channels c cross join public.profiles p where c.auto_join and p.active
on conflict do nothing;

do $$ begin alter publication supabase_realtime add table public.chat_messages; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.chat_members; exception when duplicate_object then null; end $$;
