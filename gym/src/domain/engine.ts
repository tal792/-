// מנוע האימון: פונקציות טהורות. כל פעולה מחזירה אימון חדש + פעולות לתור הסנכרון.
import type { Day, Metric, Mutation, PlannedItem, Session, SyncResult, Unit, WItem, WSet } from './types'

export const uid = () => crypto.randomUUID()
export type Step = { session: Session; out: Mutation[] }

const newSet = (item_id: string, sort_order: number, unit: Unit): WSet =>
  ({ id: uid(), item_id, sort_order, weight: null, unit, reps: null, seconds: null, rpe: null, state: 'planned', completed_at: null, rev: 0 })

function newItem(p: Partial<PlannedItem> & Pick<PlannedItem, 'exercise_revision_id' | 'equipment_id'>, sort_order: number, unit: Unit): WItem {
  const id = uid()
  return { id, exercise_revision_id: p.exercise_revision_id, equipment_id: p.equipment_id, planned: p, state: 'open', sort_order,
    sets: Array.from({ length: p.sets ?? 3 }, (_, i) => newSet(id, i, unit)) }
}
const itemMut = (s: Session, i: WItem): Mutation => ({ id: uid(), session_id: s.id, type: 'item',
  item: { id: i.id, exercise_revision_id: i.exercise_revision_id, equipment_id: i.equipment_id, state: i.state, sort_order: i.sort_order, planned_item_id: i.planned.id ?? null } })
const setMut = (s: Session, w: WSet): Mutation => {
  const { rev, ...set } = w
  return { id: uid(), session_id: s.id, type: 'set', base_rev: rev, set }
}
const startMut = (s: Session): Mutation => ({ id: uid(), session_id: s.id, type: 'start', at: s.started_at, title: s.title, day_id: s.day_id })
const mapItem = (s: Session, id: string, f: (i: WItem) => WItem): Session => ({ ...s, items: s.items.map(i => (i.id === id ? f(i) : i)) })

export function start(day: Pick<Day, 'name' | 'items'> & { id: string | null }, unit: Unit, now = new Date()): Step {
  const session: Session = { id: uid(), day_id: day.id, title: day.name, state: 'in_progress', started_at: now.toISOString(), ended_at: null, note: null,
    items: day.items.map((p, i) => newItem(p, i, unit)) }
  return { session, out: [startMut(session), ...session.items.map(i => itemMut(session, i))] }
}

/** שינוי סט. נשלח לשרת רק כשיש מה לשמור: סט שבוצע/דולג, או שינוי בסט שכבר נשמר. */
export function patchSet(s: Session, id: string, patch: Partial<WSet>): Step {
  let changed: WSet | null = null
  const session = { ...s, items: s.items.map(i => ({ ...i, sets: i.sets.map(w => {
    if (w.id !== id) return w
    const n = { ...w, ...patch }
    if (n.state === 'planned' && w.rev === 0) return n
    changed = n
    return { ...n, rev: w.rev + 1 }
  }) })) }
  return { session, out: changed ? [setMut(s, changed)] : [] }
}
export const complete = (s: Session, id: string, vals: Partial<WSet>, now = new Date()) =>
  patchSet(s, id, { ...vals, state: 'completed', completed_at: now.toISOString() })
export const undo = (s: Session, id: string) => patchSet(s, id, { state: 'planned', completed_at: null })

export function canComplete(metric: Metric, w: Pick<WSet, 'weight' | 'reps' | 'seconds'>) {
  if (metric === 'time') return (w.seconds ?? 0) > 0
  if (metric === 'reps') return (w.reps ?? 0) > 0
  return (w.reps ?? 0) > 0 && w.weight !== null
}

export const addSet = (s: Session, itemId: string, unit: Unit): Step =>
  ({ session: mapItem(s, itemId, i => ({ ...i, sets: [...i.sets, newSet(itemId, i.sets.length, unit)] })), out: [] })

export function setItemState(s: Session, itemId: string, state: WItem['state']): Step {
  const session = mapItem(s, itemId, i => ({ ...i, state }))
  return { session, out: [itemMut(session, session.items.find(i => i.id === itemId)!)] }
}

