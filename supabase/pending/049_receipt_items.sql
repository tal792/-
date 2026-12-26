-- ממתין לאישור. לא הוחל בייצור.
-- זיהוי מוצרים מהחשבונית: שכבת עזר בלבד. החשבונית המקורית היא מקור האמת.
-- לא משנה טבלאות קיימות, לא חוסם הכנה או מסירה, ולא נוגע במלאי, בזיכויים, בהזמנות או במספר החבילות.

-- נרמול שם. חייב להיות זהה ל-normItem / itemKey ב-staff/js/match.js
create or replace function public.item_norm(p text) returns text
language plpgsql immutable set search_path = public as $$
declare s text := lower(coalesce(p, '')); m text[];
begin
  s := translate(s, 'ךםןףץ', 'כמנפצ');
  s := regexp_replace(s, '[''"׳״`’”“]', '', 'g');
  s := regexp_replace(s, '([a-z])\s*/\s*([a-z])(?![a-z])', '\1\2', 'g');
  for m in select regexp_matches(s, '(\d)\s*-\s*(\d)', 'g') loop
    s := regexp_replace(s, m[1] || '\s*-\s*' || m[2], case when m[1] <= m[2] then m[1] || '_' || m[2] else m[2] || '_' || m[1] end);
  end loop;
  s := regexp_replace(s, '(\d),(\d)', '\1.\2', 'g');
  s := regexp_replace(s, '\.(?!\d)|[^a-z0-9א-ת._]', ' ', 'g');
  s := regexp_replace(s, '([א-ת])(\d)', '\1 \2', 'g');
  s := regexp_replace(s, '(\d)([א-ת])', '\1 \2', 'g');
  return trim(regexp_replace(s, '\s+', ' ', 'g'));
end $$;
create or replace function public.item_key(p text) returns text
language sql immutable set search_path = public as $$
  select coalesce(string_agg(w, ' ' order by w collate "C"), '') from regexp_split_to_table(item_norm(p), ' ') w where w <> '' $$;

-- התאמות שנלמדו: "השם בחשבונית" ← מוצר וגודל בקטלוג
create table public.product_aliases (
  id           bigint generated always as identity primary key,
  key          text not null unique check (length(key) between 1 and 300),
  raw          text not null check (length(raw) between 1 and 200),
  product_id   bigint references public.products(id),
  size         text,
  state        text not null check (state in ('approved','missing')),
  source       text not null default 'staff' check (source in ('staff','manager','import')),
  created_by   uuid references public.profiles(id),
  updated_by   uuid references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check ((state = 'approved') = (product_id is not null))
);
create index product_aliases_product on public.product_aliases (product_id);
create index product_aliases_state on public.product_aliases (state, updated_at desc);

-- יומן: כל שינוי בהתאמה, מי, מתי, ממה ולמה. אין עריכה ואין מחיקה.
create table public.product_alias_log (
  id           bigint generated always as identity primary key,
  key          text not null,
  raw          text not null,
  action       text not null check (action in ('approve','change','missing','remove','import')),
  old_product  text,
  new_product  text,
  forced       text,
  note         text,
  lines        integer not null default 0,
  actor        uuid references public.profiles(id),
  at           timestamptz not null default now()
);
create index product_alias_log_key on public.product_alias_log (key, id desc);

-- שורות החשבונית. raw ו-qty_read = מה שנקרא, ולא משתנים. qty = כמות מוצרים, לא מספר חבילות.
create table public.shipment_items (
  id           bigint generated always as identity primary key,
  shipment_id  bigint not null references public.shipments(id) on delete cascade,
  line_no      smallint not null,
  kind         text not null check (kind in ('product','gift','delivery')),
  raw          text not null check (length(raw) between 1 and 200),
  key          text not null,
  qty_read     numeric(8,2),
  qty          numeric(8,2) check (qty > 0 and qty <= 9999),
  product_id   bigint references public.products(id),
  size         text,
  status       text not null check (status in ('matched','suggested','unknown','missing')),
  how          text check (how in ('alias','near','exact','staff')),
  options      jsonb not null default '[]',
  updated_by   uuid references public.profiles(id),
  updated_at   timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  unique (shipment_id, line_no),
  check (product_id is null or status = 'matched')
);
create index shipment_items_product on public.shipment_items (product_id, created_at) where product_id is not null;
create index shipment_items_key on public.shipment_items (key);
create index shipment_items_open on public.shipment_items (created_at desc) where kind = 'product' and status <> 'matched';

