import { useEffect, useState } from 'react'
import { kv } from '../data/kv'
import { itemFor, quickFill, usable } from '../domain/fill'
import { DAYS, DAYS1, GOALS, MUSCLES, dur } from '../domain/labels'
import { dayKey, estimate, finished, weekStart } from '../domain/stats'
import type { Goal, PlannedItem, ProgramDraft, Version } from '../domain/types'
import { useApp, useSessions } from '../ui/app'
import { Btn, Confirm, Empty, Field, Head, Icon, IconBtn, Num, Pick, Sheet } from '../ui/kit'
import { ExPic } from './home'
import { ExercisePicker } from './library'

export const presc = (i: Partial<PlannedItem>) => `${i.sets ?? 0} × ${i.seconds ? dur(i.seconds) : i.rep_min === i.rep_max ? `${i.rep_min} חזרות` : `\u2066${i.rep_min}–${i.rep_max}\u2069 חזרות`}`

export function DayCard({ day, start }: { day: Version['days'][0]; start?: () => void }) {
  const { look, snap, go } = useApp(), [open, set] = useState(false)
  const muscles = [...new Set(day.items.flatMap(i => look.rev.get(i.exercise_revision_id)?.primary_muscles ?? []))]
  return <article className="day">
    <button className="day-head" aria-expanded={open} onClick={() => set(!open)}><ExPic id={look.exOf(day.items[0].exercise_revision_id)?.id ?? ''} eq={day.items[0].equipment_id} />
      <span><b>{day.name}</b><small>יום {DAYS[day.weekday]} · {day.items.length} תרגילים · כ־{estimate(day.items)} דק׳</small><small>{muscles.map(m => MUSCLES[m]).join(', ')}</small></span><Icon n={open ? 'up' : 'down'} /></button>
    {open && <ol className="items">{day.items.map(i => { const e = look.exOf(i.exercise_revision_id), q = snap.equipment.find(x => x.id === i.equipment_id); return <li key={i.id}>
      <button onClick={() => e && go('exercise', e.id)}><b>{e?.name}</b><small>{presc(i)}{i.rest_seconds > 0 && ` · מנוחה ${dur(i.rest_seconds)}`}</small><small>{q?.name ?? 'משקל גוף'}{q && q.status !== 'available' && <em className="warn"> · הציוד לא זמין כרגע, אפשר להחליף באימון</em>}</small>{i.notes && <small>{i.notes}</small>}</button></li> })}</ol>}
    {start && <Btn v={open ? 'main' : 'soft'} icon="play" act={start}>התחל אימון</Btn>}
  </article>
}

