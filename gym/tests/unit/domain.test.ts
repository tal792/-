import { describe, expect, it } from 'vitest'
import * as E from '../../src/domain/engine'
import * as S from '../../src/domain/stats'
import type { Exercise, Mutation, PlannedItem, Session } from '../../src/domain/types'

const p = (o: Partial<PlannedItem> = {}): PlannedItem => ({ id: 'p1', exercise_revision_id: 'r1', equipment_id: 'q1', sets: 2, rep_min: 8, rep_max: 10, seconds: null, rest_seconds: 60, notes: null, ...o })
const ex = (id: string, rev: string): Exercise => ({ id, name: id, name_en: null, aliases: [], metric: 'weight_reps', bodyweight: false, active_revision_id: rev, archived_at: null, equipment_ids: ['q1'],
  revisions: [{ id: rev, exercise_id: id, revision: 1, status: 'approved', source: 'manual', instructions: [], mistakes: [], safety: [], primary_muscles: ['back'], secondary_muscles: ['biceps'], level: 'new', approver_name: 'x', approved_at: '' }] })
const l = S.lookup([ex('e1', 'r1'), ex('e2', 'r2')])
const at = (d: string) => new Date(d + 'T10:00:00')
function workout(date: string, sets: [number, number][], eq = 'q1', unit: 'kg' | 'lb' = 'kg'): Session {
  let s = E.start({ id: 'd', name: 'A', items: [p({ sets: sets.length + 1, equipment_id: eq })] }, unit, at(date)).session
  sets.forEach(([weight, reps], i) => { s = E.complete(s, s.items[0].sets[i].id, { weight, reps }, at(date)).session })
  s = E.patchSet(s, s.items[0].sets[sets.length].id, { state: 'skipped' }).session
  return E.end(s, 'finish', at(date)).session
}

describe('מנוע אימון', () => {
  it('הקלדה נשמרת מקומית, ורק השלמה נשלחת; גרסאות רצות', () => {
    const { session, out } = E.start({ id: 'd', name: 'A', items: [p()] }, 'kg')
    expect(out.map(m => m.type)).toEqual(['start', 'item'])
    expect(session.items[0].sets.every(w => w.state === 'planned' && w.weight === null)).toBe(true)
    const id = session.items[0].sets[0].id
    const a = E.patchSet(session, id, { weight: 20 }); expect(a.out).toEqual([])
    const b = E.complete(a.session, id, { reps: 10 }); expect(b.out[0]).toMatchObject({ type: 'set', base_rev: 0, set: { weight: 20, reps: 10 } })
    const c = E.undo(b.session, id); expect(c.out[0]).toMatchObject({ base_rev: 1, set: { state: 'planned', completed_at: null } })
  })
  it('החלפה שומרת מה שבוצע ומוסיפה את מה שנשאר', () => {
    let s = E.start({ id: 'd', name: 'A', items: [p({ sets: 3 }), p()] }, 'kg').session
    s = E.complete(s, s.items[0].sets[0].id, { weight: 5, reps: 5 }).session
    s = E.replaceItem(s, s.items[0].id, 'r2', null, 'time', 'kg').session
    expect(s.items.map(i => i.state)).toEqual(['replaced', 'open', 'open'])
    expect(s.items[1].sets).toHaveLength(2); expect(s.items[1].planned.seconds).toBe(30)
    expect(S.done(s)).toHaveLength(1); expect(new Set(s.items.map(i => i.sort_order)).size).toBe(3)
  })
  it('קונפליקט: מוריד מהתור את כל הפעולות של אותו סט ומאפשר לבחור', () => {
    let s = E.start({ id: 'd', name: 'A', items: [p()] }, 'kg').session
    const id = s.items[0].sets[0].id, q: Mutation[] = []
    for (const reps of [5, 6]) { const r = E.complete(s, id, { weight: 1, reps }); s = r.session; q.push(...r.out) }
    const server = { ...s.items[0].sets[0], reps: 9, rev: 4 }
    const r = E.settle([...q, ...E.setNote(s, 'x').out], [{ id: q[0].id, status: 'conflict', set: server }])
    expect(r.queue.map(m => m.type)).toEqual(['note'])
    expect(E.resolveConflict(s, r.conflicts[0], 'mine').out[0]).toMatchObject({ base_rev: 4, set: { reps: 6 } })
    expect(E.resolveConflict(s, r.conflicts[0], 'server').session.items[0].sets[0].reps).toBe(9)
  })
  it('בנייה מחדש שולחת רק סטים שנשמרו', () => {
    const r = E.rebuild(workout('2026-12-01', [[10, 5]]))
    expect(r.out.map(m => m.type)).toEqual(['start', 'item', 'set', 'set', 'finish'])
    expect(r.out.filter(m => m.type === 'set').every(m => m.type === 'set' && m.base_rev === 0)).toBe(true)
  })
  it('אי אפשר להשלים סט בלי נתונים; משקל 0 מותר', () => {
    expect(E.canComplete('weight_reps', { weight: null, reps: 8, seconds: null })).toBe(false)
    expect(E.canComplete('weight_reps', { weight: 0, reps: 8, seconds: null })).toBe(true)
    expect(E.canComplete('time', { weight: null, reps: 8, seconds: null })).toBe(false)
  })
})

describe('חישובים', () => {
  const ss = [workout('2026-12-20', [[20, 10], [22, 8]]), workout('2026-12-22', [[22, 9]]), workout('2026-12-27', [[50, 1]], 'q2')]
  it('סט שדולג לא נספר; אימון בלי סטים לא נספר', () => {
    expect(S.done(ss[0])).toHaveLength(2)
    expect(S.finished([...ss, workout('2026-12-28', [])])).toHaveLength(3)
    expect(S.muscleSets(ss, l)).toEqual([['back', 4]])
  })
  it('שבוע מתחיל בראשון', () => expect(S.perWeek(ss, 2, at('2026-12-28'))).toEqual([{ start: '2026-12-20', count: 2 }, { start: '2026-12-27', count: 1 }]))
  it('מכשירים שונים לא מושווים; שיא רק מול רישום קודם', () => {
    expect(S.tracks(ss, l, 'kg').size).toBe(2)
    const r = S.records(ss, l, 'kg'); expect(r).toHaveLength(1); expect(r[0]).toMatchObject({ point: { weight: 22, reps: 9 }, prev: { reps: 8 } })
  })
  it('המרת יחידות', () => {
    expect(S.convert(100, 'lb', 'kg')).toBe(45.4); expect(S.convert(20, 'kg', 'lb')).toBe(44.1)
    expect([...S.tracks([workout('2026-12-20', [[100, 5]], 'q1', 'lb')], l, 'kg').values()][0].points[0].weight).toBe(45.4)
  })
  it('האימון הבא', () => {
    const d = (weekday: number, name: string) => ({ id: name, weekday, name, items: [] })
    expect(S.nextDay([d(1, 'A'), d(3, 'B')], [], at('2026-12-28'))).toMatchObject({ day: { name: 'A' }, offset: 0 })
    expect(S.nextDay([d(1, 'A'), d(3, 'B')], [workout('2026-12-28', [[1, 1]])], at('2026-12-28'))).toMatchObject({ day: { name: 'B' }, offset: 2 })
    expect(S.nextDay([d(1, 'A')], [workout('2026-12-28', [[1, 1]])], at('2026-12-28'))).toMatchObject({ day: { name: 'A' }, offset: 7 })
  })
  it('זמן משוער', () => expect(S.estimate([p({ sets: 3 }), p({ sets: 3 })])).toBe(10))
})