alter table public.product_aliases enable row level security;
alter table public.product_alias_log enable row level security;
alter table public.shipment_items enable row level security;
revoke all on public.product_aliases, public.product_alias_log, public.shipment_items from anon, authenticated;
grant select on public.product_aliases, public.product_alias_log, public.shipment_items to authenticated;
create policy "aliases: read" on public.product_aliases for select to authenticated using ((select is_warehouse()) or (select can_manage_tasks()));
create policy "alias log: manager" on public.product_alias_log for select to authenticated using ((select is_manager()));
create policy "ship items: read" on public.shipment_items for select to authenticated
  using ((select is_warehouse()) or (select can_manage_tasks()) or exists (select 1 from public.shipments s where s.id = shipment_id and s.created_by = (select auth.uid())));

-- סתירה בין השם בחשבונית לבין המוצר: species / brand / medical / weight, או null. שומר סף בשרת, גם אם האפליקציה טועה.
create or replace function public.item_conflict(p_raw text, p_product bigint, p_size text) returns text
language plpgsql stable set search_path = public as $$
declare pr products; a text; b text; sa text; sb text; ca text[]; cb text[]; ma numeric; mb numeric; ua text; ub text; m text[];
  codes constant text := '(?:^| )([ickzwjlrtushdyga]d|w[a-z]|biome)(?= |$)';
  units constant text := '(\d+(?:\.\d+)?) ?(קילוגרמ|קילוגר|קילו|קג|קי|kg|גרמ|גר|gr|g|ליטר|l|מייל|מיל|מל|ml)(?= |$)';
  rev constant text := '(?:^| )(קילוגרמ|קילוגר|קילו|קג|קי|kg|גרמ|גר|gr|g|ליטר|l|מייל|מיל|מל|ml) (\d+(?:\.\d+)?)(?= |$)';
  bra text[]; brb text[];
