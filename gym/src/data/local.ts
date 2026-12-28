// מימוש מקומי: אותם כללים כמו בשרת, אבל הכול נשאר בדפדפן. משמש לדמו ולתצוגה מקדימה בלבד.
import { uid } from '../domain/engine'
import { finished } from '../domain/stats'
import type { Equipment, Exercise, ExerciseDraft, Gym, Grant, Invitation, Measurement, Mutation, Person, Prefs, ProgramDraft, Revision, Session, Snapshot, SyncResult, Unit, Version } from '../domain/types'
import { kv } from './kv'
import { EMPTY, type Repo } from './repo'

export interface LocalDb {
  gym: Gym | null
  people: (Person & { units: Unit; adult: boolean })[]
  prefs: Record<string, Prefs>; limitations: Record<string, string>
  invitations: Invitation[]; equipment: Equipment[]; exercises: Exercise[]
  versions: Record<string, Version[]>; sessions: Record<string, Session[]>; measurements: Record<string, Measurement[]>
  favorites: Record<string, string[]>; grants: (Grant & { member_id: string })[]
  applied: Record<string, SyncResult>
}
export const blankDb = (name: string): LocalDb => ({ gym: null, people: [{ id: 'me', name, role: 'owner', status: 'active', units: 'kg', adult: false }], prefs: {}, limitations: {}, invitations: [],
  equipment: [], exercises: [], versions: {}, sessions: {}, measurements: {}, favorites: {}, grants: [], applied: {} })
const fail = (m: string): never => { throw new Error(m) }

export class LocalRepo implements Repo {
  private urls = new Map<string, string>()
  constructor(public kind: 'demo' | 'mine' | 'host', public me: string, protected db: LocalDb) {}
  static async open(kind: 'demo' | 'mine', make: () => LocalDb | Promise<LocalDb>, me?: string) {
    const db = (await kv.get<LocalDb>(`gym-${kind}`)) ?? (await make())
    await kv.set(`gym-${kind}`, db)
    return new LocalRepo(kind, me && db.people.some(p => p.id === me) ? me : db.people[0].id, db)
  }
  protected async save() { await kv.set(`gym-${this.kind}`, this.db) }
  private get person() { return this.db.people.find(p => p.id === this.me)! }
  private manager() { if (this.person.role === 'member') fail('forbidden') }
  private owner() { if (this.person.role !== 'owner') fail('forbidden') }
  private granted = (m: string, s: 'programs' | 'workouts') => this.db.grants.some(g => g.member_id === m && g.trainer_id === this.me && g.scopes.includes(s))
  users = () => this.db.people

