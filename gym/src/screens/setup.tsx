import { useState } from 'react'
import { usable } from '../domain/fill'
import { DAYS, GOALS, LEVELS } from '../domain/labels'
import type { Goal, Level, Prefs, Snapshot, Unit } from '../domain/types'
import { Logo, useApp } from '../ui/app'
import { Btn, Chips, Field, Pick } from '../ui/kit'

/** מה עוד חסר כדי שהחדר יעבוד. נגזר מהנתונים, לא מסימון ידני. */
export function firstOpenStep(s: Snapshot) {
  const draft = s.equipment.filter(e => e.status === 'draft').length, ready = s.exercises.filter(e => usable(e, s.equipment)).length
  const waiting = s.exercises.filter(e => e.revisions.some(r => r.status === 'pending')).length
  if (!s.equipment.some(e => e.status === 'available')) return { route: 'gym', title: 'מאשרים את הציוד', text: draft ? `${draft} פריטים מחכים לבדיקה שלך` : 'מוסיפים ומצלמים את מה שיש בחדר', cta: 'לציוד' }
  if (!ready) return { route: 'exercises', title: 'מאשרים תרגילים', text: waiting ? `${waiting} טיוטות מחכות לבדיקה` : 'מתחילים מטיוטות מוכנות או כותבים לבד', cta: 'לתרגילים' }
  if (draft) return { route: 'gym', title: draft === 1 ? 'פריט ציוד אחד מחכה לאישור' : `${draft} פריטי ציוד מחכים לאישור`, text: 'עד האישור אי אפשר לבחור אותו באימון', cta: 'לציוד' }
  return null
}

export function CreateGym() {
  const { snap, repo, run, leave } = useApp(), [name, set] = useState('')
  if (!snap.canCreateGym) return <main className="narrow"><Logo /><h1>אין לך חדר פעיל</h1><p>החשבון מחובר, אבל לא משויך לחדר כושר פעיל. בעל/ת החדר יכול/ה לשלוח לך הזמנה או להחזיר גישה.</p><Btn v="soft" act={leave}>יציאה</Btn></main>
  return <main className="narrow"><Logo /><h1>איך קוראים לחדר?</h1><p>השם יופיע לכל מי שתזמין/י. אפשר לשנות אחר כך.</p>
    <Field label="שם החדר"><input id="gym-name" value={name} maxLength={60} onChange={e => set(e.target.value)} placeholder="למשל: החדר של טל" /></Field>
    <Btn disabled={!name.trim()} act={() => run(() => repo.createGym(name.trim()))}>יצירת החדר</Btn></main>
}

export const BLANK_PREFS: Prefs = { goal: 'strength', goal2: null, experience: 'new', days: [], minutes: 45 }
export function PrefsForm({ p, set, lim, setLim, part }: { p: Prefs; set: (p: Prefs) => void; lim: string; setLim: (s: string) => void; part?: 0 | 1 }) {
  const goals = Object.entries(GOALS) as [Goal, [string, string]][]
  return <>
    {part !== 1 && <>
      <fieldset className="goals"><legend>המטרה העיקרית</legend>{goals.map(([k, [t, d]]) => <label key={k} className="goal"><input type="radio" name="goal" checked={p.goal === k} onChange={() => set({ ...p, goal: k, goal2: p.goal2 === k ? null : p.goal2 })} /><span><b>{t}</b><small>{d}</small></span></label>)}</fieldset>
      <div className="field"><span>מטרה נוספת (לא חובה)</span><Chips label="מטרה נוספת" all={goals.filter(g => g[0] !== p.goal).map(([k, [t]]) => [k, t])} value={p.goal2 ? [p.goal2] : []} set={v => set({ ...p, goal2: v.at(-1) ?? null })} /></div>
    </>}
    {part !== 0 && <>
      <div className="field"><span>ניסיון באימונים</span><Pick label="ניסיון" all={Object.entries(LEVELS) as [Level, string][]} value={p.experience} set={experience => set({ ...p, experience })} /></div>
      <div className="field"><span>באילו ימים נוח להתאמן?</span><Chips label="ימי אימון" all={DAYS.map((d, i) => [i, d])} value={p.days} set={days => set({ ...p, days: days.sort() })} /></div>
      <div className="field"><span>כמה זמן יש לאימון?</span><Pick label="זמן" all={[[30, '30 דק׳'], [45, '45 דק׳'], [60, '60 דק׳'], [75, '75 דק׳']]} value={p.minutes} set={minutes => set({ ...p, minutes })} /></div>
      <Field label="יש משהו שכדאי להיזהר איתו? (לא חובה)" hint="רק את/ה רואה את זה. זה לא נשלח לבעל החדר, למאמן או ל־AI."><textarea id="limits" rows={2} maxLength={1000} value={lim} onChange={e => setLim(e.target.value)} /></Field>
    </>}
  </>
}
export function Onboarding() {
  const { snap, repo, run } = useApp(), [step, setStep] = useState(0)
  const [name, setName] = useState(snap.me.name), [units, setUnits] = useState<Unit>(snap.me.units), [p, set] = useState<Prefs>(snap.prefs ?? BLANK_PREFS), [lim, setLim] = useState(snap.limitations), [adult, setAdult] = useState(false)
  const next = () => { setStep(step + 1); scrollTo(0, 0) }
  return <main className="narrow"><Logo /><div className="steps" aria-label={`שלב ${step + 1} מתוך 3`}>{[0, 1, 2].map(i => <i key={i} className={i <= step ? 'on' : ''} />)}</div>
    {step === 0 && <><h1>נעים להכיר</h1>
      <Field label="איך לקרוא לך?"><input id="my-name" value={name} maxLength={60} onChange={e => setName(e.target.value)} autoComplete="given-name" /></Field>
      <div className="field"><span>יחידות משקל</span><Pick label="יחידות" all={[['kg', 'ק״ג'], ['lb', 'ליברות']]} value={units} set={setUnits} /></div>
      <label className="check"><input type="checkbox" checked={adult} onChange={e => setAdult(e.target.checked)} /><span>אני בן/בת 18 ומעלה</span></label>
      <div className="note"><b>מה נשמר ומי רואה</b><p>האימונים, המדידות וההערות שלך גלויים רק לך. מאמן רואה תוכנית או אימונים רק אם תיתן/י לו גישה, ואפשר לבטל בכל רגע. אין כאן AI ושום מידע לא נשלח לספק AI.</p></div>
      <Btn disabled={!name.trim() || !adult} act={next}>המשך</Btn></>}
    {step === 1 && <><h1>מה המטרה שלך?</h1><p>תמיד אפשר לשנות.</p><PrefsForm part={0} p={p} set={set} lim={lim} setLim={setLim} /><div className="btns"><Btn act={next}>המשך</Btn><Btn v="ghost" act={() => setStep(0)}>חזרה</Btn></div></>}
    {step === 2 && <><h1>השבוע שלך</h1><PrefsForm part={1} p={p} set={set} lim={lim} setLim={setLim} /><div className="btns"><Btn disabled={!p.days.length} act={() => run(async () => { await repo.saveProfile(name.trim(), units); await repo.confirmAdult(); await repo.savePrefs(p, lim.trim()) })}>{p.days.length ? 'סיום' : 'צריך לבחור לפחות יום אחד'}</Btn><Btn v="ghost" act={() => setStep(1)}>חזרה</Btn></div></>}
  </main>
}
