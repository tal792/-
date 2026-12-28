// שמירה בחשבון Claude של הצופה, דרך דף האפליקציה. מיועד לאדם אחד: כל מסמך נמצא באזור הפרטי שלו (data/users/<id>).
// כל פריט הוא מסמך נפרד, כדי ששני מכשירים לא ידרסו זה את זה, וכדי שאימון וסימוני הסנכרון שלו ייכתבו יחד.
import type { Equipment, Exercise, Measurement, Mutation, Session, SyncResult, Version } from '../domain/types'
import { kv } from './kv'
import { blankDb, LocalRepo, type LocalDb } from './local'

type Json = Record<string, unknown>
interface Snap { id: string; data(): Json | undefined }
interface QSnap { docs: Snap[]; metadata: { fromCache: boolean; hasPendingWrites: boolean } }
interface Doc { set(d: Json): Promise<void>; delete(): Promise<void> }
interface Col { doc(id: string): Doc; onSnapshot(next: (s: QSnap) => void, error: (e: { code: string }) => void): () => void }
interface Assets { upload(b: Blob): Promise<{ id: string }>; delete(id: string): Promise<void> }
interface Host { use(n: string): Promise<unknown> }
declare global { interface Window { claude?: Host } }

const wait = <T,>(p: Promise<T>, ms: number, code: string) => { let t: ReturnType<typeof setTimeout>; return Promise.race([p, new Promise<never>((_, no) => { t = setTimeout(() => no(new Error(code)), ms) })]).finally(() => clearTimeout(t)) }
const plain = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T
const ME = 'me'

export function toDocs(db: LocalDb, owner: Map<string, string>): Map<string, Json> {
  const out = new Map<string, Json>()
  if (!db.gym) return out
  out.set('core', { gym: db.gym, people: db.people, prefs: db.prefs, limitations: db.limitations, favorites: db.favorites })
  out.set('measurements', { list: db.measurements[ME] ?? [] })
  db.equipment.forEach((e, n) => out.set(`eq-${e.id}`, { n, item: e }))
  db.exercises.forEach((e, n) => out.set(`ex-${e.id}`, { n, item: e }))
  for (const v of db.versions[ME] ?? []) out.set(`v-${v.id}`, { item: v })
  for (const s of db.sessions[ME] ?? []) out.set(`w-${s.id}`, { item: s, applied: Object.fromEntries(Object.entries(db.applied).filter(([id]) => owner.get(id) === s.id)) })
  return new Map([...out].map(([k, v]) => [k, plain(v)]))
}
export function fromDocs(docs: Map<string, Json>, owner: Map<string, string>): LocalDb {
  const db = blankDb(''), get = <T,>(p: string) => [...docs].filter(([k]) => k.startsWith(p)).map(([, v]) => structuredClone(v) as { n?: number; item: T; applied?: Record<string, SyncResult> }).sort((a, b) => (a.n ?? 0) - (b.n ?? 0))
  Object.assign(db, structuredClone(docs.get('core')))
  db.measurements[ME] = structuredClone((docs.get('measurements')?.list ?? []) as Measurement[])
  db.equipment = get<Equipment>('eq-').map(x => x.item); db.exercises = get<Exercise>('ex-').map(x => x.item)
  db.versions[ME] = get<Version>('v-').map(x => x.item).sort((a, b) => a.version - b.version)
  db.sessions[ME] = get<Session>('w-').map(x => { for (const id of Object.keys(x.applied ?? {})) owner.set(id, x.item.id); Object.assign(db.applied, x.applied); return x.item })
  return db
}
const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  const x = Object.keys(a), y = Object.keys(b)
  return x.length === y.length && x.every(k => same((a as Json)[k], (b as Json)[k]))
}

export class HostRepo extends LocalRepo {
  private saved = new Map<string, Json>(); private sessOf = new Map<string, string>()
  private busy = 0; private held: Map<string, Json> | null = null; private changed?: () => void; private dead = false
  private chain: Promise<unknown> = Promise.resolve(); private stop?: () => void
  private constructor(private col: Col, private assets: Assets | null, db: LocalDb) { super('host', ME, db) }

