-- TAL GYM AI – ליבה (שלב A). ברירת מחדל: אין גישה. כתיבה רגישה רק דרך RPC.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- ───────────── חדר, חברים, הזמנות ─────────────
create table public.gyms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  accent text not null default '#FF7138' check (accent ~ '^#[0-9A-Fa-f]{6}$'),
  timezone text not null default 'Asia/Jerusalem',
  cover_key text,
  owner_id uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);
create index on public.gyms (owner_id);

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 60),
  units text not null default 'kg' check (units in ('kg', 'lb')),
  adult_confirmed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.memberships (
  gym_id uuid not null references public.gyms (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'manager', 'member')),
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  primary key (gym_id, user_id)
);
create index on public.memberships (user_id);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  token_hash text not null unique,
  label text,
  role text not null check (role in ('manager', 'member')),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references auth.users (id) on delete set null,
  revoked_at timestamptz,
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.invitations (gym_id);
create index on public.invitations (used_by);
create index on public.invitations (invited_by);

-- קוד הקמה חד־פעמי לבעל החדר; נוצר רק מעורך ה-SQL
create table private.setup_codes (
  code_hash text primary key,
  expires_at timestamptz not null,
  claimed_by uuid,
  used_at timestamptz
);

create table public.member_preferences (
  gym_id uuid not null,
  user_id uuid not null,
  goal text not null check (goal in ('strength','muscle','fitness','endurance','mobility','consistency','health')),
  goal2 text check (goal2 in ('strength','muscle','fitness','endurance','mobility','consistency','health')),
  experience text not null check (experience in ('new','some','experienced')),
  days int[] not null default '{}' check (days <@ array[0,1,2,3,4,5,6]),
  minutes int not null default 45 check (minutes between 10 and 240),
  updated_at timestamptz not null default now(),
  primary key (gym_id, user_id),
  foreign key (gym_id, user_id) references public.memberships (gym_id, user_id) on delete cascade
);

create table public.member_private_data (
  gym_id uuid not null,
  user_id uuid not null,
  limitations text check (char_length(limitations) <= 1000),
  updated_at timestamptz not null default now(),
  primary key (gym_id, user_id),
  foreign key (gym_id, user_id) references public.memberships (gym_id, user_id) on delete cascade
);

create table public.measurements (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  user_id uuid not null,
  type text not null check (type in ('weight','waist','chest','arm','thigh')),
  value numeric(6,2) not null check (value > 0),
  unit text not null check (unit in ('kg','lb','cm')),
  measured_at date not null,
  foreign key (gym_id, user_id) references public.memberships (gym_id, user_id) on delete cascade
);
create index on public.measurements (gym_id, user_id, measured_at);

create table public.trainer_assignments (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  member_id uuid not null,
  trainer_id uuid not null,
  scopes text[] not null check (scopes <@ array['programs','workouts'] and cardinality(scopes) > 0),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  check (member_id <> trainer_id),
  foreign key (gym_id, member_id) references public.memberships (gym_id, user_id) on delete cascade,
  foreign key (gym_id, trainer_id) references public.memberships (gym_id, user_id) on delete cascade
);
create unique index trainer_assignments_active on public.trainer_assignments (gym_id, member_id, trainer_id) where revoked_at is null;
create index on public.trainer_assignments (gym_id, trainer_id);

-- ───────────── ציוד ─────────────
create table public.equipment (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  category text not null check (category in ('multi','rack','dumbbells','kettlebell','bench','cardio','mat','balance','bar','other')),
  zone text check (char_length(zone) <= 60),
  specs text check (char_length(specs) <= 500),
  status text not null default 'draft' check (status in ('draft','available','maintenance','archived')),
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (gym_id, id)
);
create index on public.equipment (approved_by);

create table public.equipment_media (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  equipment_id uuid not null,
  object_key text not null unique,
  thumb_key text not null,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  foreign key (gym_id, equipment_id) references public.equipment (gym_id, id) on delete cascade
);
create index on public.equipment_media (gym_id, equipment_id);

-- ───────────── תרגילים ─────────────
create table public.exercises (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  name_en text check (char_length(name_en) <= 80),
  aliases text[] not null default '{}',
  metric text not null default 'weight_reps' check (metric in ('weight_reps','reps','time')),
  bodyweight boolean not null default false,
  active_revision_id uuid,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (gym_id, id)
);

create table public.exercise_revisions (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  exercise_id uuid not null,
  revision int not null,
  instructions text[] not null default '{}',
  mistakes text[] not null default '{}',
  safety text[] not null default '{}',
  primary_muscles text[] not null default '{}',
  secondary_muscles text[] not null default '{}',
  level text not null default 'new' check (level in ('new','some','experienced')),
  source text not null default 'manual' check (source in ('manual','starter')),
  status text not null default 'pending' check (status in ('pending','approved','archived')),
  approved_by uuid references auth.users (id) on delete set null,
  approver_name text,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (exercise_id, revision),
  unique (exercise_id, id),
  foreign key (gym_id, exercise_id) references public.exercises (gym_id, id) on delete cascade,
  check (status <> 'approved' or (approver_name is not null and approved_at is not null))
);
create index on public.exercise_revisions (gym_id, exercise_id);
create index on public.exercise_revisions (approved_by);
alter table public.exercises add foreign key (id, active_revision_id)
  references public.exercise_revisions (exercise_id, id) deferrable initially deferred;

