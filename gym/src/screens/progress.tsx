import { useMemo, useState } from 'react'
import { MEASURES, MUSCLES, UNITS, dateHe } from '../domain/labels'
import { dayKey, done, finished, muscleSets, perWeek, records, tracks, weekStart, type Point } from '../domain/stats'
import type { Measurement } from '../domain/types'
import { useApp, useSessions } from '../ui/app'
import { Btn, Confirm, Empty, Field, Head, Icon, IconBtn, Num, Pick, Sheet } from '../ui/kit'
import { PointText } from './home'

const dm = (iso: string) => dateHe(iso, { day: 'numeric', month: 'numeric' })
export function Progress() {
  const { snap, look, go } = useApp(), all = useSessions(), ss = useMemo(() => finished(all).sort((a, b) => b.started_at.localeCompare(a.started_at)), [all]), u = snap.me.units
  const weeks = perWeek(ss, 8), top = Math.max(1, ...weeks.map(w => w.count)), tr = useMemo(() => tracks(ss, look, u), [ss, look, u]), rec = records(ss, look, u)
  const [key, setKey] = useState(''), t = tr.get(key) ?? [...tr.values()].sort((a, b) => b.points.length - a.points.length)[0]
  const [exF, setExF] = useState(''), [more, setMore] = useState(10), list = ss.filter(s => !exF || s.items.some(i => look.exOf(i.exercise_revision_id)?.id === exF && i.sets.some(w => w.state === 'completed')))
  const wk = weekStart(new Date()), ms = muscleSets(ss.filter(s => new Date(s.started_at) >= wk), look), mTop = Math.max(1, ...ms.map(m => m[1]))
  const eqName = (id: string | null) => (id ? snap.equipment.find(q => q.id === id)?.name ?? 'ציוד שהוסר' : 'משקל גוף')
  const month = ss.filter(s => dayKey(s.started_at).slice(0, 7) === dayKey(new Date()).slice(0, 7)).length
  if (!ss.length) return <main className="page"><Head title="ההתקדמות שלי" /><Empty title="כאן יופיעו האימונים שלך"><p>הגרפים והשיאים נבנים רק ממה שתתעד/י בפועל.</p><Btn act={() => go('workout')}>לאימון</Btn></Empty><Measures /></main>
  return <main className="page"><Head title="ההתקדמות שלי" sub={<><Num>{month}</Num> אימונים החודש, <Num>{ss.length}</Num> בסך הכול</>} />
    <div className="grid2 top">
      <section className="card"><h2>אימונים בשבוע</h2><div className="bars" dir="ltr" role="img" aria-label={`אימונים ב-8 השבועות האחרונים: ${weeks.map(w => w.count).join(', ')}`}>{weeks.map(w => <div key={w.start}><b>{w.count || ''}</b><i style={{ height: `${(w.count / top) * 100}%` }} /><small>{dm(w.start)}</small></div>)}</div></section>
      <section className="card"><h2>סטים לשריר השבוע</h2>{ms.length ? <div className="hbars">{ms.map(([m, n]) => <div key={m}><span>{MUSCLES[m]}</span><i><b style={{ width: `${(100 * n) / mTop}%` }} /></i><Num>{n}</Num></div>)}</div> : <p className="sub">עוד לא בוצעו סטים השבוע.</p>}<small>סט נספר פעם אחת לכל שריר עיקרי. שרירים מסייעים לא נספרים.</small></section>
    </div>
    {t && <section className="card"><h2>ביצועים בתרגיל</h2><select id="track" aria-label="בחירת תרגיל" value={key} onChange={e => setKey(e.target.value)}>{!key && <option value="">{look.ex.get(t.exercise_id)?.name} · {eqName(t.equipment_id)}</option>}{[...tr].map(([k, x]) => <option key={k} value={k}>{look.ex.get(x.exercise_id)?.name} · {eqName(x.equipment_id)}</option>)}</select><Chart pts={t.points} unit={UNITS[u]} /></section>}
    {rec.length > 0 && <section><h2>שיאים אישיים</h2><div className="list cols">{rec.slice(0, 6).map(r => <button key={r.key + r.point.at} className="row" onClick={() => go('summary', r.point.session_id)}><Icon n="star" fill /><span><b>{look.ex.get(r.exercise_id)?.name}</b><small><PointText p={r.point} /> · {dm(r.point.at)}</small></span></button>)}</div><p className="fine">שיא: המשקל הגבוה ביותר, ובמשקל שווה יותר חזרות, באותו תרגיל ועל אותו מכשיר.</p></section>}
    <section><h2>יומן אימונים</h2><select id="log-filter" aria-label="סינון לפי תרגיל" value={exF} onChange={e => setExF(e.target.value)}><option value="">כל התרגילים</option>{[...new Set([...tr.values()].map(x => x.exercise_id))].map(x => <option key={x} value={x}>{look.ex.get(x)?.name}</option>)}</select>
      <div className="list cols">{list.slice(0, more).map(s => <button key={s.id} className="row" onClick={() => go('summary', s.id)}><span><b>{s.title}</b><small>{dateHe(s.started_at)}</small><small><Num>{done(s).length}</Num> סטים · <Num>{Math.max(1, Math.round((+new Date(s.ended_at!) - +new Date(s.started_at)) / 60000))}</Num> דק׳</small></span><Icon n="next" s={18} /></button>)}</div>
      {list.length > more && <Btn v="ghost" act={() => setMore(more + 20)}>עוד אימונים</Btn>}</section>
    <Measures />
  </main>
}

