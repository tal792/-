import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Equipment, Exercise, Person, Prefs, Revision, Session, Snapshot, SyncResult, Version } from '../domain/types'
import { EMPTY, type Repo } from './repo'

const env = import.meta.env
export const cloudReady = !!(env.VITE_SUPABASE_URL && env.VITE_SUPABASE_PUBLISHABLE_KEY)
export const sb: SupabaseClient | null = cloudReady ? createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, { db: { retry: false } }) : null // בלי ניסיונות חוזרים: בלי רשת עוברים מיד לעותק המקומי

type R<T> = { data: T; error: { message: string } | null }
const ok = <T,>(r: R<T>) => { if (r.error) throw new Error(r.error.message); return r.data as NonNullable<T> }

const VERSION = 'id, version, title, goal, source, status, created_by, created_at, days:program_days(id, weekday, name, sort_order, items:planned_items(id, exercise_revision_id, equipment_id, sets, rep_min, rep_max, seconds, rest_seconds, notes, sort_order))'
const SESSION = 'id, day_id, title, state, started_at, ended_at, note, member_id, items:workout_items(id, exercise_revision_id, equipment_id, planned, state, sort_order, sets:workout_sets(id, item_id, sort_order, weight, unit, reps, seconds, rpe, state, completed_at, rev))'
const by = (a: { sort_order: number }, b: { sort_order: number }) => a.sort_order - b.sort_order
type Sorted<T> = T & { sort_order: number }
const fixVersion = (v: Version): Version => ({ ...v, days: (v.days as Sorted<Version['days'][0]>[]).sort(by).map(d => ({ ...d, items: (d.items as Sorted<Version['days'][0]['items'][0]>[]).sort(by) })) })
const fixSession = (s: Session): Session => ({ ...s, items: s.items.sort(by).map(i => ({ ...i, sets: i.sets.sort(by) })) })

export class CloudRepo implements Repo {
  kind = 'cloud' as const
  private gymId = ''
  private urls = new Map<string, { url: string; until: number }>()
  constructor(private c: SupabaseClient, private uid: string) {}
  private rpc = async <T = unknown,>(f: string, a: object = {}) => { const r = await this.c.rpc(f, a) as R<T>; if (r.error) throw new Error(r.error.message); return r.data }