/** החלפה: התרגיל המקורי נשאר ברישום עם הסטים שכבר בוצעו, והחדש נכנס במקומו עם מספר הסטים שנותר. */
export function replaceItem(s: Session, itemId: string, revId: string, equipmentId: string | null, metric: Metric, unit: Unit): Step {
  const old = s.items.find(i => i.id === itemId)!
  const left = Math.max(1, old.sets.filter(w => w.state === 'planned').length)
  const timed = metric === 'time'
  const n = newItem({ exercise_revision_id: revId, equipment_id: equipmentId, sets: left, rest_seconds: old.planned.rest_seconds ?? 90,
    rep_min: timed ? null : old.planned.rep_min ?? 8, rep_max: timed ? null : old.planned.rep_max ?? 12, seconds: timed ? old.planned.seconds ?? 30 : null }, Math.max(...s.items.map(i => i.sort_order)) + 1, unit)
  const a = setItemState(s, itemId, 'replaced')
  const at = a.session.items.findIndex(i => i.id === itemId) + 1
  const session = { ...a.session, items: [...a.session.items.slice(0, at), n, ...a.session.items.slice(at)] }
  return { session, out: [...a.out, itemMut(session, n)] }
}

export function end(s: Session, type: 'finish' | 'abandon', now = new Date()): Step {
  return { session: { ...s, state: type === 'finish' ? 'completed' : 'abandoned', ended_at: now.toISOString() }, out: [{ id: uid(), session_id: s.id, type, at: now.toISOString() }] }
}
export const setNote = (s: Session, note: string): Step => ({ session: { ...s, note }, out: [{ id: uid(), session_id: s.id, type: 'note', note }] })

/** בונה מחדש את כל הפעולות מהמצב הנוכחי – כשצריך לשלוח אימון מקומי שלם מהתחלה. */
export function rebuild(s: Session): Step {
  const session = { ...s, items: s.items.map(i => ({ ...i, sets: i.sets.map(w => ({ ...w, rev: w.rev > 0 ? 1 : 0 })) })) }
  const out: Mutation[] = [startMut(session)]
  for (const i of session.items) {
    out.push(itemMut(session, i))
    for (const w of i.sets) if (w.rev) out.push(setMut(session, { ...w, rev: 0 }))
  }
  if (s.note) out.push(...setNote(s, s.note).out)
  if (s.state !== 'in_progress') out.push({ id: uid(), session_id: s.id, type: s.state === 'completed' ? 'finish' : 'abandon', at: s.ended_at! })
  return { session, out }
}

export interface Conflict { set_id: string; server: WSet }
/** מיישם תשובות סנכרון על התור: מוריד מה שנקלט, ומחזיר קונפליקטים להכרעת המשתמש. */
export function settle(queue: Mutation[], results: SyncResult[]): { queue: Mutation[]; conflicts: Conflict[]; elsewhere: string | null } {
  const byId = new Map(results.map(r => [r.id, r]))
  const conflicts = new Map<string, Conflict>()
  let elsewhere: string | null = null
  for (const m of queue) {
    const r = byId.get(m.id)
    if (r?.status === 'open_elsewhere') elsewhere = r.session_id!
    if (r?.status === 'conflict' && m.type === 'set' && r.set?.id) conflicts.set(m.set.id, { set_id: m.set.id, server: r.set })
  }
  return { elsewhere, conflicts: [...conflicts.values()],
    queue: queue.filter(m => !byId.has(m.id) && !(m.type === 'set' && conflicts.has(m.set.id))) }
}
export function resolveConflict(s: Session, c: Conflict, keep: 'mine' | 'server'): Step {
  if (keep === 'server') return { session: { ...s, items: s.items.map(i => ({ ...i, sets: i.sets.map(w => (w.id === c.set_id ? { ...c.server } : w)) })) }, out: [] }
  const based = { ...s, items: s.items.map(i => ({ ...i, sets: i.sets.map(w => (w.id === c.set_id ? { ...w, rev: c.server.rev } : w)) })) }
  return patchSet(based, c.set_id, {})
}

/** התרגיל הבא שיש בו סט פתוח, החל מהמיקום הנוכחי ואז מההתחלה. */
export function nextOpen(s: Session, from: number): number {
  const open = (i: WItem) => i.state === 'open' && i.sets.some(w => w.state === 'planned')
  for (let k = 0; k < s.items.length; k++) { const j = (from + k) % s.items.length; if (open(s.items[j])) return j }
  return -1
}
export const visible = (s: Session) => s.items.filter(i => i.state !== 'replaced' || i.sets.some(w => w.state === 'completed'))
