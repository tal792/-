export type Role = 'owner' | 'manager' | 'member'
export type Unit = 'kg' | 'lb'
export type Goal = 'strength' | 'muscle' | 'fitness' | 'endurance' | 'mobility' | 'consistency' | 'health'
export type Level = 'new' | 'some' | 'experienced'
export type Metric = 'weight_reps' | 'reps' | 'time'
export type EqStatus = 'draft' | 'available' | 'maintenance' | 'archived'
export type EqCategory = 'multi' | 'rack' | 'dumbbells' | 'kettlebell' | 'bench' | 'cardio' | 'mat' | 'balance' | 'bar' | 'other'
export type Muscle = 'chest' | 'back' | 'shoulders' | 'biceps' | 'triceps' | 'core' | 'glutes' | 'quads' | 'hamstrings' | 'calves' | 'cardio'
export type Scope = 'programs' | 'workouts'

export interface Gym { id: string; name: string; accent: string; cover_key: string | null }
export interface Person { id: string; name: string; role: Role; status: 'active' | 'suspended' }
export interface Prefs { goal: Goal; goal2: Goal | null; experience: Level; days: number[]; minutes: number }
export interface Media { id: string; object_key: string; thumb_key: string }
export interface Equipment { id: string; name: string; category: EqCategory; zone: string | null; specs: string | null; status: EqStatus; media: Media[] }
export interface Revision {
  id: string; exercise_id: string; revision: number; status: 'pending' | 'approved' | 'archived'; source: 'manual' | 'starter'
  instructions: string[]; mistakes: string[]; safety: string[]; primary_muscles: Muscle[]; secondary_muscles: Muscle[]; level: Level
  approver_name: string | null; approved_at: string | null
}
export interface Exercise {
  id: string; name: string; name_en: string | null; aliases: string[]; metric: Metric; bodyweight: boolean
  active_revision_id: string | null; archived_at: string | null; equipment_ids: string[]; revisions: Revision[]
}
export interface PlannedItem {
  id: string; exercise_revision_id: string; equipment_id: string | null; sets: number
  rep_min: number | null; rep_max: number | null; seconds: number | null; rest_seconds: number; notes: string | null
}
export interface Day { id: string; weekday: number; name: string; items: PlannedItem[] }
export interface Version {
  id: string; version: number; title: string; goal: Goal | null; source: 'manual' | 'trainer'
  status: 'pending' | 'active' | 'superseded' | 'rejected'; created_by: string | null; created_at: string; days: Day[]
}
export interface WSet {
  id: string; item_id: string; sort_order: number; weight: number | null; unit: Unit; reps: number | null; seconds: number | null
  rpe: number | null; state: 'planned' | 'completed' | 'skipped'; completed_at: string | null; rev: number
}
export interface WItem {
  id: string; exercise_revision_id: string; equipment_id: string | null; planned: Partial<PlannedItem>
  state: 'open' | 'skipped' | 'replaced'; sort_order: number; sets: WSet[]
}
export interface Session {
  id: string; day_id: string | null; title: string; state: 'in_progress' | 'completed' | 'abandoned'
  started_at: string; ended_at: string | null; note: string | null; items: WItem[]
}
export interface Measurement { id: string; type: 'weight' | 'waist' | 'chest' | 'arm' | 'thigh'; value: number; unit: 'kg' | 'lb' | 'cm'; measured_at: string }
export interface Grant { trainer_id: string; scopes: Scope[] }
export interface Trainee { id: string; name: string; scopes: Scope[]; prefs: Prefs | null; version: Version | null; pending: Version | null; sessions: Session[] }
export interface Invitation { id: string; label: string | null; role: Role; expires_at: string; used_at: string | null; revoked_at: string | null }
export interface Snapshot {
  me: { id: string; name: string; units: Unit; adult: boolean }
  canCreateGym: boolean
  gym: Gym | null; role: Role | null
  prefs: Prefs | null; limitations: string
  people: Person[]; invitations: Invitation[]
  equipment: Equipment[]; exercises: Exercise[]
  version: Version | null; proposals: Version[]
  sessions: Session[]; measurements: Measurement[]; favorites: string[]
  grants: Grant[]; trainees: Trainee[]
  overview: { members: number; programs: number; workouts7: number } | null
}

export type Mutation = { id: string; session_id: string } & (
  | { type: 'start'; at: string; title: string; day_id: string | null }
  | { type: 'item'; item: { id: string; exercise_revision_id: string; equipment_id: string | null; state: WItem['state']; sort_order: number; planned_item_id: string | null } }
  | { type: 'set'; base_rev: number; set: Omit<WSet, 'rev'> }
  | { type: 'note'; note: string }
  | { type: 'finish' | 'abandon'; at: string })
export type SyncResult = { id: string; status: 'ok' | 'conflict' | 'open_elsewhere' | 'missing' | 'closed'; rev?: number; set?: WSet; session_id?: string }

export interface ProgramDraft {
  title: string; goal: Goal | null
  days: { weekday: number; name: string; items: { exercise_id: string; equipment_id: string | null; sets: number; rep_min: number | null; rep_max: number | null; seconds: number | null; rest_seconds: number; notes: string | null }[] }[]
}
export interface ExerciseDraft {
  id?: string; name: string; name_en: string; aliases: string[]; metric: Metric; bodyweight: boolean; level: Level; source: 'manual' | 'starter'
  instructions: string[]; mistakes: string[]; safety: string[]; primary_muscles: Muscle[]; secondary_muscles: Muscle[]; equipment_ids: string[]
}
