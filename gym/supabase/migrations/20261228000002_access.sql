-- פונקציות עזר, RLS והרשאות
create function private.role_in(p_gym uuid) returns text
language sql stable security definer set search_path = '' as $$
  select role from public.memberships
  where gym_id = p_gym and user_id = (select auth.uid()) and status = 'active'
$$;

create function private.is_manager(p_gym uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.role_in(p_gym) in ('owner', 'manager'), false)
$$;

-- גישת מאמן: רק הקצאה פעילה שהמתאמן נתן, ורק כל עוד המאמן פעיל ובתפקיד ניהול
create function private.has_grant(p_gym uuid, p_member uuid, p_scope text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_manager(p_gym) and exists (
    select 1 from public.trainer_assignments
    where gym_id = p_gym and member_id = p_member and trainer_id = (select auth.uid())
      and revoked_at is null and p_scope = any (scopes))
$$;

create function private.can_read_member(p_gym uuid, p_member uuid, p_scope text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.role_in(p_gym) is not null
    and (p_member = (select auth.uid()) or private.has_grant(p_gym, p_member, p_scope))
$$;

create function private.can_read_version(p_version uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.program_versions v join public.programs p on p.id = v.program_id
    where v.id = p_version and private.can_read_member(p.gym_id, p.member_id, 'programs'))
$$;

create function private.can_read_session(p_session uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workout_sessions s
    where s.id = p_session and private.can_read_member(s.gym_id, s.member_id, 'workouts'))
$$;

-- שמות: אני; מנהל רואה את חברי החדר; חבר רואה רק את צוות הניהול
create function private.can_see_profile(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user = (select auth.uid()) or exists (
    select 1 from public.memberships me join public.memberships them on them.gym_id = me.gym_id
    where me.user_id = (select auth.uid()) and me.status = 'active' and them.user_id = p_user
      and (me.role in ('owner', 'manager') or (them.role in ('owner', 'manager') and them.status = 'active')))
$$;

create function private.audit(p_gym uuid, p_event text, p_entity uuid, p_meta jsonb default '{}') returns void
language sql security definer set search_path = '' as $$
  insert into private.audit_log (gym_id, actor_id, event, entity_id, meta)
  values (p_gym, (select auth.uid()), p_event, p_entity, p_meta)
$$;

create function private.hash(p text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p, 'UTF8')), 'hex')
$$;

revoke execute on all functions in schema private from public;
grant execute on function private.role_in(uuid), private.is_manager(uuid), private.has_grant(uuid, uuid, text),
  private.can_read_member(uuid, uuid, text), private.can_read_version(uuid), private.can_read_session(uuid),
  private.can_see_profile(uuid) to authenticated;

-- RLS על הכול, והסרת הרשאות ברירת המחדל
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
-- hash של ההזמנה לא נחשף גם למנהל
revoke select on public.invitations from authenticated;
grant select (id, gym_id, label, role, expires_at, used_at, revoked_at, created_at) on public.invitations to authenticated;

create policy read on public.gyms for select to authenticated using (private.role_in(id) is not null);
create policy read on public.profiles for select to authenticated using (private.can_see_profile(user_id));
create policy read on public.memberships for select to authenticated
  using (user_id = (select auth.uid()) or private.is_manager(gym_id)
    or (role in ('owner', 'manager') and status = 'active' and private.role_in(gym_id) is not null));
create policy read on public.invitations for select to authenticated using (private.role_in(gym_id) = 'owner');

create policy read on public.equipment for select to authenticated
  using (private.is_manager(gym_id) or (status <> 'draft' and private.role_in(gym_id) is not null));
create policy read on public.equipment_media for select to authenticated
  using (private.is_manager(gym_id) or (private.role_in(gym_id) is not null and exists (
    select 1 from public.equipment e where e.id = equipment_id and e.status <> 'draft')));
create policy read on public.exercises for select to authenticated
  using (private.is_manager(gym_id) or (active_revision_id is not null and private.role_in(gym_id) is not null));
create policy read on public.exercise_revisions for select to authenticated
  using (private.is_manager(gym_id) or (status <> 'pending' and private.role_in(gym_id) is not null));
create policy read on public.exercise_equipment for select to authenticated using (private.role_in(gym_id) is not null);

create policy read on public.programs for select to authenticated using (private.can_read_member(gym_id, member_id, 'programs'));
create policy read on public.program_versions for select to authenticated using (private.can_read_version(id));
create policy read on public.program_days for select to authenticated using (private.can_read_version(version_id));
create policy read on public.planned_items for select to authenticated
  using (exists (select 1 from public.program_days d where d.id = day_id));

create policy read on public.workout_sessions for select to authenticated using (private.can_read_member(gym_id, member_id, 'workouts'));
create policy read on public.workout_items for select to authenticated using (private.can_read_session(session_id));
create policy read on public.workout_sets for select to authenticated
  using (exists (select 1 from public.workout_items i where i.id = item_id));
create policy read on public.set_corrections for select to authenticated
  using (exists (select 1 from public.workout_sets s where s.id = set_id));

create policy read on public.trainer_assignments for select to authenticated
  using (member_id = (select auth.uid()) or trainer_id = (select auth.uid()));

-- נתונים אישיים: רק אני, כולל כתיבה ישירה. אין גישה לבעל החדר או למאמן.
grant update (display_name, units) on public.profiles to authenticated;
create policy edit on public.profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant insert, update, delete on public.member_preferences, public.member_private_data to authenticated;
grant insert, delete on public.measurements, public.favorites to authenticated;
create policy own on public.member_preferences for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and private.role_in(gym_id) is not null);
create policy trainer_read on public.member_preferences for select to authenticated
  using (private.has_grant(gym_id, user_id, 'programs'));
create policy own on public.member_private_data for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and private.role_in(gym_id) is not null);
create policy own on public.measurements for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and private.role_in(gym_id) is not null);
create policy own on public.favorites for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.exercises e where e.id = exercise_id));

-- ───────────── אחסון ─────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gym-media', 'gym-media', false, 5242880, array['image/jpeg', 'image/webp']);

-- הנתיב: <gym_id>/<uuid>.jpg
create function private.media_gym(p_name text) returns uuid
language sql immutable set search_path = '' as $$
  select case when p_name ~ '^[0-9a-f]{8}-[0-9a-f-]{27}/[0-9a-f-]{36}(_t)?\.jpg$' then split_part(p_name, '/', 1)::uuid end
$$;
revoke execute on function private.media_gym(text) from public;
grant execute on function private.media_gym(text) to authenticated;

create function private.can_read_media(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_manager(private.media_gym(p_name)) or (private.role_in(private.media_gym(p_name)) is not null and (
    exists (select 1 from public.gyms g where g.id = private.media_gym(p_name) and g.cover_key = p_name) or
    exists (select 1 from public.equipment_media m join public.equipment e on e.id = m.equipment_id
      where p_name in (m.object_key, m.thumb_key) and e.status <> 'draft')))
$$;
revoke execute on function private.can_read_media(text) from public;
grant execute on function private.can_read_media(text) to authenticated;

create policy gym_media_read on storage.objects for select to authenticated
  using (bucket_id = 'gym-media' and private.can_read_media(name));
create policy gym_media_add on storage.objects for insert to authenticated
  with check (bucket_id = 'gym-media' and private.is_manager(private.media_gym(name)));
create policy gym_media_del on storage.objects for delete to authenticated
  using (bucket_id = 'gym-media' and private.is_manager(private.media_gym(name)));
