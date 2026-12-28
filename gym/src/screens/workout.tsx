import { useEffect, useRef, useState } from 'react'
import * as E from '../domain/engine'
import { MUSCLES, UNITS, mmss } from '../domain/labels'
import { done, lastSets, records } from '../domain/stats'
import type { WItem, WSet } from '../domain/types'
import { useApp, useLive, useSessions } from '../ui/app'
import { Btn, Confirm, Empty, Head, Icon, IconBtn, Num, Pic, Sheet } from '../ui/kit'
import { ExPic, PointText } from './home'
import { ExercisePicker } from './library'
import { DayCard, presc } from './plan'

const useNow = (on: boolean, ms = 250) => { const [n, set] = useState(() => Date.now()); useEffect(() => { if (!on) return; const t = setInterval(() => set(Date.now()), ms); return () => clearInterval(t) }, [on, ms]); return n }

export function WorkoutPage() {
  const { snap, id, wo, go, run } = useApp(), live = useLive(), s = live.session
  const day = snap.version?.days.find(d => d.id === id), begun = useRef(false)
  const start = (d: NonNullable<typeof day>) => { if (begun.current) return; begun.current = true; const r = E.start(d, snap.me.units); wo.apply(r, { idx: 0, rest: null, conflicts: [] }); go('workout') }
  if (s?.state === 'in_progress') return <Live />
  const blocked = day?.items.filter(i => i.equipment_id && snap.equipment.find(q => q.id === i.equipment_id)?.status !== 'available') ?? []
  return <main className="page"><Head title={day ? day.name : 'אימון'} back={day ? 'plan' : undefined} />
    {live.elsewhere && <Elsewhere />}
    {day ? <><DayCard day={day} />{blocked.length > 0 && <div className="note warnbox"><b>{blocked.length} תרגילים עם ציוד שלא זמין כרגע</b><p>אפשר להתחיל, ולהחליף כל אחד מהם תוך כדי.</p></div>}<Btn icon="play" className="wide" act={() => start(day)}>מתחילים</Btn></>
      : snap.version ? <><p className="sub">מה מתאמנים עכשיו?</p><div className="grid2">{snap.version.days.map(d => <DayCard key={d.id} day={d} start={() => start(d)} />)}</div></>
        : <Empty title="עוד אין תוכנית"><p>בונים שבוע אימונים, ואז מתחילים מכאן.</p><Btn act={() => run(async () => go('plan'))}>לתוכנית</Btn></Empty>}
  </main>
}