create table public.exercise_equipment (
  gym_id uuid not null,
  exercise_id uuid not null,
  equipment_id uuid not null,
  primary key (exercise_id, equipment_id),
  foreign key (gym_id, exercise_id) references public.exercises (gym_id, id) on delete cascade,
  foreign key (gym_id, equipment_id) references public.equipment (gym_id, id) on delete cascade
);
create index on public.exercise_equipment (gym_id, equipment_id);

create table public.favorites (
  user_id uuid not null references auth.users (id) on delete cascade,
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  primary key (user_id, exercise_id)
);
create index on public.favorites (exercise_id);

-- ───────────── תוכניות ─────────────
create table public.programs (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  member_id uuid not null,
  active_version_id uuid,
  created_at timestamptz not null default now(),
  unique (gym_id, member_id),
  foreign key (gym_id, member_id) references public.memberships (gym_id, user_id) on delete cascade
);

create table public.program_versions (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs (id) on delete cascade,
  version int not null,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  goal text,
  source text not null check (source in ('manual','trainer')),
  status text not null check (status in ('pending','active','superseded','rejected')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (program_id, version),
  unique (program_id, id)
);
create index on public.program_versions (created_by);
create unique index program_versions_one_active on public.program_versions (program_id) where status = 'active';
alter table public.programs add foreign key (id, active_version_id)
  references public.program_versions (program_id, id) deferrable initially deferred;

create table public.program_days (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.program_versions (id) on delete cascade,
  weekday int not null check (weekday between 0 and 6),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  sort_order int not null
);
create index on public.program_days (version_id);

create table public.planned_items (
  id uuid primary key default gen_random_uuid(),
  day_id uuid not null references public.program_days (id) on delete cascade,
  exercise_revision_id uuid not null references public.exercise_revisions (id),
  equipment_id uuid references public.equipment (id),
  sets int not null check (sets between 1 and 12),
  rep_min int check (rep_min between 1 and 100),
  rep_max int check (rep_max between 1 and 100),
  seconds int check (seconds between 5 and 7200),
  rest_seconds int not null default 90 check (rest_seconds between 0 and 600),
  notes text check (char_length(notes) <= 300),
  sort_order int not null,
  check (seconds is not null or (rep_min is not null and rep_max >= rep_min))
);
create index on public.planned_items (day_id);
create index on public.planned_items (exercise_revision_id);
create index on public.planned_items (equipment_id);

-- ───────────── אימונים ─────────────
create table public.workout_sessions (
  id uuid primary key,                       -- נוצר בטלפון, כדי שאפשר יהיה להתחיל בלי רשת
  gym_id uuid not null,
  member_id uuid not null,
  day_id uuid references public.program_days (id) on delete set null,
  title text not null check (char_length(title) <= 80),
  state text not null default 'in_progress' check (state in ('in_progress','completed','abandoned')),
  started_at timestamptz not null,
  ended_at timestamptz,
  note text check (char_length(note) <= 1000),
  foreign key (gym_id, member_id) references public.memberships (gym_id, user_id) on delete cascade
);
create unique index workout_one_open on public.workout_sessions (gym_id, member_id) where state = 'in_progress';
create index on public.workout_sessions (gym_id, member_id, started_at desc);
create index on public.workout_sessions (day_id);

create table public.workout_items (
  id uuid primary key,
  session_id uuid not null references public.workout_sessions (id) on delete cascade,
  exercise_revision_id uuid not null references public.exercise_revisions (id),
  equipment_id uuid references public.equipment (id),
  planned jsonb not null default '{}',       -- צילום מצב של התכנון ברגע ההתחלה
  state text not null default 'open' check (state in ('open','skipped','replaced')),
  sort_order int not null
);
create index on public.workout_items (session_id);
create index on public.workout_items (exercise_revision_id);
create index on public.workout_items (equipment_id);

create table public.workout_sets (
  id uuid primary key,
  item_id uuid not null references public.workout_items (id) on delete cascade,
  sort_order int not null,
  weight numeric(6,2) check (weight between 0 and 2000),
  unit text not null default 'kg' check (unit in ('kg','lb')),
  reps int check (reps between 0 and 1000),
  seconds int check (seconds between 0 and 86400),
  rpe numeric(3,1) check (rpe between 1 and 10),
  state text not null default 'planned' check (state in ('planned','completed','skipped')),
  completed_at timestamptz,
  rev int not null default 1,
  check (state <> 'completed' or completed_at is not null)
);
create index on public.workout_sets (item_id);

create table public.set_corrections (
  id uuid primary key default gen_random_uuid(),
  set_id uuid not null references public.workout_sets (id) on delete cascade,
  before jsonb not null,
  after jsonb not null,
  created_at timestamptz not null default now()
);
create index on public.set_corrections (set_id);

create table private.workout_mutations (
  id uuid primary key,
  member_id uuid not null references auth.users (id) on delete cascade,
  session_id uuid not null,
  result jsonb not null,
  created_at timestamptz not null default now()
);
create index on private.workout_mutations (member_id);

create table private.audit_log (
  id bigint generated always as identity primary key,
  gym_id uuid,
  actor_id uuid,
  event text not null,
  entity_id uuid,
  meta jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index on private.audit_log (gym_id, created_at desc);