  async load(): Promise<Snapshot> {
    const { c, uid } = this
    const [prof, mem] = await Promise.all([
      c.from('profiles').select('display_name, units, adult_confirmed_at').eq('user_id', uid).single(),
      c.from('memberships').select('gym_id, role').eq('user_id', uid).eq('status', 'active').order('created_at').limit(1),
    ])
    const p = ok(prof), m = ok(mem)[0]
    const me = { id: uid, name: p.display_name, units: p.units, adult: !!p.adult_confirmed_at }
    if (!m) return { ...EMPTY, me, canCreateGym: !!(await this.rpc<boolean>('can_create_gym')) }
    const g = (this.gymId = m.gym_id), manager = m.role !== 'member'
    const q = <T,>(x: PromiseLike<R<T>>) => Promise.resolve(x).then(ok)
    const [gym, prefs, priv, mems, inv, eq, ex, progs, sess, meas, fav, grants, overview] = await Promise.all([
      q(c.from('gyms').select('id, name, accent, cover_key').eq('id', g).single()),
      q(c.from('member_preferences').select('user_id, goal, goal2, experience, days, minutes').eq('gym_id', g)),
      q(c.from('member_private_data').select('limitations').eq('gym_id', g).eq('user_id', uid)),
      q(c.from('memberships').select('user_id, role, status').eq('gym_id', g).order('created_at')),
      m.role === 'owner' ? q(c.from('invitations').select('id, label, role, expires_at, used_at, revoked_at').eq('gym_id', g).order('created_at', { ascending: false }).limit(50)) : [],
      q(c.from('equipment').select('id, name, category, zone, specs, status, media:equipment_media(id, object_key, thumb_key, sort_order)').eq('gym_id', g).order('created_at')),
      q(c.from('exercises').select('id, name, name_en, aliases, metric, bodyweight, active_revision_id, archived_at, eq:exercise_equipment(equipment_id), revisions:exercise_revisions!exercise_revisions_gym_id_exercise_id_fkey(id, exercise_id, revision, status, source, instructions, mistakes, safety, primary_muscles, secondary_muscles, level, approver_name, approved_at)').eq('gym_id', g).order('name')),
      q(c.from('programs').select('member_id, active_version_id, versions:program_versions!program_versions_program_id_fkey(' + VERSION + ')').eq('gym_id', g).in('versions.status', ['active', 'pending'])),
      q(c.from('workout_sessions').select(SESSION).eq('gym_id', g).neq('state', 'abandoned').order('started_at', { ascending: false }).limit(1000)),
      q(c.from('measurements').select('id, type, value, unit, measured_at').eq('gym_id', g).eq('user_id', uid).order('measured_at')),
      q(c.from('favorites').select('exercise_id').eq('user_id', uid)),
      q(c.from('trainer_assignments').select('member_id, trainer_id, scopes').eq('gym_id', g).is('revoked_at', null)),
      manager ? this.rpc<Snapshot['overview']>('admin_overview', { p_gym: g }) : null,
    ])
    const names = new Map(ok(await c.from('profiles').select('user_id, display_name').in('user_id', mems.map(x => x.user_id))).map(x => [x.user_id, x.display_name]))
    const people: Person[] = mems.map(x => ({ id: x.user_id, name: names.get(x.user_id) ?? '', role: x.role, status: x.status }))
    const P = progs as unknown as { member_id: string; versions: Version[] }[], A = sess as unknown as (Session & { member_id: string })[]
    const vers = (id: string) => (P.find(x => x.member_id === id)?.versions ?? []).map(fixVersion)
    const pref = (id: string) => (prefs.find(x => x.user_id === id) as unknown as Prefs) ?? null
    const mine = vers(uid)
    return {
      me, canCreateGym: false, gym, role: m.role, prefs: pref(uid), limitations: priv[0]?.limitations ?? '', people, invitations: inv,
      equipment: eq.map(e => ({ ...e, media: e.media.sort(by) })) as unknown as Equipment[],
      exercises: ex.map(({ eq: links, ...e }) => ({ ...e, equipment_ids: links.map(l => l.equipment_id), revisions: (e.revisions as unknown as Revision[]).sort((a, b) => b.revision - a.revision) })) as unknown as Exercise[],
      version: mine.find(v => v.status === 'active') ?? null, proposals: mine.filter(v => v.status === 'pending'),
      sessions: A.filter(s => s.member_id === uid).map(fixSession), measurements: meas, favorites: fav.map(f => f.exercise_id),
      grants: grants.filter(x => x.member_id === uid),
      trainees: grants.filter(x => x.trainer_id === uid).map(x => ({ id: x.member_id, name: names.get(x.member_id) ?? '', scopes: x.scopes, prefs: pref(x.member_id),
        version: vers(x.member_id).find(v => v.status === 'active') ?? null, pending: vers(x.member_id).find(v => v.status === 'pending') ?? null,
        sessions: A.filter(s => s.member_id === x.member_id).map(fixSession) })),
      overview,
    }
  }
  async createGym(name: string) { await this.rpc('create_gym', { p_name: name }) }
  async updateGym(g: Parameters<Repo['updateGym']>[0]) { await this.rpc('update_gym', { p_gym: this.gymId, p_name: g.name, p_accent: g.accent, p_cover_key: g.cover_key }) }
  async confirmAdult() { await this.rpc('confirm_adult') }
  async saveProfile(name: string, units: string) { ok({ ...(await this.c.from('profiles').update({ display_name: name, units }).eq('user_id', this.uid)), data: 1 }) }
  async savePrefs(p: Prefs, limitations: string) {
    const k = { gym_id: this.gymId, user_id: this.uid, updated_at: new Date().toISOString() }
    const { goal, goal2, experience, days, minutes } = p
    const r = await Promise.all([this.c.from('member_preferences').upsert({ ...k, goal, goal2, experience, days, minutes }), this.c.from('member_private_data').upsert({ ...k, limitations: limitations || null })])
    r.forEach(x => ok({ ...x, data: 1 }))
  }
  async createInvitation(role: string, label: string, days: number) { return (await this.rpc<string>('create_invitation', { p_gym: this.gymId, p_role: role, p_label: label, p_days: days }))! }
  async revokeInvitation(id: string) { await this.rpc('revoke_invitation', { p_id: id }) }
  async setMember(id: string, role: string, status: string) { await this.rpc('set_member', { p_gym: this.gymId, p_user: id, p_role: role, p_status: status }) }
  async setTrainerAccess(t: string, scopes: string[]) { await this.rpc('set_trainer_access', { p_gym: this.gymId, p_trainer: t, p_scopes: scopes }) }
  async saveEquipment(e: object) { return (await this.rpc<string>('save_equipment', { p_gym: this.gymId, p: e }))! }
  async setEquipmentStatus(id: string, s: string) { await this.rpc('set_equipment_status', { p_id: id, p_status: s }) }
  async reportEquipment(id: string) { await this.rpc('report_equipment', { p_id: id }) }
  async upload(full: Blob, thumb: Blob) {
    const id = crypto.randomUUID(), key = `${this.gymId}/${id}.jpg`, t = `${this.gymId}/${id}_t.jpg`, b = this.c.storage.from('gym-media')
    for (const [k, f] of [[key, full], [t, thumb]] as const) ok(await b.upload(k, f, { contentType: 'image/jpeg' }) as R<unknown>)
    return { key, thumb: t }
  }
  async addMedia(eq: string, u: { key: string; thumb: string }) { await this.rpc('add_equipment_media', { p_equipment: eq, p_key: u.key, p_thumb: u.thumb }) }
  async removeMedia(id: string, u: { key: string; thumb: string }) {
    await this.rpc('remove_equipment_media', { p_id: id })
    await this.c.storage.from('gym-media').remove([u.key, u.thumb])
  }
  async url(key: string) {
    const hit = this.urls.get(key); if (hit && hit.until > Date.now()) return hit.url
    const url = ok(await this.c.storage.from('gym-media').createSignedUrl(key, 3600) as R<{ signedUrl: string }>).signedUrl
    this.urls.set(key, { url, until: Date.now() + 50 * 60000 })
    return url
  }
  async saveExercise(d: object) { return (await this.rpc<string>('save_exercise', { p_gym: this.gymId, p: d }))! }
  async reviewExercise(r: string, a: boolean, by: string) { await this.rpc('review_exercise', { p_revision: r, p_approve: a, p_approver: by }) }
  async archiveExercise(id: string, a: boolean) { await this.rpc('archive_exercise', { p_id: id, p_archived: a }) }
  async saveProgram(m: string, d: object) { await this.rpc('save_program', { p_gym: this.gymId, p_member: m, p: d }) }
  async respondProgram(v: string, a: boolean) { await this.rpc('respond_program', { p_version: v, p_accept: a }) }
  async sync(m: object[]) { return (await this.rpc<SyncResult[]>('sync_workout', { p_gym: this.gymId, p_mutations: m }))! }
  async addMeasurement(m: object) { ok({ ...(await this.c.from('measurements').insert({ ...m, gym_id: this.gymId, user_id: this.uid })), data: 1 }) }
  async removeMeasurement(id: string) { ok({ ...(await this.c.from('measurements').delete().eq('id', id)), data: 1 }) }
  async favorite(id: string, on: boolean) {
    const t = this.c.from('favorites')
    ok({ ...(on ? await t.upsert({ user_id: this.uid, exercise_id: id }, { ignoreDuplicates: true }) : await t.delete().eq('exercise_id', id).eq('user_id', this.uid)), data: 1 })
  }
  async exportData() { return this.rpc('export_my_data') }
  async deleteAccount() { await this.rpc('delete_my_account') }
  /** בטעינה בלי רשת: gymId נדרש לסנכרון שיבוא אחר כך */
  restore(gymId: string) { this.gymId = gymId }
}
