-- כל פעולות הכתיבה הרגישות. כל פונקציה בודקת בעצמה חברות, תפקיד ובעלות.
create function private.uid() returns uuid language plpgsql stable set search_path = '' as $$
declare u uuid := (select auth.uid());
begin
  if u is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  return u;
end $$;

create function private.need_manager(p_gym uuid) returns void language plpgsql stable set search_path = '' as $$
begin
  if not private.is_manager(p_gym) then raise exception 'forbidden' using errcode = '42501'; end if;
end $$;

create function private.need_owner(p_gym uuid) returns void language plpgsql stable set search_path = '' as $$
begin
  if private.role_in(p_gym) is distinct from 'owner' then raise exception 'forbidden' using errcode = '42501'; end if;
end $$;

-- ───────────── הרשמה: רק עם הזמנה תקפה או קוד הקמה ─────────────
-- מריצים בעורך ה-SQL בלבד:  select private.new_setup_code();
create function private.new_setup_code() returns text language plpgsql security definer set search_path = '' as $$
declare c text := replace(gen_random_uuid()::text, '-', '');
begin
  insert into private.setup_codes (code_hash, expires_at) values (private.hash(c), now() + interval '2 days');
  return c;
end $$;

create function private.use_invitation(p_token text, p_user uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i public.invitations;
begin
  -- עדכון אטומי: שתי הצטרפויות במקביל עם אותו קישור – רק אחת מצליחה
  update public.invitations set used_at = now(), used_by = p_user
  where token_hash = private.hash(p_token) and used_at is null and revoked_at is null and expires_at > now()
  returning * into i;
  if i.id is null then raise exception 'invite_invalid' using errcode = 'P0001'; end if;
  insert into public.memberships (gym_id, user_id, role) values (i.gym_id, p_user, i.role)
  on conflict do nothing;
  if not found then raise exception 'already_member' using errcode = 'P0001'; end if;
  insert into private.audit_log (gym_id, actor_id, event, entity_id) values (i.gym_id, p_user, 'invite_accepted', i.id);
  return i.gym_id;
end $$;

create function private.guard_signup() returns trigger language plpgsql security definer set search_path = '' as $$
declare c text := new.raw_user_meta_data ->> 'join_code';
begin
  if c is null or not (
    exists (select 1 from public.invitations where token_hash = private.hash(c)
      and used_at is null and revoked_at is null and expires_at > now())
    or exists (select 1 from private.setup_codes where code_hash = private.hash(c)
      and claimed_by is null and expires_at > now())
  ) then raise exception 'signup_requires_invitation' using errcode = '42501'; end if;
  return new;
end $$;
create trigger guard_signup before insert on auth.users for each row execute function private.guard_signup();

create function private.after_signup() returns trigger language plpgsql security definer set search_path = '' as $$
declare c text := new.raw_user_meta_data ->> 'join_code';
begin
  insert into public.profiles (user_id, display_name)
  values (new.id, coalesce(nullif(left(btrim(new.raw_user_meta_data ->> 'display_name'), 60), ''), 'מתאמן/ת'));
  update private.setup_codes set claimed_by = new.id
  where code_hash = private.hash(c) and claimed_by is null and expires_at > now();
  if not found then perform private.use_invitation(c, new.id); end if;
  return new;
end $$;
create trigger after_signup after insert on auth.users for each row execute function private.after_signup();

create function public.accept_invitation(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
begin return private.use_invitation(p_token, private.uid()); end $$;

create function public.can_create_gym() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.setup_codes where claimed_by = (select auth.uid()) and used_at is null)
$$;

create function public.create_gym(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.uid(); g uuid;
begin
  update private.setup_codes set used_at = now() where claimed_by = u and used_at is null;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.gyms (name, owner_id) values (btrim(p_name), u) returning id into g;
  insert into public.memberships (gym_id, user_id, role) values (g, u, 'owner');
  perform private.audit(g, 'gym_created', g);
  return g;
end $$;

create function public.confirm_adult() returns void
language sql security definer set search_path = '' as $$
  update public.profiles set adult_confirmed_at = coalesce(adult_confirmed_at, now()) where user_id = private.uid()
$$;

create function public.update_gym(p_gym uuid, p_name text, p_accent text, p_cover_key text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_owner(p_gym);
  if p_cover_key is not null and private.media_gym(p_cover_key) is distinct from p_gym then
    raise exception 'bad_media' using errcode = '22023'; end if;
  update public.gyms set name = btrim(p_name), accent = p_accent, cover_key = p_cover_key where id = p_gym;
  perform private.audit(p_gym, 'gym_updated', p_gym);
end $$;

-- ───────────── הזמנות וחברים (בעל החדר בלבד) ─────────────
create function public.create_invitation(p_gym uuid, p_role text, p_label text, p_days int) returns text
language plpgsql security definer set search_path = '' as $$
declare t text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); i uuid;
begin
  perform private.need_owner(p_gym);
  if p_days not between 1 and 30 then raise exception 'bad_input' using errcode = '22023'; end if;
  insert into public.invitations (gym_id, token_hash, label, role, expires_at, invited_by)
  values (p_gym, private.hash(t), nullif(left(btrim(p_label), 60), ''), p_role, now() + make_interval(days => p_days), private.uid())
  returning id into i;
  perform private.audit(p_gym, 'invite_created', i, jsonb_build_object('role', p_role));
  return t;   -- מוחזר פעם אחת בלבד; במסד נשמר רק hash
end $$;

create function public.revoke_invitation(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare g uuid;
begin
  select gym_id into g from public.invitations where id = p_id;
  perform private.need_owner(g);
  update public.invitations set revoked_at = now() where id = p_id and used_at is null;
  perform private.audit(g, 'invite_revoked', p_id);
end $$;

create function public.set_member(p_gym uuid, p_user uuid, p_role text, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_owner(p_gym);
  if p_role not in ('manager', 'member') then raise exception 'bad_input' using errcode = '22023'; end if;
  update public.memberships set role = p_role, status = p_status
  where gym_id = p_gym and user_id = p_user and role <> 'owner';
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  -- מי שיורד מתפקיד או מושהה מאבד גם את הגישה שמתאמנים נתנו לו
  if p_role = 'member' or p_status <> 'active' then
    update public.trainer_assignments set revoked_at = now()
    where gym_id = p_gym and trainer_id = p_user and revoked_at is null;
  end if;
  perform private.audit(p_gym, 'member_changed', p_user, jsonb_build_object('role', p_role, 'status', p_status));
end $$;

-- המתאמן נותן/מבטל גישה למאמן. רשימה ריקה = ביטול.
create function public.set_trainer_access(p_gym uuid, p_trainer uuid, p_scopes text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.uid();
begin
  if private.role_in(p_gym) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.trainer_assignments set revoked_at = now()
  where gym_id = p_gym and member_id = u and trainer_id = p_trainer and revoked_at is null;
  if cardinality(p_scopes) > 0 then
    if not exists (select 1 from public.memberships where gym_id = p_gym and user_id = p_trainer
      and role in ('owner', 'manager') and status = 'active') then
      raise exception 'not_trainer' using errcode = '22023'; end if;
    insert into public.trainer_assignments (gym_id, member_id, trainer_id, scopes) values (p_gym, u, p_trainer, p_scopes);
  end if;
  perform private.audit(p_gym, 'trainer_access', p_trainer, jsonb_build_object('scopes', p_scopes));
end $$;

-- ───────────── ציוד ─────────────
create function public.save_equipment(p_gym uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare e uuid := (p ->> 'id')::uuid;
begin
  perform private.need_manager(p_gym);
  if e is not null and exists (select 1 from public.equipment where id = e) then
    update public.equipment set name = btrim(p ->> 'name'), category = p ->> 'category', zone = nullif(btrim(p ->> 'zone'), ''),
      specs = nullif(btrim(p ->> 'specs'), '') where id = e and gym_id = p_gym;
    if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  else
    insert into public.equipment (id, gym_id, name, category, zone, specs)
    values (coalesce(e, gen_random_uuid()), p_gym, btrim(p ->> 'name'), p ->> 'category', nullif(btrim(p ->> 'zone'), ''), nullif(btrim(p ->> 'specs'), ''))
    returning id into e;
  end if;
  perform private.audit(p_gym, 'equipment_saved', e);
  return e;
end $$;

create function public.set_equipment_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare g uuid;
begin
  select gym_id into g from public.equipment where id = p_id;
  perform private.need_manager(g);
  update public.equipment set status = p_status,
    approved_by = case when status = 'draft' and p_status = 'available' then private.uid() else approved_by end,
    approved_at = case when status = 'draft' and p_status = 'available' then now() else approved_at end
  where id = p_id;
  perform private.audit(g, 'equipment_status', p_id, jsonb_build_object('status', p_status));
end $$;

-- כל חבר יכול לדווח שמכשיר לא זמין; הדיווח רק מעביר לתחזוקה מכשיר פעיל, ורק מנהל מחזיר
create function public.report_equipment(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare g uuid;
begin
  select gym_id into g from public.equipment where id = p_id;
  if private.role_in(g) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.equipment set status = 'maintenance' where id = p_id and status = 'available';
  perform private.audit(g, 'equipment_reported', p_id);
end $$;

create function public.add_equipment_media(p_equipment uuid, p_key text, p_thumb text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare g uuid; m uuid;
begin
  select gym_id into g from public.equipment where id = p_equipment;
  perform private.need_manager(g);
  if private.media_gym(p_key) is distinct from g or private.media_gym(p_thumb) is distinct from g
    or (select count(*) from storage.objects where bucket_id = 'gym-media' and name in (p_key, p_thumb)) <> 2 then
    raise exception 'bad_media' using errcode = '22023'; end if;
  insert into public.equipment_media (gym_id, equipment_id, object_key, thumb_key, sort_order)
  values (g, p_equipment, p_key, p_thumb, (select count(*) from public.equipment_media where equipment_id = p_equipment))
  returning id into m;
  return m;
end $$;

create function public.remove_equipment_media(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare g uuid;
begin
  select gym_id into g from public.equipment_media where id = p_id;
  perform private.need_manager(g);
  delete from public.equipment_media where id = p_id;
end $$;

-- ───────────── תרגילים: כל עריכת תוכן יוצרת גרסה חדשה שממתינה לאישור ─────────────
create function private.texts(p jsonb, p_max int) returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(left(btrim(x), 400) order by n) filter (where btrim(x) <> ''), '{}')
  from (select x, n from jsonb_array_elements_text(coalesce(p, '[]')) with ordinality t(x, n) limit p_max) q
$$;

create function public.save_exercise(p_gym uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare x uuid := (p ->> 'id')::uuid; n int;
begin
  perform private.need_manager(p_gym);
  if x is not null and exists (select 1 from public.exercises where id = x) then
    update public.exercises set name = btrim(p ->> 'name'), name_en = nullif(btrim(p ->> 'name_en'), ''),
      aliases = private.texts(p -> 'aliases', 20), bodyweight = coalesce((p ->> 'bodyweight')::boolean, false)
    where id = x and gym_id = p_gym;
    if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  else
    insert into public.exercises (id, gym_id, name, name_en, aliases, metric, bodyweight)
    values (coalesce(x, gen_random_uuid()), p_gym, btrim(p ->> 'name'), nullif(btrim(p ->> 'name_en'), ''), private.texts(p -> 'aliases', 20),
      p ->> 'metric', coalesce((p ->> 'bodyweight')::boolean, false)) returning id into x;
  end if;
  perform 1 from public.exercises where id = x for update;
  update public.exercise_revisions set status = 'archived' where exercise_id = x and status = 'pending';
  select coalesce(max(revision), 0) + 1 into n from public.exercise_revisions where exercise_id = x;
  insert into public.exercise_revisions (gym_id, exercise_id, revision, instructions, mistakes, safety, primary_muscles, secondary_muscles, level, source)
  values (p_gym, x, n, private.texts(p -> 'instructions', 8), private.texts(p -> 'mistakes', 8), private.texts(p -> 'safety', 6),
    private.texts(p -> 'primary_muscles', 6), private.texts(p -> 'secondary_muscles', 8), coalesce(p ->> 'level', 'new'), coalesce(p ->> 'source', 'manual'));
  delete from public.exercise_equipment where exercise_id = x;
  insert into public.exercise_equipment (gym_id, exercise_id, equipment_id)
  select p_gym, x, e.id from public.equipment e
  where e.gym_id = p_gym and e.id::text in (select jsonb_array_elements_text(coalesce(p -> 'equipment_ids', '[]')));
  perform private.audit(p_gym, 'exercise_saved', x, jsonb_build_object('revision', n));
  return x;
end $$;

create function public.review_exercise(p_revision uuid, p_approve boolean, p_approver text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.exercise_revisions;
begin
  select * into r from public.exercise_revisions where id = p_revision for update;
  perform private.need_manager(r.gym_id);
  if r.status <> 'pending' then raise exception 'not_pending' using errcode = 'P0001'; end if;
  if p_approve then
    if nullif(btrim(p_approver), '') is null or cardinality(r.instructions) = 0 or cardinality(r.primary_muscles) = 0 then
      raise exception 'incomplete' using errcode = '22023'; end if;
    update public.exercise_revisions set status = 'archived' where exercise_id = r.exercise_id and status = 'approved';
    update public.exercise_revisions set status = 'approved', approved_by = private.uid(),
      approver_name = left(btrim(p_approver), 80), approved_at = now() where id = p_revision;
    update public.exercises set active_revision_id = p_revision, archived_at = null where id = r.exercise_id;
  else
    update public.exercise_revisions set status = 'archived' where id = p_revision;
  end if;
  perform private.audit(r.gym_id, case when p_approve then 'exercise_approved' else 'exercise_rejected' end, p_revision);
end $$;

create function public.archive_exercise(p_id uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare g uuid;
begin
  select gym_id into g from public.exercises where id = p_id;
  perform private.need_manager(g);
  update public.exercises set archived_at = case when p_archived then now() end where id = p_id;
  perform private.audit(g, 'exercise_archived', p_id, jsonb_build_object('archived', p_archived));
end $$;

-- ───────────── תוכניות: כל שמירה = גרסה חדשה ─────────────
create function public.save_program(p_gym uuid, p_member uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.uid(); own boolean := p_member = u; prog uuid; v uuid; n int; d jsonb; it jsonb; di uuid;
  dn int := 0; k int; rev uuid; eq uuid; bw boolean; m text;
begin
  if private.role_in(p_gym) is null or not (own or private.has_grant(p_gym, p_member, 'programs')) then
    raise exception 'forbidden' using errcode = '42501'; end if;
  if jsonb_array_length(p -> 'days') not between 1 and 7 then raise exception 'bad_input' using errcode = '22023'; end if;

  insert into public.programs (gym_id, member_id) values (p_gym, p_member) on conflict (gym_id, member_id) do nothing;
  select id into prog from public.programs where gym_id = p_gym and member_id = p_member for update;
  select coalesce(max(version), 0) + 1 into n from public.program_versions where program_id = prog;
  update public.program_versions set status = 'superseded'
  where program_id = prog and (status = 'pending' and not own or status = 'active' and own);
  insert into public.program_versions (program_id, version, title, goal, source, status, created_by)
  values (prog, n, btrim(p ->> 'title'), p ->> 'goal', case when own then 'manual' else 'trainer' end,
    case when own then 'active' else 'pending' end, u) returning id into v;

  for d in select * from jsonb_array_elements(p -> 'days') loop
    if jsonb_array_length(d -> 'items') not between 1 and 20 then raise exception 'bad_input' using errcode = '22023'; end if;
    insert into public.program_days (version_id, weekday, name, sort_order)
    values (v, (d ->> 'weekday')::int, btrim(d ->> 'name'), dn) returning id into di;
    dn := dn + 1; k := 0;
    for it in select * from jsonb_array_elements(d -> 'items') loop
      -- רק תרגיל מאושר ופעיל, ורק ציוד זמין ששויך אליו
      select x.active_revision_id, x.bodyweight, x.metric into rev, bw, m from public.exercises x
      where x.id = (it ->> 'exercise_id')::uuid and x.gym_id = p_gym and x.archived_at is null and x.active_revision_id is not null;
      if rev is null then raise exception 'exercise_not_approved' using errcode = '22023'; end if;
      eq := (it ->> 'equipment_id')::uuid;
      if eq is null and not bw then raise exception 'equipment_required' using errcode = '22023'; end if;
      if eq is not null and not exists (select 1 from public.equipment e join public.exercise_equipment l on l.equipment_id = e.id
        where e.id = eq and e.gym_id = p_gym and e.status = 'available' and l.exercise_id = (it ->> 'exercise_id')::uuid) then
        raise exception 'equipment_unavailable' using errcode = '22023'; end if;
      insert into public.planned_items (day_id, exercise_revision_id, equipment_id, sets, rep_min, rep_max, seconds, rest_seconds, notes, sort_order)
      values (di, rev, eq, (it ->> 'sets')::int, case when m <> 'time' then (it ->> 'rep_min')::int end, case when m <> 'time' then (it ->> 'rep_max')::int end,
        case when m = 'time' then (it ->> 'seconds')::int end, (it ->> 'rest_seconds')::int, nullif(btrim(it ->> 'notes'), ''), k);
      k := k + 1;
    end loop;
  end loop;
  if own then update public.programs set active_version_id = v where id = prog; end if;
  perform private.audit(p_gym, 'program_saved', v, jsonb_build_object('own', own));
  return v;
end $$;

create function public.respond_program(p_version uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare pr public.programs; s text;
begin
  select p.* into pr from public.programs p join public.program_versions v on v.program_id = p.id where v.id = p_version for update of p;
  if pr.member_id is distinct from private.uid() or private.role_in(pr.gym_id) is null then
    raise exception 'forbidden' using errcode = '42501'; end if;
  select status into s from public.program_versions where id = p_version;
  if s <> 'pending' then raise exception 'not_pending' using errcode = 'P0001'; end if;
  if p_accept then
    update public.program_versions set status = 'superseded' where program_id = pr.id and status = 'active';
    update public.program_versions set status = 'active' where id = p_version;
    update public.programs set active_version_id = p_version where id = pr.id;
  else
    update public.program_versions set status = 'rejected' where id = p_version;
  end if;
end $$;

-- ───────────── אימון חי ─────────────
-- מקבל תור פעולות מהטלפון. כל פעולה עם מזהה ייחודי: שליחה חוזרת מחזירה את אותה תוצאה ולא מכפילה.
-- סט נושא base_rev; אם בשרת כבר יש גרסה אחרת – לא דורסים, מחזירים conflict עם מה ששמור.
create function private.apply_workout(p_gym uuid, u uuid, s_id uuid, m jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.workout_sessions; t text := m ->> 'type'; it jsonb; st jsonb; o uuid; cur public.workout_sets; nw public.workout_sets; i public.workout_items; pl jsonb;
begin
  select * into s from public.workout_sessions where id = s_id for update;
  if s.id is not null and (s.member_id <> u or s.gym_id <> p_gym) then raise exception 'forbidden' using errcode = '42501'; end if;

  if t = 'start' then
    if s.id is not null then return '{"status":"ok"}'; end if;
    perform pg_advisory_xact_lock(hashtextextended(p_gym::text || u::text, 0));
    select id into o from public.workout_sessions where gym_id = p_gym and member_id = u and state = 'in_progress';
    if o is not null then return jsonb_build_object('status', 'open_elsewhere', 'session_id', o); end if;
    insert into public.workout_sessions (id, gym_id, member_id, day_id, title, started_at)
    values (s_id, p_gym, u, (select d.id from public.program_days d join public.program_versions v on v.id = d.version_id
        join public.programs p on p.id = v.program_id where d.id = (m ->> 'day_id')::uuid and p.member_id = u and p.gym_id = p_gym),
      m ->> 'title', least((m ->> 'at')::timestamptz, now()));
    return '{"status":"ok"}';
  end if;
  if s.id is null then return '{"status":"missing"}'; end if;

  if t = 'item' then
    it := m -> 'item';
    select w.* into i from public.workout_items w where w.id = (it ->> 'id')::uuid;
    if i.id is not null then
      if i.session_id <> s_id then raise exception 'forbidden' using errcode = '42501'; end if;
      if s.state <> 'in_progress' then return '{"status":"closed"}'; end if;
      update public.workout_items set state = it ->> 'state' where id = i.id;
    else
      if s.state <> 'in_progress' then return '{"status":"closed"}'; end if;
      if not exists (select 1 from public.exercise_revisions r where r.id = (it ->> 'exercise_revision_id')::uuid
          and r.gym_id = p_gym and r.approved_at is not null)
        or (it ->> 'equipment_id' is not null and not exists (select 1 from public.equipment e
          where e.id = (it ->> 'equipment_id')::uuid and e.gym_id = p_gym and e.status <> 'draft')) then
        raise exception 'bad_item' using errcode = '22023'; end if;
      -- צילום המצב נלקח מהתכנון שבשרת, לא ממה שהטלפון טוען
      select to_jsonb(x) - 'day_id' into pl from public.planned_items x where x.id = (it ->> 'planned_item_id')::uuid and x.day_id = s.day_id;
      insert into public.workout_items (id, session_id, exercise_revision_id, equipment_id, planned, state, sort_order)
      values ((it ->> 'id')::uuid, s_id, (it ->> 'exercise_revision_id')::uuid, (it ->> 'equipment_id')::uuid, coalesce(pl, '{}'),
        coalesce(it ->> 'state', 'open'), (it ->> 'sort_order')::int);
    end if;
    return '{"status":"ok"}';
  end if;

  if t = 'set' then
    st := m -> 'set';
    if s.state = 'abandoned' then return '{"status":"closed"}'; end if;
    if not exists (select 1 from public.workout_items w where w.id = (st ->> 'item_id')::uuid and w.session_id = s_id) then
      return '{"status":"missing"}'; end if;
    select w.* into cur from public.workout_sets w where w.id = (st ->> 'id')::uuid for update;
    if cur.id is not null and cur.item_id <> (st ->> 'item_id')::uuid then raise exception 'forbidden' using errcode = '42501'; end if;
    if coalesce(cur.rev, 0) <> coalesce((m ->> 'base_rev')::int, 0) then
      return jsonb_build_object('status', 'conflict', 'set', to_jsonb(cur)); end if;
    insert into public.workout_sets as w (id, item_id, sort_order, weight, unit, reps, seconds, rpe, state, completed_at)
    values ((st ->> 'id')::uuid, (st ->> 'item_id')::uuid, (st ->> 'sort_order')::int, (st ->> 'weight')::numeric, coalesce(st ->> 'unit', 'kg'),
      (st ->> 'reps')::int, (st ->> 'seconds')::int, (st ->> 'rpe')::numeric, st ->> 'state',
      case when st ->> 'state' = 'completed' then least(coalesce((st ->> 'completed_at')::timestamptz, now()), now()) end)
    on conflict (id) do update set weight = excluded.weight, unit = excluded.unit, reps = excluded.reps, seconds = excluded.seconds,
      rpe = excluded.rpe, state = excluded.state, completed_at = excluded.completed_at, rev = w.rev + 1
    returning * into nw;
    if s.state = 'completed' and cur.id is not null then
      insert into public.set_corrections (set_id, before, after) values (nw.id, to_jsonb(cur), to_jsonb(nw)); end if;
    return jsonb_build_object('status', 'ok', 'rev', nw.rev);
  end if;

  if t = 'note' then
    update public.workout_sessions set note = nullif(btrim(left(m ->> 'note', 1000)), '') where id = s_id;
    return '{"status":"ok"}';
  end if;
  if t in ('finish', 'abandon') then
    if s.state <> 'in_progress' then return '{"status":"ok"}'; end if;
    update public.workout_sessions set state = case t when 'finish' then 'completed' else 'abandoned' end,
      ended_at = greatest(s.started_at, least((m ->> 'at')::timestamptz, now())) where id = s_id;
    return '{"status":"ok"}';
  end if;
  raise exception 'bad_input' using errcode = '22023';
end $$;

create function public.sync_workout(p_gym uuid, p_mutations jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.uid(); m jsonb; r jsonb; prev private.workout_mutations; out jsonb := '[]';
begin
  if private.role_in(p_gym) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if jsonb_array_length(p_mutations) > 200 then raise exception 'too_many' using errcode = '22023'; end if;
  for m in select * from jsonb_array_elements(p_mutations) loop
    perform pg_advisory_xact_lock(hashtextextended(m ->> 'id', 1));
    select * into prev from private.workout_mutations where id = (m ->> 'id')::uuid;
    if prev.id is not null then
      if prev.member_id <> u then raise exception 'forbidden' using errcode = '42501'; end if;
      r := prev.result;
    else
      r := private.apply_workout(p_gym, u, (m ->> 'session_id')::uuid, m);
      insert into private.workout_mutations (id, member_id, session_id, result) values ((m ->> 'id')::uuid, u, (m ->> 'session_id')::uuid, r);
    end if;
    out := out || jsonb_build_array(r || jsonb_build_object('id', m ->> 'id'));
  end loop;
  return out;
end $$;

-- ───────────── ניהול ונתונים אישיים ─────────────
-- מספרים תפעוליים בלבד, בלי נתון על אדם מסוים
create function public.admin_overview(p_gym uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_manager(p_gym);
  return jsonb_build_object(
    'members', (select count(*) from public.memberships where gym_id = p_gym and status = 'active'),
    'programs', (select count(*) from public.programs where gym_id = p_gym and active_version_id is not null),
    'workouts7', (select count(*) from public.workout_sessions where gym_id = p_gym and state = 'completed' and started_at > now() - interval '7 days'));
end $$;

create function private.version_json(p_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select to_jsonb(v) || jsonb_build_object('items', coalesce((
    select jsonb_agg(to_jsonb(i) || jsonb_build_object('day', d.name, 'weekday', d.weekday, 'exercise', x.name) order by d.sort_order, i.sort_order)
    from public.program_days d
    join public.planned_items i on i.day_id = d.id
    join public.exercise_revisions r on r.id = i.exercise_revision_id
    join public.exercises x on x.id = r.exercise_id
    where d.version_id = v.id), '[]'))
  from public.program_versions v where v.id = p_id
$$;

create function private.session_json(p_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select to_jsonb(s) || jsonb_build_object('sets', coalesce((
    select jsonb_agg(to_jsonb(w) || jsonb_build_object('exercise', x.name) order by i.sort_order, w.sort_order)
    from public.workout_items i
    join public.workout_sets w on w.item_id = i.id
    join public.exercise_revisions r on r.id = i.exercise_revision_id
    join public.exercises x on x.id = r.exercise_id
    where i.session_id = s.id), '[]'))
  from public.workout_sessions s where s.id = p_id
$$;

create function public.export_my_data() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := private.uid();
begin
  return jsonb_build_object('exported_at', now(),
    'profile', (select to_jsonb(p) from public.profiles p where p.user_id = u),
    'memberships', (select coalesce(jsonb_agg(m), '[]') from public.memberships m where m.user_id = u),
    'preferences', (select coalesce(jsonb_agg(m), '[]') from public.member_preferences m where m.user_id = u),
    'private', (select coalesce(jsonb_agg(m), '[]') from public.member_private_data m where m.user_id = u),
    'measurements', (select coalesce(jsonb_agg(m), '[]') from public.measurements m where m.user_id = u),
    'trainer_access', (select coalesce(jsonb_agg(m), '[]') from public.trainer_assignments m where m.member_id = u),
    'programs', (select coalesce(jsonb_agg(private.version_json(v.id) order by v.created_at), '[]')
      from public.program_versions v join public.programs p on p.id = v.program_id where p.member_id = u),
    'workouts', (select coalesce(jsonb_agg(private.session_json(s.id) order by s.started_at), '[]')
      from public.workout_sessions s where s.member_id = u));
end $$;

create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.uid();
begin
  if exists (select 1 from public.gyms where owner_id = u) then raise exception 'owner_cannot_delete' using errcode = 'P0001'; end if;
  update private.audit_log set actor_id = null where actor_id = u;
  delete from auth.users where id = u;
end $$;

-- הרשאות הרצה: משתמש מחובר בלבד
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on all functions in schema private from public;
grant execute on function private.uid() to authenticated;
revoke execute on function private.new_setup_code() from authenticated, anon;
grant usage on schema private to supabase_auth_admin;
grant execute on function private.guard_signup(), private.after_signup() to supabase_auth_admin;
alter default privileges in schema public revoke execute on functions from public;
