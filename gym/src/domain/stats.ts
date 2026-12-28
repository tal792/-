// כל המספרים באפליקציה נגזרים מכאן, ורק מסטים שסומנו כבוצעו.
import type { Day, Exercise, Muscle, PlannedItem, Revision, Session, Unit, WSet } from './types'

export const KG = 0.45359237
export const convert = (v: number, from: Unit, to: Unit) => (from === to ? v : Math.round((from === 'lb' ? v * KG : v / KG) * 10) / 10)
export const done = (s: Session) => s.items.flatMap(i => i.sets.filter(w => w.state === 'completed'))
export const finished = (ss: Session[]) => ss.filter(s => s.state === 'completed' && done(s).length > 0)

/** ראשון 00:00 בשעון המקומי */
export function weekStart(d: Date | string) { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - x.getDay()); return x }
export const dayKey = (d: Date | string) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}` }

export function perWeek(ss: Session[], weeks: number, now = new Date()) {
  const first = weekStart(now); first.setDate(first.getDate() - 7 * (weeks - 1))
  return Array.from({ length: weeks }, (_, i) => {
    const a = new Date(first); a.setDate(a.getDate() + 7 * i)
    const k = dayKey(a)
    return { start: k, count: finished(ss).filter(s => dayKey(weekStart(s.started_at)) === k).length }
  })
}

/** זמן משוער: 40 שניות לסט (או משך התרגיל) + מנוחה בין סטים + דקה למעבר בין תרגילים */
export function estimate(items: Pick<PlannedItem, 'sets' | 'seconds' | 'rest_seconds'>[]) {
  const s = items.reduce((t, i) => t + i.sets * (i.seconds ?? 40) + (i.sets - 1) * i.rest_seconds + 60, 0)
  return Math.max(5, Math.round(s / 300) * 5)
}

export interface Lookup { rev: Map<string, Revision>; ex: Map<string, Exercise>; exOf: (revId: string) => Exercise | undefined }
export function lookup(exercises: Exercise[]): Lookup {
  const rev = new Map(exercises.flatMap(e => e.revisions.map(r => [r.id, r] as const)))
  const ex = new Map(exercises.map(e => [e.id, e] as const))
  return { rev, ex, exOf: id => ex.get(rev.get(id)?.exercise_id ?? '') }
}

/** סטים לשריר: סט שבוצע נספר פעם אחת לכל שריר עיקרי של התרגיל. שריר משני לא נספר. */
export function muscleSets(ss: Session[], l: Lookup) {
  const m = new Map<Muscle, number>()
  for (const s of finished(ss)) for (const i of s.items) {
    const n = i.sets.filter(w => w.state === 'completed').length
    if (n) for (const x of l.rev.get(i.exercise_revision_id)?.primary_muscles ?? []) m.set(x, (m.get(x) ?? 0) + n)
  }
  return [...m].sort((a, b) => b[1] - a[1])
}

/** השוואה רק בתוך אותו תרגיל על אותו מכשיר */
export const trackKey = (exId: string, eqId: string | null) => `${exId}|${eqId ?? ''}`
export interface Point { session_id: string; at: string; weight: number | null; reps: number | null; seconds: number | null }

/** הסט הטוב בכל אימון: משקל גבוה, ובשוויון יותר חזרות / זמן */
const score = (w: WSet, u: Unit) => [w.weight === null ? 0 : convert(w.weight, w.unit, u), w.reps ?? 0, w.seconds ?? 0]
const better = (a: number[], b: number[]) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i]; return false }

export function tracks(ss: Session[], l: Lookup, unit: Unit) {
  const t = new Map<string, { exercise_id: string; equipment_id: string | null; points: Point[] }>()
  for (const s of finished(ss).sort((a, b) => a.started_at.localeCompare(b.started_at))) {
    const best = new Map<string, WSet>()
    for (const i of s.items) {
      const e = l.exOf(i.exercise_revision_id); if (!e) continue
      const k = trackKey(e.id, i.equipment_id)
      if (!t.has(k)) t.set(k, { exercise_id: e.id, equipment_id: i.equipment_id, points: [] })
      for (const w of i.sets) if (w.state === 'completed' && (!best.has(k) || better(score(w, unit), score(best.get(k)!, unit)))) best.set(k, w)
    }
    for (const [k, w] of best) t.get(k)!.points.push({ session_id: s.id, at: s.started_at, weight: w.weight === null ? null : convert(w.weight, w.unit, unit), reps: w.reps, seconds: w.seconds })
  }
  return new Map([...t].filter(([, v]) => v.points.length))
}

/** שיא = הסט הטוב ביותר עד אותו אימון, רק אם כבר היה רישום קודם להשוות אליו */
export function records(ss: Session[], l: Lookup, unit: Unit) {
  const out: { key: string; exercise_id: string; point: Point; prev: Point }[] = []
  for (const [key, t] of tracks(ss, l, unit)) {
    let top: Point | null = null
    for (const p of t.points) {
      const v = (x: Point) => [x.weight ?? 0, x.reps ?? 0, x.seconds ?? 0]
      if (top && better(v(p), v(top))) out.push({ key, exercise_id: t.exercise_id, point: p, prev: top })
      if (!top || better(v(p), v(top))) top = p
    }
  }
  return out.sort((a, b) => b.point.at.localeCompare(a.point.at))
}

/** מה בוצע בפעם הקודמת, לפי מספר הסט */
export function lastSets(ss: Session[], l: Lookup, revId: string, eqId: string | null): WSet[] {
  const ex = l.exOf(revId)?.id
  for (const s of finished(ss).sort((a, b) => b.started_at.localeCompare(a.started_at)))
    for (const i of s.items) if (ex && l.exOf(i.exercise_revision_id)?.id === ex && i.equipment_id === eqId) {
      const d = i.sets.filter(w => w.state === 'completed'); if (d.length) return d
    }
  return []
}

/** האימון הבא: היום אם עוד לא בוצע, אחרת הקרוב בהמשך */
export function nextDay(days: Day[], ss: Session[], now = new Date()): { day: Day; offset: number } | null {
  if (!days.length) return null
  const doneToday = new Set(finished(ss).filter(s => dayKey(s.started_at) === dayKey(now)).map(s => s.title))
  for (let o = 0; o <= 7; o++) for (const d of days) if (d.weekday === (now.getDay() + o) % 7 && !(o === 0 && doneToday.has(d.name))) return { day: d, offset: o }
  return null
}
