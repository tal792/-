// מילוי מהיר לפי כללים קבועים ושקופים. זה לא AI: רק תרגילים מאושרים, ציוד זמין, וסבב בין קבוצות שרירים.
import { estimate } from './stats'
import type { Equipment, Exercise, Goal, Muscle, Prefs, ProgramDraft } from './types'

export const usable = (e: Exercise, eq: Equipment[]) => !e.archived_at && !!e.active_revision_id && (e.bodyweight || eq.some(q => q.status === 'available' && e.equipment_ids.includes(q.id)))
export const firstEq = (e: Exercise, eq: Equipment[]) => eq.find(q => q.status === 'available' && e.equipment_ids.includes(q.id))?.id ?? null
export const itemFor = (e: Exercise, eq: Equipment[], goal: Goal | null = null): ProgramDraft['days'][0]['items'][0] => {
  const timed = e.metric === 'time', cardio = e.revisions.find(r => r.id === e.active_revision_id)?.primary_muscles.includes('cardio')
  const [rep_min, rep_max] = goal === 'strength' ? [6, 8] : goal === 'endurance' ? [12, 15] : [8, 12]
  return { exercise_id: e.id, equipment_id: firstEq(e, eq), sets: cardio ? 1 : 3, rep_min: timed ? null : rep_min, rep_max: timed ? null : rep_max, seconds: timed ? (cardio ? 600 : 30) : null, rest_seconds: cardio ? 0 : goal === 'strength' ? 120 : 75, notes: null }
}
const ORDER: Muscle[] = ['quads', 'back', 'chest', 'hamstrings', 'shoulders', 'core', 'glutes', 'triceps', 'biceps']
const DO: Muscle[] = ['quads', 'hamstrings', 'back', 'chest', 'shoulders', 'glutes', 'triceps', 'biceps', 'core', 'cardio']

export function quickFill(exs: Exercise[], eq: Equipment[], p: Prefs): ProgramDraft {
  const pool = exs.filter(e => usable(e, eq))
  const rank = { new: 0, some: 1, experienced: 2 }
  const fit = pool.filter(e => rank[e.revisions.find(r => r.id === e.active_revision_id)!.level] <= rank[p.experience])
  const muscles = (e: Exercise) => e.revisions.find(r => r.id === e.active_revision_id)!.primary_muscles
  const used = new Map<string, number>()
  const days = [...p.days].sort().map((weekday, d) => {
    const items: ProgramDraft['days'][0]['items'] = [], hit = new Set<Muscle>()
    const order = [...ORDER.slice((d * 3) % ORDER.length), ...ORDER.slice(0, (d * 3) % ORDER.length)]
    for (const m of order) {
      if (hit.has(m)) continue
      const c = fit.filter(e => muscles(e).includes(m) && !items.some(i => i.exercise_id === e.id)).sort((a, b) => (used.get(a.id) ?? 0) - (used.get(b.id) ?? 0))[0]
      if (!c) continue
      const next = itemFor(c, eq, p.goal)
      if (items.length && estimate([...items, next]) > p.minutes) break
      items.push(next); used.set(c.id, (used.get(c.id) ?? 0) + 1); muscles(c).forEach(x => hit.add(x))
    }
    // תרגילים גדולים קודם, ליבה בסוף
    const pos = (id: string) => DO.indexOf(muscles(fit.find(e => e.id === id)!)[0])
    items.sort((a, b) => pos(a.exercise_id) - pos(b.exercise_id))
    return { weekday, name: `אימון ${'ABCDEFG'[d]}`, items }
  }).filter(d => d.items.length)
  return { title: 'התוכנית שלי', goal: p.goal, days }
}