  /** null = הדף לא רץ בתוך Claude עם חשבון מחובר. נזרקת שגיאה אם יש חשבון אבל הנתונים לא נטענו. */
  static async connect(start: () => Promise<LocalDb>): Promise<HostRepo | null> {
    if (!window.claude?.use) return null
    const cap = <T,>(n: string) => wait(window.claude!.use(n), 15000, 'host_slow') as Promise<T | null>
    const [store, user] = await Promise.all([cap<{ collection(p: string): Col }>('db'), cap<{ id(): Promise<string | null> }>('user')])
    const id = store && user ? await wait(user.id(), 15000, 'host_slow') : null
    if (!store || !id) return null
    const assets = await cap<Assets>('assets').catch(() => null)
    const r = new HostRepo(store.collection(`data/users/${id}`), assets, blankDb(''))
    const first = await wait(new Promise<Map<string, Json>>((ok, no) => {
      r.stop = r.col.onSnapshot(s => {
        if (s.metadata.fromCache || s.metadata.hasPendingWrites) return // רק מצב שהשרת אישר
        const m = new Map(s.docs.map(d => [d.id, d.data()!])); ok(m); r.remote(m)
      }, () => { r.dead = true; no(new Error('host_lost')) })
    }), 15000, 'host_slow').catch(e => { r.stop?.(); throw e })
    if (first.has('core')) return r
    // החשבון ריק. אם כבר הוקם חדר בדפדפן הזה, מעבירים אותו; אחרת מתחילים מהטיוטה ולא שומרים עד יצירת החדר
    const local = await kv.get<LocalDb>('gym-mine')
    if (local?.gym) { r.db = await r.moveIn(local); await r.save() } else r.db = await start()
    return r
  }
  private async moveIn(local: LocalDb) {
    const db = structuredClone(local), moved = new Map<string, string>()
    const move = async (k: string) => {
      if (k.startsWith('./') || k.startsWith('asset:')) return k
      if (!moved.has(k)) { const b = await kv.get<Blob>(`img-${k}`); moved.set(k, b ? await this.put(b) : k) }
      return moved.get(k)!
    }
    for (const e of db.equipment) for (const m of e.media) { m.object_key = await move(m.object_key); m.thumb_key = await move(m.thumb_key) }
    if (db.gym?.cover_key) db.gym.cover_key = await move(db.gym.cover_key)
    const live = await kv.get('wo-mine-me'); if (live && !(await kv.get('wo-host-me'))) await kv.set('wo-host-me', live)
    db.applied = {}; return db
  }
  watch(f: () => void) { this.changed = f; return () => { this.changed = undefined } }
  private remote(m: Map<string, Json>) {
    if (this.busy) { this.held = m; return }
    if (!m.size && !this.saved.size) return
    if (m.size === this.saved.size && [...m].every(([k, v]) => same(v, this.saved.get(k)))) return
    this.adopt(m); this.changed?.()
  }
  private adopt(m: Map<string, Json>) { this.saved = new Map(m); if (m.has('core')) this.db = fromDocs(m, this.sessOf); else this.db.gym = null }
  close() { this.stop?.() }

  /** כתיבה אחת בכל פעם. נחשב שמור רק אחרי שהשרת אישר. */
  protected override save() {
    this.busy++
    const run = this.chain.catch(() => {}).then(() => this.write()); this.chain = run
    return run
  }
  private async write() {
    try {
      if (this.dead) throw new Error('host_lost')
      const next = toDocs(this.db, this.sessOf)
      const jobs: Promise<void>[] = []
      for (const [k, v] of next) if (!same(v, this.saved.get(k))) jobs.push(this.col.doc(k).set(v))
      for (const k of this.saved.keys()) if (!next.has(k)) jobs.push(this.col.doc(k).delete())
      await wait(Promise.all(jobs), 15000, 'host_slow'); this.saved = next
    } catch (e) {
      const back = this.held ?? this.saved; this.held = null; this.adopt(back) // לא מציגים כשמור משהו שלא נשמר
      throw new Error(this.dead ? 'host_lost' : (e as { code?: string }).code === 'quota_exceeded' ? 'host_full' : 'host_slow', { cause: e })
    } finally {
      this.busy--
      if (!this.busy && this.held) { const h = this.held; this.held = null; this.remote(h) }
    }
  }
  override sync(ms: Mutation[]) {
    for (const m of ms) this.sessOf.set(m.id, m.session_id)
    return super.sync(ms)
  }
  private async put(b: Blob) { if (!this.assets) throw new Error('host_media'); return `asset:${(await wait(this.assets.upload(b), 60000, 'host_slow')).id}` }
  override async upload(full: Blob, thumb: Blob) { const [key, t] = await Promise.all([this.put(full), this.put(thumb)]); return { key, thumb: t } }
  override async url(key: string) { return key.startsWith('asset:') ? `/_blob/${key.slice(6)}` : super.url(key) }
  override async removeMedia(id: string, u?: { key: string; thumb: string }) {
    await super.removeMedia(id)
    for (const k of u ? [u.key, u.thumb] : []) if (k.startsWith('asset:')) await this.assets?.delete(k.slice(6)).catch(() => {})
  }
  override async deleteAccount() {
    const keys = this.db.equipment.flatMap(e => e.media.flatMap(m => [m.object_key, m.thumb_key])).concat(this.db.gym?.cover_key ?? [])
    this.busy++
    try { await wait(Promise.all([...this.saved.keys()].map(k => this.col.doc(k).delete())), 20000, 'host_slow') } finally { this.busy--; this.held = null }
    this.saved.clear()
    for (const k of new Set(keys)) if (k.startsWith('asset:')) await this.assets?.delete(k.slice(6)).catch(() => {})
    await kv.del('gym-mine'); await kv.del('wo-mine-me') // שלא יחזור מהעותק הישן בדפדפן
  }
}