begin
  select * into pr from products where id = p_product;
  if pr.id is null then return 'missing'; end if;
  a := item_norm(p_raw); b := item_norm(pr.name);
  -- סוג החיה
  sa := case when a ~ '(^| )(ל?חתול(ימ)?|חתולה|ח|cat|ל?חתלתולימ|חתלתול|קיטנ)( |$)' then 'c' else '' end || case when a ~ '(^| )(ל?כלבימ?|ל?כלב|כ|dog)( |$)' then 'd' else '' end;
  sb := case when b ~ '(^| )(ל?חתול(ימ)?|חתולה|ח|cat|ל?חתלתולימ|חתלתול|קיטנ)( |$)' then 'c' else '' end || case when b ~ '(^| )(ל?כלבימ?|ל?כלב|כ|dog)( |$)' then 'd' else '' end;
  if (sa = 'c' and sb = 'd') or (sa = 'd' and sb = 'c') then return 'species'; end if;
  -- מותג: רק כשמופיע בחשבונית מותג מוכר
  a := replace(replace(replace(replace(a, 'monge', 'מונג'), 'match', 'מאצ'), 'bon appetit', 'בונ אפטיט'), 'natura', 'נאטורה');
  b := replace(replace(replace(replace(b, 'monge', 'מונג'), 'match', 'מאצ'), 'bon appetit', 'בונ אפטיט'), 'natura', 'נאטורה') || ' ' || item_norm(pr.brand);
  a := replace(replace(a, 'בונאסיבו', 'בונסיבו'), 'קארנילב', 'קרנילאב'); b := replace(replace(b, 'בונאסיבו', 'בונסיבו'), 'קארנילב', 'קרנילאב');
  with br as (select distinct replace(replace(split_part(item_norm(brand), ' ', 1), 'בונאסיבו', 'בונסיבו'), 'קארנילב', 'קרנילאב') w from (select distinct brand from products where brand is not null) d)
  select array_agg(w) filter (where ' ' || a || ' ' like '% ' || w || ' %'), array_agg(w) filter (where ' ' || b || ' ' like '% ' || w || ' %') into bra, brb
    from br where w <> '' and w not in ('נטורל','בוסטר','פרופשונל','סולו','nw','veg','belif','ארה','קומפני');
  if bra is not null and brb is not null and not bra && brb then return 'brand'; end if;
  -- מזון רפואי
  select array_agg(x[1] order by x[1]) into ca from regexp_matches(a, codes, 'g') x;
  select array_agg(x[1] order by x[1]) into cb from regexp_matches(item_norm(pr.name), codes, 'g') x;
  if (a ~ '(^| )רפואי( |$)' or (ca is not null and a ~ 'הילס')) <> (b ~ '(^| )רפואי( |$)' and (coalesce(pr.category, '') ~ 'מזון רפואי' or cb is not null)) then return 'medical'; end if;
  if ca is not null and cb is not null and ca <> cb then return 'medical'; end if;
  -- משקל / נפח
  m := regexp_match(a, units); if m is not null then ma := m[1]::numeric; ua := m[2]; else m := regexp_match(a, rev); if m is not null then ma := m[2]::numeric; ua := m[1]; end if; end if;
  if p_size ~ '^\d+(\.\d+)?$' and pr.unit in ('kg','g','l') then mb := p_size::numeric; ub := pr.unit;
  else m := coalesce(regexp_match(item_norm(p_size), units), regexp_match(item_norm(pr.name), units)); if m is not null then mb := m[1]::numeric; ub := m[2]; end if; end if;
  if ma is not null and mb is not null then
    ua := case when ua ~ '^(קי|קג|kg)' then 'kg' when ua ~ '^(גר|g)' then 'g' when ua in ('ליטר','l') then 'l' when ma < 20 then '?' else 'ml' end;
    ub := case when ub ~ '^(קי|קג|kg)' then 'kg' when ub ~ '^(גר|g)' then 'g' when ub in ('ליטר','l') then 'l' when mb < 20 then '?' else 'ml' end;
    if ua in ('g','ml') then ma := ma / 1000; end if; if ub in ('g','ml') then mb := mb / 1000; end if;
    ua := case ua when 'g' then 'kg' when 'ml' then 'l' else ua end; ub := case ub when 'g' then 'kg' when 'ml' then 'l' else ub end;
    if (ua <> ub and ua <> '?' and ub <> '?') or abs(ma - mb) > 0.01 * greatest(ma, mb) then return 'weight'; end if;
  end if;
  return null;
end $$;

create or replace function public.item_label(p_product bigint, p_size text) returns text
language sql stable set search_path = public as $$ select name || case when p_size is null then '' else ' · ' || p_size end from products where id = p_product $$;
create or replace function public.item_size_ok(p_product bigint, p_size text) returns boolean
language sql stable set search_path = public as $$ select exists (select 1 from products where id = p_product and active and case when cardinality(sizes) = 0 then p_size is null else p_size is null or p_size = any (sizes) end) $$;