  async load(): Promise<Snapshot> {
    const { db, me } = this, p = this.person, boss = p.role !== 'member'
    const base = { me: { id: me, name: p.name, units: p.units, adult: p.adult }, canCreateGym: !db.gym }
    if (!db.gym) return structuredClone({ ...EMPTY, ...base })
    const v = (id: string) => db.versions[id] ?? []
    return structuredClone<Snapshot>({
      ...base, gym: db.gym, role: p.role, prefs: db.prefs[me] ?? null, limitations: db.limitations[me] ?? '',
      people: db.people.filter(x => boss || x.id === me || x.role !== 'member'), invitations: p.role === 'owner' ? db.invitations : [],
      equipment: db.equipment.filter(e => boss || e.status !== 'draft'),
      exercises: db.exercises.filter(e => boss || e.active_revision_id).map(e => (boss ? e : { ...e, revisions: e.revisions.filter(r => r.status !== 'pending') })),
      version: v(me).find(x => x.status === 'active') ?? null, proposals: v(me).filter(x => x.status === 'pending'),
      sessions: (db.sessions[me] ?? []).filter(s => s.state !== 'abandoned').sort((a, b) => b.started_at.localeCompare(a.started_at)), measurements: db.measurements[me] ?? [], favorites: db.favorites[me] ?? [],
      grants: db.grants.filter(g => g.member_id === me),
      trainees: db.grants.filter(g => g.trainer_id === me).map(g => { const pr = g.scopes.includes('programs'); return {
        id: g.member_id, name: db.people.find(x => x.id === g.member_id)!.name, scopes: g.scopes, prefs: pr ? db.prefs[g.member_id] ?? null : null,
        version: pr ? v(g.member_id).find(x => x.status === 'active') ?? null : null, pending: pr ? v(g.member_id).find(x => x.status === 'pending') ?? null : null,
        sessions: g.scopes.includes('workouts') ? db.sessions[g.member_id] ?? [] : [] } }),
      overview: boss ? { members: db.people.filter(x => x.status === 'active').length, programs: Object.values(db.versions).filter(x => x.some(y => y.status === 'active')).length,
        workouts7: Object.values(db.sessions).flatMap(finished).filter(s => Date.now() - +new Date(s.started_at) < 7 * 864e5).length } : null,
    })
  }
  async createGym(name: string) { this.db.gym ??= { id: uid(), name, accent: '#FF7138', cover_key: null }; await this.save() }
  async updateGym(g: Omit<Gym, 'id'>) { this.owner(); this.db.gym = { id: this.db.gym!.id, ...g }; await this.save() }
  async confirmAdult() { this.person.adult = true; await this.save() }
  async saveProfile(name: string, units: Unit) { Object.assign(this.person, { name, units }); await this.save() }
  async savePrefs(p: Prefs, l: string) { this.db.prefs[this.me] = p; this.db.limitations[this.me] = l; await this.save() }
  async createInvitation(role: Invitation['role'], label: string, days: number) {
    this.owner()
    this.db.invitations.unshift({ id: uid(), label: label || null, role, expires_at: new Date(Date.now() + days * 864e5).toISOString(), used_at: null, revoked_at: null })
    await this.save(); return 'demo'
  }
  async revokeInvitation(id: string) { this.owner(); this.db.invitations.find(i => i.id === id)!.revoked_at = new Date().toISOString(); await this.save() }
  async setMember(id: string, role: Person['role'], status: Person['status']) {
    this.owner(); const p = this.db.people.find(x => x.id === id)!; if (p.role === 'owner') fail('forbidden')
    Object.assign(p, { role, status })
    if (role === 'member' || status !== 'active') this.db.grants = this.db.grants.filter(g => g.trainer_id !== id)
    await this.save()
  }
  async setTrainerAccess(t: string, scopes: Grant['scopes']) {
    this.db.grants = this.db.grants.filter(g => !(g.member_id === this.me && g.trainer_id === t))
    if (scopes.length) this.db.grants.push({ member_id: this.me, trainer_id: t, scopes })
    await this.save()
  }
  async saveEquipment(e: Parameters<Repo['saveEquipment']>[0]) {
    this.manager(); const cur = this.db.equipment.find(x => x.id === e.id)
    if (cur) { Object.assign(cur, e); await this.save(); return cur.id }
    const id = e.id ?? uid(); this.db.equipment.push({ ...e, id, status: 'draft', media: [] }); await this.save(); return id
  }
  async setEquipmentStatus(id: string, s: Equipment['status']) { this.manager(); this.db.equipment.find(x => x.id === id)!.status = s; await this.save() }
  async reportEquipment(id: string) { const e = this.db.equipment.find(x => x.id === id)!; if (e.status === 'available') e.status = 'maintenance'; await this.save() }
  async upload(full: Blob, thumb: Blob): Promise<{ key: string; thumb: string }> { const id = uid(); await kv.set(`img-${id}`, full); await kv.set(`img-${id}_t`, thumb); return { key: id, thumb: `${id}_t` } }
  async addMedia(eq: string, u: { key: string; thumb: string }) { this.manager(); this.db.equipment.find(x => x.id === eq)!.media.push({ id: uid(), object_key: u.key, thumb_key: u.thumb }); await this.save() }
  async removeMedia(id: string, _u?: { key: string; thumb: string }) { this.manager(); for (const e of this.db.equipment) e.media = e.media.filter(m => m.id !== id); await this.save() }
  async url(key: string) {
    if (key.startsWith('./') || key.startsWith('data:')) return key
    if (!this.urls.has(key)) { const b = await kv.get<Blob>(`img-${key}`); if (!b) return fail('bad_media'); this.urls.set(key, URL.createObjectURL(b)) }
    return this.urls.get(key)!
  }
  async saveExercise(d: ExerciseDraft) {
    this.manager(); const id = d.id ?? uid(); let e = this.db.exercises.find(x => x.id === id)
    const { instructions, mistakes, safety, primary_muscles, secondary_muscles, level, source, ...top } = d
    if (!e) this.db.exercises.push(e = { ...top, id, name_en: d.name_en || null, active_revision_id: null, archived_at: null, revisions: [] })
    else Object.assign(e, { ...top, id, metric: e.metric, name_en: d.name_en || null })
    e.revisions.forEach(r => { if (r.status === 'pending') r.status = 'archived' })
    e.revisions.unshift({ id: uid(), exercise_id: id, revision: e.revisions.length + 1, status: 'pending', source, instructions, mistakes, safety, primary_muscles, secondary_muscles, level, approver_name: null, approved_at: null })
    await this.save(); return id
  }
  async reviewExercise(rid: string, approve: boolean, approver: string) {
    this.manager(); const e = this.db.exercises.find(x => x.revisions.some(r => r.id === rid))!, r = e.revisions.find(x => x.id === rid)!
    if (approve) {
      if (!approver.trim() || !r.instructions.length || !r.primary_muscles.length) fail('incomplete')
      e.revisions.forEach((x: Revision) => { if (x.status === 'approved') x.status = 'archived' })
      Object.assign(r, { status: 'approved', approver_name: approver.trim(), approved_at: new Date().toISOString() }); e.active_revision_id = rid; e.archived_at = null
    } else r.status = 'archived'
    await this.save()
  }
  async archiveExercise(id: string, a: boolean) { this.manager(); this.db.exercises.find(x => x.id === id)!.archived_at = a ? new Date().toISOString() : null; await this.save() }
  async saveProgram(member: string, d: ProgramDraft) {
    const own = member === this.me; if (!own && !this.granted(member, 'programs')) fail('forbidden')
    const days = d.days.map(x => ({ id: uid(), weekday: x.weekday, name: x.name, items: x.items.map(({ exercise_id, ...i }) => {
      const e = this.db.exercises.find(y => y.id === exercise_id); if (!e?.active_revision_id || e.archived_at) return fail('exercise_not_approved')
      if (!i.equipment_id && !e.bodyweight) fail('equipment_required')
      if (i.equipment_id && !(e.equipment_ids.includes(i.equipment_id) && this.db.equipment.find(q => q.id === i.equipment_id)?.status === 'available')) fail('equipment_unavailable')
      return { ...i, id: uid(), exercise_revision_id: e.active_revision_id }
    }) }))
    const all = (this.db.versions[member] ??= [])
    all.forEach(v => { if (v.status === (own ? 'active' : 'pending')) v.status = 'superseded' })
    all.push({ id: uid(), version: all.length + 1, title: d.title, goal: d.goal, source: own ? 'manual' : 'trainer', status: own ? 'active' : 'pending', created_by: this.me, created_at: new Date().toISOString(), days })
    await this.save()
  }
  async respondProgram(id: string, accept: boolean) {
    const all = this.db.versions[this.me] ?? [], v = all.find(x => x.id === id && x.status === 'pending') ?? fail('not_pending')
    if (accept) all.forEach(x => { if (x.status === 'active') x.status = 'superseded' })
    v.status = accept ? 'active' : 'rejected'; await this.save()
  }
  async sync(ms: Mutation[]) {
    const all = (this.db.sessions[this.me] ??= [])
    const one = (m: Mutation): SyncResult => {
      const s = all.find(x => x.id === m.session_id), id = m.id
      if (m.type === 'start') {
        if (s) return { id, status: 'ok' }
        const open = all.find(x => x.state === 'in_progress'); if (open) return { id, status: 'open_elsewhere', session_id: open.id }
        all.push({ id: m.session_id, day_id: m.day_id, title: m.title, state: 'in_progress', started_at: m.at, ended_at: null, note: null, items: [] }); return { id, status: 'ok' }
      }
      if (!s) return { id, status: 'missing' }
      if (m.type === 'item') {
        const i = s.items.find(x => x.id === m.item.id)
        if (i) i.state = m.item.state
        else { const { planned_item_id, ...r } = m.item; s.items.push({ ...r, planned: this.db.versions[this.me]?.flatMap(v => v.days.flatMap(d => d.items)).find(p => p.id === planned_item_id) ?? {}, sets: [] }) }
      } else if (m.type === 'set') {
        const i = s.items.find(x => x.id === m.set.item_id); if (!i) return { id, status: 'missing' }
        const cur = i.sets.find(x => x.id === m.set.id)
        if ((cur?.rev ?? 0) !== m.base_rev) return { id, status: 'conflict', set: cur }
        const n = { ...m.set, rev: m.base_rev + 1 }
        if (cur) Object.assign(cur, n); else i.sets.push(n)
        i.sets.sort((a, b) => a.sort_order - b.sort_order)
      } else if (m.type === 'note') s.note = m.note || null
      else { s.state = m.type === 'finish' ? 'completed' : 'abandoned'; s.ended_at = m.at }
      return { id, status: 'ok' }
    }
    const out = ms.map(m => (this.db.applied[m.id] ??= structuredClone(one(m))))
    await this.save(); return out
  }
  async addMeasurement(m: Omit<Measurement, 'id'>) { (this.db.measurements[this.me] ??= []).push({ ...m, id: uid() }); this.db.measurements[this.me].sort((a, b) => a.measured_at.localeCompare(b.measured_at)); await this.save() }
  async removeMeasurement(id: string) { this.db.measurements[this.me] = this.db.measurements[this.me].filter(m => m.id !== id); await this.save() }
  async favorite(id: string, on: boolean) { const f = (this.db.favorites[this.me] ?? []).filter(x => x !== id); this.db.favorites[this.me] = on ? [...f, id] : f; await this.save() }
  async exportData() { const s = await this.load(); return { exported_at: new Date().toISOString(), profile: s.me, preferences: s.prefs, limitations: s.limitations, program: s.version, workouts: s.sessions, measurements: s.measurements } }
  async deleteAccount() { await kv.del(`gym-${this.kind}`) }
}