export function Plan() {
  const { snap, go, repo, run, look } = useApp(), ss = useSessions(), v = snap.version
  const [view, setView] = useState<string | null>(null)
  const start = weekStart(new Date()), did = new Set(finished(ss).map(s => dayKey(s.started_at)))
  return <main className="page"><Head title="התוכנית שלי" end={v && <Btn v="soft" icon="edit" act={() => go('planedit')}>עריכה</Btn>} />
    {snap.proposals.map(p => <section key={p.id} className="proposal"><small>הצעה מ{snap.people.find(x => x.id === p.created_by)?.name ?? 'המאמן'}</small><h2>{p.title}</h2><p>{p.days.length} אימונים בשבוע, {p.days.flatMap(d => d.items).length} תרגילים. התוכנית הנוכחית נשארת עד לאישור, והיסטוריית האימונים לא משתנה.</p>
      {view === p.id && p.days.map(d => <DayCard key={d.id} day={d} />)}
      <div className="btns"><Btn act={() => run(() => repo.respondProgram(p.id, true), 'התוכנית החדשה פעילה')}>אישור</Btn><Btn v="soft" act={() => setView(view === p.id ? null : p.id)}>{view === p.id ? 'הסתרה' : 'לראות הכול'}</Btn><Btn v="ghost" act={() => run(() => repo.respondProgram(p.id, false), 'ההצעה נדחתה')}>לא מתאים</Btn></div></section>)}
    {!v ? <Empty title="עוד אין תוכנית"><p>{snap.exercises.some(e => usable(e, snap.equipment)) ? 'אפשר לבנות לבד, או להתחיל ממילוי מהיר ולערוך.' : 'קודם צריך ציוד זמין ותרגילים מאושרים בחדר.'}</p><Btn disabled={!snap.exercises.some(e => usable(e, snap.equipment))} act={() => go('planedit')}>בנה תוכנית</Btn></Empty> : <>
      <div className="week" role="list" aria-label="השבוע">{DAYS1.map((d, i) => { const x = new Date(start); x.setDate(x.getDate() + i); const on = v.days.some(y => y.weekday === i), ok = did.has(dayKey(x)), today = dayKey(x) === dayKey(new Date())
        return <div role="listitem" key={i} className={`${on ? 'on' : ''} ${ok ? 'did' : ''} ${today ? 'today' : ''}`} aria-label={`יום ${DAYS[i]}${on ? ', יום אימון' : ', מנוחה'}${ok ? ', בוצע' : ''}`}><span>{d}</span><b><Num>{x.getDate()}</Num></b>{ok ? <Icon n="check" s={14} /> : <i />}</div> })}</div>
      <p className="sub">{v.title}{v.goal && ` · ${GOALS[v.goal][0]}`} · גרסה <Num>{v.version}</Num>{v.source === 'trainer' && ' · נבנתה על ידי המאמן'}</p>
      <div className="grid2">{v.days.map(d => <DayCard key={d.id} day={d} start={() => go('workout', d.id)} />)}</div>
      {v.days.some(d => d.items.some(i => { const e = look.exOf(i.exercise_revision_id); return e && e.active_revision_id !== i.exercise_revision_id })) && <p className="fine">חלק מהתרגילים עודכנו מאז שנבנתה התוכנית. שמירה בעריכה תעבור להנחיות החדשות.</p>}
    </>}
  </main>
}

const toDraft = (v: Version, exOf: (r: string) => { id: string } | undefined): ProgramDraft => ({ title: v.title, goal: v.goal, days: v.days.map(d => ({ weekday: d.weekday, name: d.name,
  items: d.items.flatMap(({ id: _, exercise_revision_id, ...i }) => { const e = exOf(exercise_revision_id); return e ? [{ exercise_id: e.id, equipment_id: i.equipment_id, sets: i.sets, rep_min: i.rep_min, rep_max: i.rep_max, seconds: i.seconds, rest_seconds: i.rest_seconds, notes: i.notes }] : [] }) })) })