-- שמירת השורות שנקראו, פעם אחת למשלוח. הזיהוי שהאפליקציה מציעה נבדק שוב בשרת; בסתירה הוא יורד ל"לא זוהה".
create or replace function public.items_save(p_shipment bigint, p_items jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare s shipments; it jsonb; n int := 0; al product_aliases; k text; kd text; st text; hw text; pid bigint; sz text; q numeric; op jsonb;
begin
  select * into s from shipments where id = p_shipment for update;
  if s.id is null or not (s.created_by = auth.uid() or is_warehouse()) or not exists (select 1 from profiles where id = auth.uid() and active) then raise exception 'אין הרשאה'; end if;
  if s.status = 'ready' then raise exception 'המשלוח נעול'; end if;
  if exists (select 1 from shipment_items where shipment_id = s.id) then return 0; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 60 then raise exception 'רשימה לא תקינה'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    k := item_key(left(it->>'raw', 200)); if k = '' then continue; end if;
    kd := case when it->>'raw' ~ 'מתנה' then 'gift' when it->>'raw' ~ '^\s*משלוח' then 'delivery' else 'product' end;
    q := case when it->>'qty' ~ '^\d{1,4}(\.\d{1,2})?$' then nullif((it->>'qty')::numeric, 0) end;
    pid := null; sz := null; hw := null; st := 'matched';
    op := case when jsonb_typeof(it->'options') = 'array' and jsonb_array_length(it->'options') <= 3 then it->'options' else '[]' end;
    if kd = 'product' then
      select * into al from product_aliases where key = k;
      if found then st := case al.state when 'approved' then 'matched' else 'missing' end; pid := al.product_id; sz := al.size; hw := 'alias';
      elsif it->>'how' in ('exact','near') and item_size_ok((it->>'product_id')::bigint, it->>'size') and item_conflict(it->>'raw', (it->>'product_id')::bigint, it->>'size') is null
        then pid := (it->>'product_id')::bigint; sz := it->>'size'; hw := it->>'how';
      else st := case when jsonb_array_length(op) > 0 then 'suggested' else 'unknown' end; end if;
    end if;
    n := n + 1;
    insert into shipment_items (shipment_id, line_no, kind, raw, key, qty_read, qty, product_id, size, status, how, options, updated_by)
      values (s.id, n, kd, trim(left(it->>'raw', 200)), k, q, q, pid, sz, st, hw, op, auth.uid());
  end loop;
  return n;
end $$;

-- שינוי התאמה במקום אחד: בודק סתירה, רושם ביומן ומעדכן את כל השורות עם אותו שם.
-- p_state: approved / missing / remove. p_force: מנהל בלבד, כשהקטלוג עצמו שגוי; נרשם ביומן.
create or replace function public.alias_apply(p_raw text, p_product bigint, p_size text, p_state text, p_source text, p_force boolean, p_note text) returns text
language plpgsql security definer set search_path = public as $$
declare k text := item_key(p_raw); o product_aliases; cf text; n int; act text;
begin
  if k = '' or k ~ 'מתנה' then raise exception 'שם לא תקין'; end if;
  perform pg_advisory_xact_lock(hashtext(k));
  select * into o from product_aliases where key = k;
  if p_state = 'approved' then
    if not item_size_ok(p_product, p_size) then raise exception 'המוצר או הגודל לא קיימים בקטלוג'; end if;
    if p_size is null and exists (select 1 from products where id = p_product and cardinality(sizes) > 1) then raise exception 'צריך לבחור גודל'; end if;
    cf := item_conflict(p_raw, p_product, p_size);
    if cf is not null and not (p_force and is_manager()) then
      raise exception '%', case cf when 'species' then 'סתירה בסוג החיה: בחשבונית כתוב משהו אחר' when 'brand' then 'סתירה במותג: בחשבונית כתוב מותג אחר' when 'medical' then 'סתירה במזון רפואי: הסוג לא תואם לחשבונית' else 'סתירה במשקל: הגודל לא תואם לחשבונית' end using errcode = 'PT409';
    end if;
  end if;
  act := case when p_state = 'remove' then 'remove' when p_state = 'missing' then 'missing' when p_source = 'import' then 'import' when o.product_id is not null then 'change' else 'approve' end;
  if p_state = 'remove' then delete from product_aliases where key = k;
  else
    insert into product_aliases (key, raw, product_id, size, state, source, created_by, updated_by)
      values (k, trim(left(p_raw, 200)), case when p_state = 'approved' then p_product end, case when p_state = 'approved' then p_size end, p_state, p_source, auth.uid(), auth.uid())
    on conflict (key) do update set product_id = excluded.product_id, size = excluded.size, state = excluded.state, source = excluded.source, updated_by = auth.uid(), updated_at = now();
  end if;
  update shipment_items set product_id = case when p_state = 'approved' then p_product end, size = case when p_state = 'approved' then p_size end,
      status = case p_state when 'approved' then 'matched' when 'missing' then 'missing' else 'unknown' end, how = case when p_state = 'remove' then null else 'staff' end, updated_by = auth.uid(), updated_at = now()
    where key = k and kind = 'product' and (product_id, size, status) is distinct from (case when p_state = 'approved' then p_product end, case when p_state = 'approved' then p_size end, case p_state when 'approved' then 'matched' when 'missing' then 'missing' else 'unknown' end);
  get diagnostics n = row_count;
  insert into product_alias_log (key, raw, action, old_product, new_product, forced, note, lines, actor)
    values (k, trim(left(p_raw, 200)), act, case when o.state = 'missing' then 'חסר בקטלוג' else item_label(o.product_id, o.size) end, case when p_state = 'approved' then item_label(p_product, p_size) when p_state = 'missing' then 'חסר בקטלוג' end, cf, left(p_note, 300), n, auth.uid());
  return act;
end $$;

-- בחירה של עובד מתוך משלוח. מותר למי שמטפל במשלוחים. התאמה שמישהו אחר כבר אישר – רק מנהל משנה.
create or replace function public.item_resolve(p_item bigint, p_product bigint default null, p_size text default null, p_force boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare i shipment_items; s shipments; o product_aliases;
begin
  select * into i from shipment_items where id = p_item for update;
  select * into s from shipments where id = i.shipment_id;
  if i.id is null or not exists (select 1 from profiles where id = auth.uid() and active) or not (is_warehouse() or can_manage_tasks()) then raise exception 'אין הרשאה'; end if;
  if i.kind <> 'product' then raise exception 'זו לא שורת מוצר'; end if;
  if not is_manager() then
    if s.status = 'ready' then raise exception 'המשלוח נעול. מנהל יכול לתקן במסך זיהוי מוצרים'; end if;
    select * into o from product_aliases where key = i.key;
    if (o.state = 'approved' and o.updated_by is distinct from auth.uid()) or (o.id is null and i.status = 'matched') then raise exception 'ההתאמה הזו כבר נקבעה. רק מנהל יכול לשנות אותה'; end if;
  end if;
  return alias_apply(i.raw, p_product, p_size, case when p_product is null then 'missing' else 'approved' end, case when is_manager() then 'manager' else 'staff' end, p_force, null);
end $$;

-- תיקון כמות שנקראה לא נכון. לא קשור למספר החבילות.
create or replace function public.item_qty(p_item bigint, p_qty numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (is_warehouse() or can_manage_tasks()) or not exists (select 1 from profiles where id = auth.uid() and active) then raise exception 'אין הרשאה'; end if;
  if p_qty is null or p_qty <= 0 or p_qty > 9999 then raise exception 'כמות לא תקינה'; end if;
  update shipment_items i set qty = p_qty, updated_by = auth.uid(), updated_at = now() from shipments s where i.id = p_item and s.id = i.shipment_id and s.status <> 'ready';
  if not found then raise exception 'המשלוח נעול'; end if;
end $$;

-- מנהל: תיקון, מחיקה או סימון כחסר
create or replace function public.alias_set(p_raw text, p_product bigint default null, p_size text default null, p_state text default 'approved', p_force boolean default false, p_note text default null) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not is_manager() then raise exception 'רק מנהל יכול לתקן התאמות'; end if;
  if p_state not in ('approved','missing','remove') then raise exception 'פעולה לא מוכרת'; end if;
  return alias_apply(p_raw, p_product, p_size, p_state, 'manager', p_force, p_note);
end $$;

-- ייבוא רשימת מוצרים מהקופה. שם שכבר נלמד לא נדרס; שורה עם סתירה נדחית ולא עוצרת את השאר.
create or replace function public.aliases_import(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb; ok int := 0; sk int := 0; bad int := 0;
begin
  if not is_manager() then raise exception 'רק מנהל יכול לייבא'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then raise exception 'עד 500 שורות בכל פעם'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    if exists (select 1 from product_aliases where key = item_key(r->>'raw')) then sk := sk + 1; continue; end if;
    begin perform alias_apply(r->>'raw', (r->>'product_id')::bigint, r->>'size', 'approved', 'import', false, null); ok := ok + 1;
    exception when others then bad := bad + 1; end;
  end loop;
  return jsonb_build_object('added', ok, 'existing', sk, 'rejected', bad);
end $$;

revoke execute on function public.item_norm(text), public.item_key(text), public.item_conflict(text, bigint, text), public.item_label(bigint, text), public.item_size_ok(bigint, text), public.items_save(bigint, jsonb),
  public.alias_apply(text, bigint, text, text, text, boolean, text), public.item_resolve(bigint, bigint, text, boolean), public.item_qty(bigint, numeric), public.alias_set(text, bigint, text, text, boolean, text), public.aliases_import(jsonb) from public, anon, authenticated;
grant execute on function public.items_save(bigint, jsonb), public.item_resolve(bigint, bigint, text, boolean), public.item_qty(bigint, numeric), public.alias_set(text, bigint, text, text, boolean, text), public.aliases_import(jsonb) to authenticated;
do $$ begin alter publication supabase_realtime add table public.shipment_items; exception when duplicate_object then null; end $$;