function Live() {
  const { snap, look, wo, go, toast, offline } = useApp(), live = useLive(), s = live.session!, ss = useSessions()
  const items = E.visible(s), idx = Math.min(live.idx, items.length - 1), it = items[idx], ex = look.exOf(it.exercise_revision_id), rev = look.rev.get(it.exercise_revision_id), metric = ex?.metric ?? 'weight_reps'
  const [menu, setMenu] = useState(false), [swap, setSwap] = useState(false), [fin, setFin] = useState(false), [how, setHow] = useState(false), [note, setNote] = useState<string | null>(null), [drop, setDrop] = useState(false), [pain, setPain] = useState(false), [fix, setFix] = useState<WSet | null>(null)
  const now = useNow(true, 1000), total = items.reduce((n, i) => n + i.sets.length, 0), ok = done(s).length
  const eq = snap.equipment.find(q => q.id === it.equipment_id), cur = it.state === 'open' ? it.sets.find(w => w.state === 'planned') : undefined
  const last = lastSets(ss, look, it.exercise_revision_id, it.equipment_id)
  const goto = (i: number) => wo.set({ idx: i })
  const after = (r: E.Step) => { const v = E.visible(r.session), n = E.nextOpen({ ...r.session, items: v }, idx); return n < 0 ? idx : n }
  useEffect(() => { // המסך לא נכבה באמצע סט, אם הדפדפן תומך
    let l: { release(): Promise<void> } | undefined, off = false
    const get = () => { if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').then(x => { if (off) void x.release(); else l = x }, () => {}) }
    get(); document.addEventListener('visibilitychange', get); return () => { off = true; document.removeEventListener('visibilitychange', get); void l?.release() }
  }, [])
  const complete = (w: WSet, vals: Partial<WSet>) => { beepReady(); const r = E.complete(s, w.id, vals); const n = after(r); wo.apply(r, { idx: n }); if (E.nextOpen({ ...r.session, items: E.visible(r.session) }, 0) >= 0) wo.startRest(it.planned.rest_seconds ?? 90); else { wo.set({ rest: null }); setFin(true) } }
  const finish = async () => { wo.apply(E.end(s, 'finish'), { rest: null }); go('summary', s.id); void wo.flush() }
  return <main className="live">
    <header className="live-head"><IconBtn n="back" label="יציאה מהמסך, האימון נשמר" act={() => go('home')} /><div><b>{s.title}</b><small>תרגיל <Num>{idx + 1}</Num> מתוך <Num>{items.length}</Num> · <Num>{mmss((now - +new Date(s.started_at)) / 1000)}</Num></small></div>
      <SyncDot offline={offline} /><IconBtn n="more" label="אפשרויות" act={() => setMenu(true)} /></header>
    <nav className="segs" aria-label="תרגילים באימון">{items.map((x, i) => { const d = x.sets.filter(w => w.state === 'completed').length; return <button key={x.id} aria-current={i === idx} aria-label={`${look.exOf(x.exercise_revision_id)?.name}: ${d} מתוך ${x.sets.length} סטים`} onClick={() => goto(i)}><i style={{ width: x.state !== 'open' ? '100%' : `${(100 * d) / x.sets.length}%` }} className={x.state !== 'open' ? 'skip' : ''} /></button> })}</nav>
    {live.elsewhere && <Elsewhere />}
    <section className="now">
      <button className="now-pic" onClick={() => setHow(true)} aria-label="איך מבצעים"><Pic k={eq?.media[0]?.object_key} alt={eq?.name ?? ex?.name ?? ''} cls="fillpic" icon={metric === 'time' ? 'clock' : ex?.bodyweight ? 'user' : 'bell'} /></button>
      <div><h1>{ex?.name}</h1><p>{presc(it.planned)}</p><p className="muted">{eq?.name ?? 'משקל גוף'}{eq && eq.status !== 'available' && <span className="warn"> · לא זמין כרגע</span>}</p>{it.planned.notes && <p className="muted">{it.planned.notes}</p>}
        <div className="now-acts"><button className="link" onClick={() => setHow(true)}>איך מבצעים</button><button className="link" onClick={() => setSwap(true)}>החלפה</button></div></div>
    </section>
    {it.state !== 'open' && <div className="note"><b>{it.state === 'skipped' ? 'דילגת על התרגיל' : 'התרגיל הוחלף'}</b><p>סטים שלא בוצעו לא נספרים.</p>{it.state === 'skipped' && <Btn v="soft" act={() => wo.apply(E.setItemState(s, it.id, 'open'))}>החזרה לאימון</Btn>}</div>}
    <ol className="sets">{it.sets.map((w, i) => w.id === cur?.id
      ? <li key={w.id} className="cur"><Entry key={w.id} w={w} n={i + 1} it={it} prev={[...it.sets.slice(0, i)].reverse().find(x => x.state === 'completed')} last={last[i] ?? last.at(-1)} metric={metric} onDraft={p => wo.apply(E.patchSet(s, w.id, p))} onDone={v => complete(w, v)} onSkip={() => { const r = E.patchSet(s, w.id, { state: 'skipped' }); wo.apply(r, { idx: after(r) }) }} /></li>
      : <li key={w.id} className={w.state}><b className="sn"><Num>{i + 1}</Num></b><span>{w.state === 'completed' ? <SetText w={w} /> : w.state === 'skipped' ? 'דילוג' : last[i] ? <span className="muted">קודם: <SetText w={last[i]} /></span> : <span className="muted">—</span>}</span>
        {w.state === 'planned' ? <i className="ring" /> : <button className="link" onClick={() => setFix(w)}>תיקון</button>}{w.state === 'completed' && <span className="ok"><Icon n="check" s={20} /></span>}</li>)}</ol>
    {it.state === 'open' && <div className="btns"><Btn v="ghost" icon="plus" act={() => wo.apply(E.addSet(s, it.id, snap.me.units))}>סט נוסף</Btn>{cur && <Btn v="ghost" act={() => { const r = E.setItemState(s, it.id, 'skipped'); wo.apply(r, { idx: after(r), rest: null }) }}>דילוג על התרגיל</Btn>}</div>}
    <div className="live-nav"><Btn v="soft" disabled={idx === 0} act={() => goto(idx - 1)}>הקודם</Btn>{idx < items.length - 1 ? <button className="btn soft next" onClick={() => goto(idx + 1)}><small>הבא</small>{look.exOf(items[idx + 1].exercise_revision_id)?.name}</button> : <Btn v={cur ? 'soft' : 'main'} act={() => setFin(true)}>סיום אימון</Btn>}</div>
    {live.rest && <Rest />}

    {menu && <Sheet title={s.title} close={() => setMenu(false)}><p className="sub"><Num>{ok}</Num> מתוך <Num>{total}</Num> סטים בוצעו</p><div className="list">
      <button className="row" onClick={() => { setMenu(false); setNote(s.note ?? '') }}><Icon n="note" /><span><b>הערה לאימון</b>{s.note && <small>{s.note}</small>}</span></button>
      <button className="row" onClick={() => { setMenu(false); setFin(true) }}><Icon n="check" /><span><b>סיום אימון</b><small>גם אם לא הכול בוצע</small></span></button>
      <button className="row" onClick={() => { setMenu(false); wo.set({ rest: null }); setPain(true) }}><Icon n="alert" /><span><b>משהו כואב או לא מרגיש טוב</b></span></button>
      <button className="row" onClick={() => { setMenu(false); setDrop(true) }}><Icon n="trash" /><span><b>ביטול האימון</b><small>לא יישמר בהיסטוריה</small></span></button></div></Sheet>}
    {pain && <Sheet title="עוצרים" close={() => setPain(false)} foot={<><Btn act={finish}>סיום ושמירת מה שבוצע</Btn><Btn v="soft" act={() => setPain(false)}>חזרה לאימון</Btn></>}><p><b>כאב בחזה, קוצר נשימה חריג, עילפון או סחרחורת חזקה: מתקשרים עכשיו למד״א, 101.</b> לא נשארים לבד.</p><p>בכאב חד או חדש במפרק או בשריר מפסיקים את התרגיל. אם הוא לא עובר או חוזר, פונים לרופא/ה או לפיזיותרפיסט/ית לפני האימון הבא.</p><p className="fine">האפליקציה לא מאבחנת ולא יודעת אם בטוח להמשיך.</p></Sheet>}
    {fin && <Sheet title={ok < total ? 'לסיים כאן?' : 'כל הסטים בוצעו'} close={() => setFin(false)} foot={<><Btn act={finish} disabled={!ok}>{ok ? 'סיום ושמירה' : 'עוד לא בוצע סט'}</Btn><Btn v="soft" act={() => setFin(false)}>עוד לא</Btn></>}><p><Num>{ok}</Num> סטים בוצעו{ok < total && <> מתוך <Num>{total}</Num>. מה שלא בוצע פשוט לא ייספר</>}.</p></Sheet>}
    {drop && <Confirm title="לבטל את האימון?" text={`${ok} הסטים שרשמת לא יופיעו בהיסטוריה ובגרפים.`} yes="ביטול האימון" danger close={() => setDrop(false)} act={async () => { wo.apply(E.end(s, 'abandon'), { rest: null }); await wo.flush(); wo.clear(); go('home') }} />}
    {note !== null && <Sheet title="הערה לאימון" close={() => setNote(null)} foot={<Btn act={() => { wo.apply(E.setNote(s, note.trim())); setNote(null) }}>שמירה</Btn>}><textarea id="wo-note" aria-label="הערה" rows={4} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} /></Sheet>}
    {swap && <ExercisePicker title={`במקום ${ex?.name}`} exclude={items.filter(i => i.state === 'open').map(i => look.exOf(i.exercise_revision_id)?.id ?? '')} first={e => !!look.rev.get(e.active_revision_id!)?.primary_muscles.some(m => rev?.primary_muscles.includes(m))} close={() => setSwap(false)}
      pick={e => { const q = snap.equipment.find(x => x.status === 'available' && e.equipment_ids.includes(x.id)); const r = E.replaceItem(s, it.id, e.active_revision_id!, q?.id ?? null, e.metric, snap.me.units); const v = E.visible(r.session); wo.apply(r, { idx: v.findIndex(x => look.exOf(x.exercise_revision_id)?.id === e.id && x.state === 'open'), rest: null }); setSwap(false); toast('התרגיל הוחלף באימון הזה בלבד') }} />}
    {how && ex && rev && <Sheet title={ex.name} close={() => setHow(false)}>{eq?.media[0] && <Pic k={eq.media[0].object_key} alt={eq.name} cls="big" />}<p className="sub">{rev.primary_muscles.map(m => MUSCLES[m]).join(', ')}</p><ol className="how">{rev.instructions.map((t, i) => <li key={i}>{t}</li>)}</ol>{rev.mistakes.length > 0 && <><h3>טעויות נפוצות</h3><ul className="dots">{rev.mistakes.map((t, i) => <li key={i}>{t}</li>)}</ul></>}{rev.safety.length > 0 && <><h3>בטיחות</h3><ul className="dots">{rev.safety.map((t, i) => <li key={i}>{t}</li>)}</ul></>}</Sheet>}
    {fix && <FixSet w={fix} metric={metric} close={() => setFix(null)} save={p => wo.apply(E.patchSet(s, fix.id, p))} />}
    {live.conflicts[0] && <Clash />}
  </main>
}

