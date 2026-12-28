// חדר פיקטיבי ונתונים סינתטיים בלבד. נטען רק כש-VITE_DEMO פעיל.
import * as E from '../domain/engine'
import { quickFill } from '../domain/fill'
import { starterDrafts } from '../domain/starter'
import type { Equipment, Prefs, Session, Version } from '../domain/types'
import { blankDb, LocalRepo, type LocalDb } from './local'
import { kv } from './kv'

export async function demoDb(): Promise<LocalDb> {
  const db = blankDb('נועה (דמו)')
  const pre: Record<string, Prefs> = {
    owner: { goal: 'strength', goal2: 'consistency', experience: 'some', days: [0, 2, 4], minutes: 45 },
    coach: { goal: 'fitness', goal2: null, experience: 'experienced', days: [1, 3], minutes: 60 },
    member: { goal: 'consistency', goal2: null, experience: 'new', days: [1, 4], minutes: 30 },
  }
  db.gym = { id: E.uid(), name: 'חדר לדוגמה', accent: '#FF7138', cover_key: null }
  db.people = [{ id: 'owner', name: 'נועה (דמו)', role: 'owner', status: 'active', units: 'kg', adult: true }, { id: 'coach', name: 'איתי (דמו)', role: 'manager', status: 'active', units: 'kg', adult: true }, { id: 'member', name: 'רוני (דמו)', role: 'member', status: 'active', units: 'kg', adult: true }]
  db.prefs = pre
  const eq = (name: string, category: Equipment['category'], zone: string, status: Equipment['status'] = 'available', specs: string | null = null): Equipment => ({ id: E.uid(), name, category, zone, specs, status, media: [] })
  db.equipment = [eq('משקולות יד לדוגמה', 'dumbbells', 'אזור כוח', 'available', 'זוגות 4–20 ק״ג'), eq('מכשיר רב־תחנתי לדוגמה', 'multi', 'אזור מכשירים'), eq('מזרן לדוגמה', 'mat', 'אזור רצפה'), eq('הליכון לדוגמה', 'cardio', 'אירובי', 'maintenance'), eq('קטלבל לדוגמה', 'kettlebell', 'אזור כוח', 'draft')]
  const r = new LocalRepo('demo', 'owner', db)
  for (const d of starterDrafts(db.equipment, [])) {
    const id = await r.saveExercise(d)
    if (!['פשיטת ברכיים במכונה', 'דדליפט עם קטלבל'].includes(d.name)) await r.reviewExercise(db.exercises.find(e => e.id === id)!.revisions[0].id, true, 'אישור לדוגמה')
  }
  for (const id of ['owner', 'coach', 'member']) {
    r.me = id; await r.saveProgram(id, quickFill(db.exercises, db.equipment, pre[id]))
    db.sessions[id] = history(db.versions[id][0], id === 'member' ? 3 : 6, db)
  }
  db.grants = [{ member_id: 'member', trainer_id: 'coach', scopes: ['programs', 'workouts'] }]
  await kv.del('gym-demo')
  return db
}
function history(v: Version, weeks: number, db: LocalDb): Session[] {
  const out: Session[] = [], now = new Date(), metric = (id: string) => db.exercises.find(e => e.revisions.some(r => r.id === id))!.metric
  for (let w = weeks; w >= 0; w--) v.days.forEach((d, di) => {
    const at = new Date(now); at.setDate(at.getDate() - at.getDay() + d.weekday - 7 * w); at.setHours(18, 10 * di, 0, 0)
    if (at.getTime() > now.getTime() - 864e5 || (w + di) % 5 === 4) return
    let s = E.start(d, 'kg', at).session, t = +at + 3e5
    s.items.forEach((it, k) => it.sets.forEach((x, n) => {
      t += 15e4
      if (k === s.items.length - 1 && n === 2 && w % 2) { s = E.patchSet(s, x.id, { state: 'skipped' }).session; return }
      const m = metric(it.exercise_revision_id), base = 8 + ((k * 4) % 14), grow = Math.floor((weeks - w) / 2) * 2
      s = E.complete(s, x.id, m === 'time' ? { seconds: 25 + (weeks - w) * 3 } : m === 'reps' ? { reps: 8 + weeks - w - (n === 2 ? 1 : 0) } : { weight: base + grow, reps: (it.planned.rep_max ?? 10) - n + ((weeks - w) % 2) }, new Date(t)).session
    }))
    out.push(E.end(s, 'finish', new Date(t + 12e4)).session)
  })
  return out
}