function Chart({ pts, unit }: { pts: Point[]; unit: string }) {
  const kind = pts.some(p => p.weight !== null) ? 'weight' : pts.some(p => p.reps) ? 'reps' : 'seconds', name = kind === 'weight' ? `משקל (${unit})` : kind === 'reps' ? 'חזרות' : 'שניות'
  const v = pts.filter(p => p[kind] !== null).slice(-20), y = v.map(p => p[kind]!), lo = Math.min(...y), hi = Math.max(...y), pad = Math.max(1, (hi - lo) * 0.25), a = Math.max(0, lo - pad), b = hi + pad
  const W = 640, H = 220, X = (i: number) => (v.length === 1 ? W / 2 : 46 + (i * (W - 80)) / (v.length - 1)), Y = (n: number) => 20 + (1 - (n - a) / (b - a)) * (H - 60)
  return <><p className="sub">{name}, הסט הטוב בכל אימון</p><div className="chart" dir="ltr"><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${name}: מ-${y[0]} ל-${y.at(-1)}`}>
    {[lo, hi].filter((x, i, s) => s.indexOf(x) === i).map(n => <g key={n}><line x1="40" x2={W - 20} y1={Y(n)} y2={Y(n)} className="gl" /><text x="32" y={Y(n) + 5} textAnchor="end">{n}</text></g>)}
    <polyline points={v.map((p, i) => `${X(i)},${Y(p[kind]!)}`).join(' ')} className="ln" />
    {v.map((p, i) => <g key={p.session_id}><circle cx={X(i)} cy={Y(p[kind]!)} r="5"><title>{`${dm(p.at)}: ${p[kind]}${kind === 'weight' ? ` × ${p.reps}` : ''}`}</title></circle>{(i === 0 || i === v.length - 1) && <text x={X(i)} y={H - 10} textAnchor={v.length === 1 ? 'middle' : i ? 'end' : 'start'}>{dm(p.at)}</text>}</g>)}</svg></div>
    <details><summary>הנתונים בטבלה</summary><table><thead><tr><th>תאריך</th>{kind === 'weight' && <th>משקל ({unit})</th>}<th>{kind === 'seconds' ? 'שניות' : 'חזרות'}</th></tr></thead><tbody>{[...v].reverse().map(p => <tr key={p.session_id}><td>{dm(p.at)}</td>{kind === 'weight' && <td><Num>{p.weight}</Num></td>}<td><Num>{kind === 'seconds' ? p.seconds : p.reps}</Num></td></tr>)}</tbody></table></details></>
}

function Measures() {
  const { snap, repo, run, offline } = useApp(), [open, set] = useState(false), [type, setT] = useState<Measurement['type']>('weight'), [val, setV] = useState(''), [at, setAt] = useState(dayKey(new Date())), [rm, setRm] = useState<Measurement | null>(null)
  const unit = type === 'weight' ? snap.me.units : 'cm', n = Number(val), uh = (x: string) => (x === 'cm' ? 'ס״מ' : UNITS[x as 'kg'])
  if (offline) return null
  return <section><div className="h-row"><h2>מדידות</h2><Btn v="ghost" icon="plus" act={() => set(true)}>מדידה</Btn></div><p className="sub">לא חובה. רק את/ה רואה אותן.</p>
    {snap.measurements.length > 0 && <div className="list cols">{[...snap.measurements].reverse().slice(0, 12).map(m => <div key={m.id} className="row"><span><b>{MEASURES[m.type]}: <Num>{m.value}</Num> {uh(m.unit)}</b><small>{dateHe(m.measured_at, { day: 'numeric', month: 'long', year: 'numeric' })}</small></span><IconBtn n="trash" label="מחיקה" act={() => setRm(m)} /></div>)}</div>}
    {open && <Sheet title="מדידה חדשה" close={() => set(false)} foot={<Btn disabled={!(n > 0 && n < 1000) || !at} act={async () => { if (await run(() => repo.addMeasurement({ type, value: n, unit, measured_at: at }), 'נשמר')) { set(false); setV('') } }}>שמירה</Btn>}>
      <div className="field"><span>מה מודדים?</span><Pick label="סוג מדידה" all={Object.entries(MEASURES) as [Measurement['type'], string][]} value={type} set={setT} /></div>
      <Field label={`ערך (${uh(unit)})`}><input id="m-val" inputMode="decimal" dir="ltr" value={val} onChange={e => setV(e.target.value.replace(',', '.'))} /></Field><Field label="תאריך"><input id="m-at" type="date" max={dayKey(new Date())} value={at} onChange={e => setAt(e.target.value)} /></Field></Sheet>}
    {rm && <Confirm title="למחוק את המדידה?" text={`${MEASURES[rm.type]} מ־${dm(rm.measured_at)}`} yes="מחיקה" danger close={() => setRm(null)} act={() => run(() => repo.removeMeasurement(rm.id), 'נמחק')} />}
  </section>
}
