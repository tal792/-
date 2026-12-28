// בקר האימון החי: שומר כל פעולה בדפדפן מיד, ומסנכרן ברקע.
import { kv } from '../data/kv'
import type { Repo } from '../data/repo'
import * as E from '../domain/engine'
import { errText } from '../domain/labels'
import type { Mutation, Session } from '../domain/types'

export interface Live {
  session: Session | null; idx: number
  rest: { until: number; total: number } | null
  queue: Mutation[]; conflicts: E.Conflict[]; elsewhere: string | null
  error: string | null; syncing: boolean
}
const BLANK: Live = { session: null, idx: 0, rest: null, queue: [], conflicts: [], elsewhere: null, error: null, syncing: false }

export class Workout {
  s: Live = BLANK
  private subs = new Set<() => void>(); private timer?: ReturnType<typeof setTimeout>; private writes = Promise.resolve()
  private onSynced?: () => void
  whenSynced(f: () => void) { this.onSynced = f }
  constructor(private repo: Repo, me: string) { this.key = `wo-${repo.kind}-${me}` }
  key: string
  async open(server: Session | undefined) {
    const v = await kv.get<Live>(this.key)
    this.s = v ? { ...BLANK, ...v, syncing: false } : BLANK
    if (!this.s.session && server && !this.s.queue.length) this.adopt(server)
    this.emit(false); void this.flush()
  }
  adopt(server: Session) { this.s = { ...BLANK, session: server, idx: Math.max(0, E.nextOpen(server, 0)) }; this.emit() }
  sub = (f: () => void) => { this.subs.add(f); return () => void this.subs.delete(f) }
  get = () => this.s
  private emit(save = true) {
    this.subs.forEach(f => f())
    if (save) { const { syncing: _, ...v } = this.s; this.writes = this.writes.then(() => kv.set(this.key, v)) }
  }
  set(p: Partial<Live>) { this.s = { ...this.s, ...p }; this.emit() }
  apply(step: E.Step, extra: Partial<Live> = {}) {
    this.set({ session: step.session, queue: [...this.s.queue, ...step.out], ...extra })
    if (step.out.length) { clearTimeout(this.timer); this.timer = setTimeout(() => void this.flush(), 250) }
  }
  startRest(sec: number) { this.set({ rest: sec > 0 ? { until: Date.now() + sec * 1000, total: sec } : null }) }
  shiftRest(sec: number) { const r = this.s.rest; if (r) this.set({ rest: { until: Math.max(Date.now(), r.until + sec * 1000), total: Math.max(1, r.total + sec) } }) }

  async flush(): Promise<boolean> {
    if (this.s.syncing) return false
    if (!this.s.queue.length || this.s.elsewhere) return !this.s.queue.length
    const batch = this.s.queue.slice(0, 100)
    this.s = { ...this.s, syncing: true }; this.emit(false)
    try {
      const res = await this.repo.sync(batch)
      const r = E.settle(this.s.queue, res)
      // אם האימון לא נפתח בשרת כי יש אימון אחר פתוח – לא מאבדים כלום; בונים את התור מחדש אחרי הכרעה
      this.s = { ...this.s, syncing: false, error: null, queue: r.elsewhere ? this.s.queue : r.queue, elsewhere: r.elsewhere,
        conflicts: [...this.s.conflicts.filter(c => !r.conflicts.some(x => x.set_id === c.set_id)), ...r.conflicts] }
      this.emit()
      if (this.s.queue.length && !this.s.elsewhere) return this.flush()
      this.onSynced?.()
      return !this.s.elsewhere
    } catch (e) {
      this.s = { ...this.s, syncing: false, error: errText(e) }; this.emit()
      return false
    }
  }
  async retry() { this.set({ error: null }); return this.flush() }
  resolve(c: E.Conflict, keep: 'mine' | 'server') {
    this.apply(E.resolveConflict(this.s.session!, c, keep), { conflicts: this.s.conflicts.filter(x => x !== c) })
  }
  /** סוגר את האימון הפתוח ממכשיר אחר (כולל מה שתועד בו) ושולח את המקומי מחדש */
  async keepMine() {
    await this.repo.sync([{ id: E.uid(), session_id: this.s.elsewhere!, type: 'finish', at: new Date().toISOString() }])
    const r = E.rebuild(this.s.session!)
    this.set({ session: r.session, queue: r.out, elsewhere: null, conflicts: [] }); await this.flush()
  }
  clear() { this.s = { ...BLANK, queue: this.s.queue }; this.emit() }
  async wipe() { this.s = BLANK; await this.writes; await kv.del(this.key); this.emit(false) }
}