/** עורך תוכנית: לעצמי, או הצעה למתאמן שנתן גישה (id = המתאמן) */
export function PlanEdit() {
  const { snap, look, repo, run, go, id } = useApp()
  const t = snap.trainees.find(x => x.id === id), base = t ? t.pending ?? t.version : snap.version, prefs = t ? t.prefs : snap.prefs
  const key = `draft-${repo.kind}-${snap.me.id}-${id || 'me'}`
  const fresh = (): ProgramDraft => base ? toDraft(base, look.exOf) : { title: 'התוכנית שלי', goal: prefs?.goal ?? null, days: [] }
  const [d, setD] = useState<ProgramDraft>(fresh), [saved, setSaved] = useState(false), [add, setAdd] = useState<number | null>(null), [edit, setEdit] = useState<[number, number] | null>(null), [ask, setAsk] = useState(false)
  useEffect(() => { void kv.get<ProgramDraft>(key).then(x => { if (x) { setD(x); setSaved(true) } }) }, [key])
  const set = (n: ProgramDraft) => { setD(n); setSaved(true); void kv.set(key, n) }
  const mapDay = (i: number, f: (x: ProgramDraft['days'][0]) => ProgramDraft['days'][0]) => set({ ...d, days: d.days.map((x, j) => (j === i ? f(x) : x)) })
  const bad = (it: ProgramDraft['days'][0]['items'][0]) => { const e = look.ex.get(it.exercise_id); return !e || !usable(e, snap.equipment) ? 'התרגיל לא זמין כרגע' : it.equipment_id ? (snap.equipment.find(q => q.id === it.equipment_id)?.status !== 'available' || !e.equipment_ids.includes(it.equipment_id) ? 'הציוד לא זמין' : '') : e.bodyweight ? '' : 'צריך לבחור ציוד' }
  const problem = !d.title.trim() ? 'חסר שם לתוכנית' : !d.days.length ? 'צריך לפחות יום אחד' : d.days.some(x => !x.items.length) ? 'יש יום בלי תרגילים' : d.days.some(x => !x.name.trim()) ? 'חסר שם לאימון' : d.days.some(x => x.items.some(bad)) ? 'יש תרגיל שצריך להחליף' : ''
  const back = t ? 'admin' : 'plan'
  const save = async () => { if (await run(() => repo.saveProgram(t?.id ?? snap.me.id, d), t ? 'ההצעה נשלחה לאישור' : 'התוכנית נשמרה')) { await kv.del(key); go(back) } }
  const free = [0, 1, 2, 3, 4, 5, 6].filter(w => !d.days.some(x => x.weekday === w))
  const cur = edit && d.days[edit[0]]?.items[edit[1]], curEx = cur && look.ex.get(cur.exercise_id)
  if (id && !t) return <main className="page"><Head title="אין גישה" back="admin" /><p>המתאמן לא נתן גישה לתוכנית, או שביטל אותה.</p></main>
  return <main className="page edit"><Head title={t ? `הצעה ל${t.name}` : 'עריכת תוכנית'} back={back} sub={t ? 'תיכנס לתוקף רק אחרי אישור המתאמן' : saved ? 'יש שינויים שעוד לא נשמרו בתוכנית' : undefined} />
    <div className="form2"><Field label="שם התוכנית"><input id="plan-title" value={d.title} maxLength={80} onChange={e => set({ ...d, title: e.target.value })} /></Field>
      <Field label="מטרה"><select id="plan-goal" value={d.goal ?? ''} onChange={e => set({ ...d, goal: (e.target.value || null) as Goal | null })}><option value="">בלי</option>{Object.entries(GOALS).map(([k, [x]]) => <option key={k} value={k}>{x}</option>)}</select></Field></div>
    {!d.days.length && prefs && <div className="note"><b>מילוי מהיר</b><p>ממלא {prefs.days.length} ימים מתרגילים מאושרים ומציוד זמין, לפי הזמן והניסיון שהוגדרו. אלה כללים קבועים, לא AI ולא ייעוץ אישי, אז כדאי לעבור ולערוך.</p><Btn v="soft" act={() => { const q = quickFill(snap.exercises, snap.equipment, prefs); set({ ...q, title: d.title }) }}>מילוי מהיר</Btn></div>}
    <div className="grid2">{d.days.map((x, i) => <section key={i} className="eday">
      <div className="eday-head"><input id={`day-name-${i}`} aria-label="שם האימון" value={x.name} maxLength={60} onChange={e => mapDay(i, y => ({ ...y, name: e.target.value }))} />
        <select id={`day-wd-${i}`} aria-label="יום בשבוע" value={x.weekday} onChange={e => { const w = +e.target.value; set({ ...d, days: d.days.map((y, j) => (j === i ? { ...y, weekday: w } : y.weekday === w ? { ...y, weekday: x.weekday } : y)).sort((a, b) => a.weekday - b.weekday) }) }}>{DAYS.map((n, w) => <option key={w} value={w}>{n}{!free.includes(w) && w !== x.weekday ? ' (החלפה)' : ''}</option>)}</select>
        <IconBtn n="trash" label={`מחיקת ${x.name}`} act={() => set({ ...d, days: d.days.filter((_, j) => j !== i) })} /></div>
      {x.items.length > 0 && <small>כ־{estimate(x.items)} דק׳</small>}
      <ol className="eitems">{x.items.map((it, j) => <li key={j} className={bad(it) ? 'bad' : ''}><button className="grow" onClick={() => setEdit([i, j])}><b>{look.ex.get(it.exercise_id)?.name ?? 'תרגיל שהוסר'}</b><small>{presc(it)}</small>{bad(it) && <small className="warn">{bad(it)}</small>}</button>
        <IconBtn n="up" label="הזזה למעלה" act={() => j && mapDay(i, y => { const n = [...y.items]; [n[j - 1], n[j]] = [n[j], n[j - 1]]; return { ...y, items: n } })} />
        <IconBtn n="x" label="הסרה" act={() => mapDay(i, y => ({ ...y, items: y.items.filter((_, k) => k !== j) }))} /></li>)}</ol>
      <Btn v="ghost" icon="plus" act={() => setAdd(i)}>הוספת תרגיל</Btn></section>)}</div>
    {free.length > 0 && <Btn v="soft" icon="plus" act={() => { const w = prefs?.days.find(y => free.includes(y)) ?? free[0]; set({ ...d, days: [...d.days, { weekday: w, name: `אימון ${'ABCDEFG'[d.days.length]}`, items: [] }].sort((a, b) => a.weekday - b.weekday) }) }}>הוספת יום אימון</Btn>}
    <div className="savebar"><Btn disabled={!!problem} act={save}>{problem || (t ? 'שליחה לאישור' : 'שמירת התוכנית')}</Btn>{saved && <Btn v="ghost" act={() => setAsk(true)}>ביטול שינויים</Btn>}</div>
    {add !== null && <ExercisePicker title="הוספת תרגיל" exclude={d.days[add].items.map(y => y.exercise_id)} close={() => setAdd(null)} pick={e => { mapDay(add, y => ({ ...y, items: [...y.items, itemFor(e, snap.equipment, d.goal)] })); setAdd(null) }} />}
    {edit && cur && curEx && <ItemSheet key={edit.join()} it={cur} name={curEx.name} eqs={snap.equipment.filter(q => q.status === 'available' && curEx.equipment_ids.includes(q.id)).map(q => [q.id, q.name])} body={curEx.bodyweight} close={() => setEdit(null)} set={n => mapDay(edit[0], y => ({ ...y, items: y.items.map((z, k) => (k === edit[1] ? n : z)) }))} />}
    {ask && <Confirm title="לבטל את השינויים?" text="נחזור לתוכנית השמורה האחרונה." yes="ביטול השינויים" danger close={() => setAsk(false)} act={async () => { await kv.del(key); setD(fresh()); setSaved(false) }} />}
  </main>
}
type Item = ProgramDraft['days'][0]['items'][0]
function ItemSheet({ it, name, eqs, body, set, close }: { it: Item; name: string; eqs: [string, string][]; body: boolean; set: (i: Item) => void; close: () => void }) {
  const [v, s] = useState(it), up = (p: Partial<Item>) => s({ ...v, ...p })
  return <Sheet title={name} close={close} foot={<Btn act={() => { set(v.rep_min !== null && v.rep_max! < v.rep_min ? { ...v, rep_max: v.rep_min } : v); close() }}>אישור</Btn>}>
    {(eqs.length > 1 || body) && eqs.length > 0 && <div className="field"><span>ציוד</span><Pick label="ציוד" all={[...(body ? [['', 'משקל גוף'] as [string, string]] : []), ...eqs]} value={v.equipment_id ?? ''} set={q => up({ equipment_id: q || null })} /></div>}
    <Step label="סטים" v={v.sets} min={1} max={12} set={sets => up({ sets })} />
    {v.seconds !== null ? <Step label="משך (שניות)" v={v.seconds} min={5} max={7200} step={v.seconds >= 120 ? 60 : 5} set={seconds => up({ seconds })} /> : <><Step label="חזרות, מ־" v={v.rep_min!} min={1} max={100} set={rep_min => up({ rep_min })} /><Step label="עד" v={v.rep_max!} min={1} max={100} set={rep_max => up({ rep_max })} /></>}
    <Step label="מנוחה (שניות)" v={v.rest_seconds} min={0} max={600} step={15} set={rest_seconds => up({ rest_seconds })} />
    <Field label="הערה (לא חובה)"><input id="item-note" maxLength={300} value={v.notes ?? ''} onChange={e => up({ notes: e.target.value || null })} /></Field>
  </Sheet>
}
export function Step({ label, v, set, min, max, step = 1 }: { label: string; v: number; set: (n: number) => void; min: number; max: number; step?: number }) {
  const c = (n: number) => set(Math.min(max, Math.max(min, Math.round(n * 100) / 100)))
  return <div className="stepper"><span>{label}</span><div><IconBtn n="minus" label={`${label} פחות`} act={() => c(v - step)} /><input type="number" inputMode="numeric" aria-label={label} value={v} onChange={e => c(+e.target.value || min)} /><IconBtn n="plus" label={`${label} יותר`} act={() => c(v + step)} /></div></div>
}