export function SetText({ w }: { w: WSet }) {
  return <>{w.seconds !== null && !w.reps ? <><Num>{w.seconds}</Num> שנ׳</> : w.weight !== null ? <><Num>{w.weight}</Num> {UNITS[w.unit]} × <Num>{w.reps}</Num></> : <><Num>{w.reps}</Num> חזרות</>}{w.rpe && <small> · מאמץ <Num>{w.rpe}</Num></small>}</>
}

/** הזנת הסט הנוכחי. הערכים מהפעם הקודמת הם הצעה בלבד, ונרשמים רק בלחיצה על "סט בוצע". */
function Entry({ w, n, it, prev, last, metric, onDraft, onDone, onSkip }: { w: WSet; n: number; it: WItem; prev?: WSet; last?: WSet; metric: string; onDraft: (p: Partial<WSet>) => void; onDone: (p: Partial<WSet>) => void; onSkip: () => void }) {
  const { snap } = useApp(), src = prev ?? last, sameUnit = src?.unit === w.unit
  const [weight, setW] = useState(w.weight ?? (sameUnit ? src?.weight : null) ?? null), [reps, setR] = useState(w.reps ?? src?.reps ?? it.planned.rep_min ?? null), [sec, setS] = useState(w.seconds ?? src?.seconds ?? it.planned.seconds ?? null)
  const [rpe, setRpe] = useState<number | null>(w.rpe), [showRpe, setShow] = useState(!!w.rpe), [from, setFrom] = useState<number | null>(null), now = useNow(from !== null)
  const vals = metric === 'time' ? { seconds: from !== null ? Math.round((now - from) / 1000) : sec } : metric === 'reps' ? { reps } : { weight, reps }, full = { weight: null, reps: null, seconds: null, ...vals }
  const step = snap.me.units === 'kg' ? 2.5 : 5
  return <div className="entry"><div className="entry-top"><b>סט <Num>{n}</Num></b>{last && <small>בפעם הקודמת: <PointText p={last} /></small>}</div>
    <div className="dials">
      {metric === 'weight_reps' && <Dial label={UNITS[w.unit]} v={weight} step={step} set={v => { setW(v); onDraft({ weight: v }) }} dec />}
      {metric !== 'time' && <Dial label="חזרות" v={reps} step={1} set={v => { setR(v); onDraft({ reps: v }) }} />}
      {metric === 'time' && <Dial label="שניות" v={full.seconds} step={5} set={v => { setFrom(null); setS(v); onDraft({ seconds: v }) }} />}
    </div>
    {showRpe && <div className="rpe" role="radiogroup" aria-label="מאמץ, 1 קל עד 10 מקסימלי"><small>כמה קשה זה היה? 1 קל, 10 הכי קשה</small><div>{[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(x => <button key={x} role="radio" aria-checked={rpe === x} onClick={() => setRpe(rpe === x ? null : x)}>{x}</button>)}</div></div>}
    <Btn icon="check" className="wide done-btn" disabled={!E.canComplete(metric as 'time', full)} act={() => onDone({ ...vals, rpe })}>{metric === 'weight_reps' && weight === null ? 'צריך להזין משקל' : 'סט בוצע'}</Btn>
    <div className="entry-more">{metric === 'time' && <button className="link" onClick={() => { if (from === null) setFrom(Date.now()); else { setS(Math.round((Date.now() - from) / 1000)); setFrom(null) } }}>{from === null ? 'הפעלת שעון' : 'עצירת השעון'}</button>}{!showRpe && <button className="link" onClick={() => setShow(true)}>דירוג מאמץ</button>}<button className="link" onClick={onSkip}>דילוג על הסט</button></div>
  </div>
}
function Dial({ label, v, set, step, dec }: { label: string; v: number | null; set: (n: number | null) => void; step: number; dec?: boolean }) {
  const [txt, setTxt] = useState<string | null>(null)
  const move = (d: number) => { setTxt(null); set(Math.max(0, Math.round(((v ?? 0) + d) * 100) / 100)) }
  return <div className="dial"><IconBtn n="plus" label={`${label}: הוספת ${step}`} act={() => move(step)} />
    <label><input inputMode={dec ? 'decimal' : 'numeric'} aria-label={label} dir="ltr" value={txt ?? v ?? ''} placeholder="—" onFocus={e => e.target.select()} onChange={e => { const t = e.target.value.replace(',', '.'); if (!/^\d{0,4}(\.\d{0,2})?$/.test(t)) return; setTxt(t); set(t === '' ? null : +t) }} onBlur={() => setTxt(null)} /><span>{label}</span></label>
    <IconBtn n="minus" label={`${label}: הפחתת ${step}`} act={() => move(-step)} /></div>
}
export function FixSet({ w, metric, save, close }: { w: WSet; metric: string; save: (p: Partial<WSet>) => unknown; close: () => void }) {
  const [v, set] = useState({ weight: w.weight, reps: w.reps, seconds: w.seconds })
  return <Sheet title="תיקון סט" close={close} foot={<><Btn disabled={!E.canComplete(metric as 'time', v)} act={async () => { await save({ ...v, state: 'completed', completed_at: w.completed_at ?? new Date().toISOString() }); close() }}>שמירה</Btn><Btn v="ghost" act={async () => { await save(w.state === 'completed' ? { state: 'skipped', completed_at: null } : { state: 'planned', completed_at: null }); close() }}>{w.state === 'completed' ? 'הסט לא בוצע' : 'החזרת הסט'}</Btn></>}>
    <div className="dials">{metric === 'weight_reps' && <Dial label={UNITS[w.unit]} v={v.weight} step={w.unit === 'kg' ? 2.5 : 5} dec set={weight => set({ ...v, weight })} />}{metric !== 'time' ? <Dial label="חזרות" v={v.reps} step={1} set={reps => set({ ...v, reps })} /> : <Dial label="שניות" v={v.seconds} step={5} set={seconds => set({ ...v, seconds })} />}</div></Sheet>
}

let audio: AudioContext | undefined
const beepReady = () => { try { audio ??= new AudioContext(); void audio.resume() } catch { /* אין שמע */ } }
function beep() {
  try { if (audio) [0, 0.22].forEach(d => { const o = audio!.createOscillator(), g = audio!.createGain(); o.frequency.value = 880; g.gain.setValueAtTime(0.18, audio!.currentTime + d); g.gain.exponentialRampToValueAtTime(0.001, audio!.currentTime + d + 0.18); o.connect(g).connect(audio!.destination); o.start(audio!.currentTime + d); o.stop(audio!.currentTime + d + 0.2) }) } catch { /* אין שמע */ }
  navigator.vibrate?.([120, 80, 120])
}
/** הטיימר נגזר ממועד יעד, ולכן נכון גם אחרי נעילת מסך או רענון */
function Rest() {
  const { wo } = useApp(), r = useLive().rest!, now = useNow(true), left = Math.ceil((r.until - now) / 1000), rang = useRef(left <= 0)
  useEffect(() => { if (left <= 0 && !rang.current) { rang.current = true; beep() } if (left > 0) rang.current = false }, [left])
  return <aside className={`rest ${left <= 0 ? 'over' : ''}`} role="timer" aria-label="מנוחה"><i style={{ width: `${Math.max(0, Math.min(100, (100 * left) / r.total))}%` }} />
    {left > 0 ? <><button onClick={() => wo.shiftRest(-15)}>−15</button><div><strong><Num>{mmss(left)}</Num></strong><small>מנוחה</small></div><button onClick={() => wo.shiftRest(15)}>+15</button><button className="skip" onClick={() => wo.set({ rest: null })}>דילוג</button></>
      : <><div className="grow"><strong className="t">המנוחה הסתיימה</strong><small>ממשיכים כשמוכנים</small></div><button className="skip" onClick={() => wo.set({ rest: null })}>סגירה</button></>}</aside>
}
function SyncDot({ offline }: { offline: boolean }) {
  const { wo, repo } = useApp(), l = useLive(); if (repo.kind !== 'cloud' && repo.kind !== 'host') return null
  const wait = l.queue.length
  return <button className={`sync ${wait ? 'wait' : ''}`} onClick={() => void wo.retry()} title={l.error ?? ''}><Icon n="cloud" s={18} /><small>{l.error || offline ? 'שמור בטלפון' : wait ? 'שומר…' : 'נשמר'}</small></button>
}
function Elsewhere() {
  const { wo, repo, toast } = useApp(), l = useLive()
  return <Sheet title="יש אימון פתוח במכשיר אחר"><p>אפשר לתעד אימון אחד בכל פעם. מה עושים עם האימון שהתחיל כאן?</p><div className="btns col">
    <Btn act={async () => { const o = (await repo.load()).sessions.find(x => x.id === l.elsewhere); if (o) wo.adopt(o); else toast('האימון השני כבר נסגר. נסו שוב.', true) }}>להמשיך את האימון הפתוח {l.session && done(l.session).length > 0 && `(${done(l.session).length} הסטים שנרשמו כאן יימחקו)`}</Btn>
    <Btn v="soft" act={async () => { try { await wo.keepMine() } catch { toast('אין חיבור. נסו שוב.', true) } }}>לסיים אותו כמו שהוא, ולהמשיך כאן</Btn></div></Sheet>
}
function Clash() {
  const { wo } = useApp(), l = useLive(), c = l.conflicts[0], mine = l.session?.items.flatMap(i => i.sets).find(w => w.id === c.set_id)
  return <Sheet title="הסט הזה עודכן במכשיר אחר"><p>איזו גרסה לשמור?</p><div className="btns col">{mine && <Btn act={() => wo.resolve(c, 'mine')}>מה שרשום כאן: {mine.state === 'completed' ? <SetText w={mine} /> : 'לא בוצע'}</Btn>}<Btn v="soft" act={() => wo.resolve(c, 'server')}>מה ששמור בשרת: {c.server.state === 'completed' ? <SetText w={c.server} /> : 'לא בוצע'}</Btn></div></Sheet>
}

export function Summary() {
  const { id, look, wo, repo, run, go, snap } = useApp(), ss = useSessions(), live = useLive(), s = ss.find(x => x.id === id)
  const [note, setNote] = useState<string | null>(null), [fix, setFix] = useState<{ w: WSet; m: string } | null>(null), [recent] = useState(() => !!s && Date.now() - +new Date(s.ended_at ?? 0) < 6e5), fresh = recent || live.session?.id === id
  if (!s) return <main className="page"><Head title="האימון לא נמצא" back="progress" /></main>
  const send = async (r: E.Step) => { if (live.session?.id === s.id) { wo.apply(r); await wo.flush() } else await run(async () => { const x = await repo.sync(r.out); if (x.some(y => y.status !== 'ok')) throw new Error('conflict') }, 'עודכן') }
  const d = done(s), items = E.visible(s), full = items.filter(i => i.sets.some(w => w.state === 'completed')), miss = items.length - full.length, prs = records(ss, look, snap.me.units).filter(r => r.point.session_id === s.id)
  return <main className="page"><Head title={fresh ? 'כל הכבוד' : s.title} back={fresh ? undefined : 'progress'} sub={`${s.title} · ${new Date(s.started_at).toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' })}`} />
    <div className="sum3"><div><strong><Num>{Math.max(1, Math.round((+new Date(s.ended_at!) - +new Date(s.started_at)) / 60000))}</Num></strong><span>דקות</span></div><div><strong><Num>{d.length}</Num></strong><span>סטים</span></div><div><strong><Num>{full.length}</Num></strong><span>תרגילים</span></div></div>
    {live.session?.id === id && live.queue.length > 0 && (repo.kind === 'cloud' || repo.kind === 'host') && <div className="note"><b>שמור בטלפון</b><p>יעלה לחשבון כשתהיה רשת.</p><Btn v="soft" act={() => wo.retry()}>ניסיון עכשיו</Btn></div>}
    {prs.length > 0 && <section className="pr"><h2>שיאים חדשים</h2>{prs.map(p => <p key={p.key}><Icon n="star" fill s={18} /><b>{look.ex.get(p.exercise_id)?.name}</b> <span><PointText p={p.point} /></span> <small>הקודם: <PointText p={p.prev} /></small></p>)}</section>}
    <section className="log">{full.map(i => { const e = look.exOf(i.exercise_revision_id); return <article key={i.id}><ExPic id={e?.id ?? ''} eq={i.equipment_id} /><div><b>{e?.name}</b><ul>{i.sets.filter(w => w.state === 'completed').map(w => <li key={w.id}><button className="setchip" title="תיקון" onClick={() => setFix({ w, m: e?.metric ?? 'weight_reps' })}><SetText w={w} /></button></li>)}</ul></div></article> })}</section>
    {miss > 0 && <p className="sub">{miss === 1 ? 'תרגיל אחד לא בוצע' : `${miss} תרגילים לא בוצעו`}, ולא נספר בסיכום.</p>}
    <div className="field"><span>איך הרגיש האימון?</span><textarea id="sum-note" rows={2} maxLength={1000} value={note ?? s.note ?? ''} onChange={e => setNote(e.target.value)} /></div>
    <div className="btns">{note !== null && note !== (s.note ?? '') && <Btn v="soft" act={async () => { await send(E.setNote(s, note.trim())); setNote(null) }}>שמירת הערה</Btn>}<Btn act={() => go(fresh ? 'home' : 'progress')}>{fresh ? 'חזרה לבית' : 'חזרה ליומן'}</Btn></div>
    <p className="fine">לחיצה על סט מאפשרת לתקן טעות. הערך הקודם נשמר בהיסטוריית השינויים.</p>
    {fix && <FixSet w={fix.w} metric={fix.m} close={() => setFix(null)} save={p => send(E.patchSet(s, fix.w.id, p))} />}
  </main>
}
