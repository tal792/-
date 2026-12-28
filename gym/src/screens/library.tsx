import { useState } from 'react'
import { usable } from '../domain/fill'
import { LEVELS, MUSCLES, dateHe } from '../domain/labels'
import { starterDrafts } from '../domain/starter'
import type { Exercise, ExerciseDraft, Metric, Muscle, Level, Revision } from '../domain/types'
import { useApp } from '../ui/app'
import { Btn, Chips, Confirm, Empty, Field, Head, Icon, IconBtn, Pic, Pick, Sheet } from '../ui/kit'
import { ExPic } from './home'

const norm = (s: string) => s.toLowerCase().replace(/[-־'"״׳]/g, ' ').trim()
const match = (e: Exercise, q: string) => !norm(q) || norm(q).split(/\s+/).every(w => norm([e.name, e.name_en, ...e.aliases, ...(shown(e)?.primary_muscles ?? []).map(m => MUSCLES[m])].join(' ')).includes(w))
const shown = (e: Exercise): Revision | undefined => e.revisions.find(r => r.id === e.active_revision_id) ?? e.revisions.find(r => r.status === 'pending') ?? e.revisions[0]

function useFilter() {
  const [q, setQ] = useState(''), [m, setM] = useState<Muscle[]>([])
  const ui = <><label className="search"><Icon n="search" /><input id="ex-search" type="search" placeholder="חיפוש תרגיל או שריר" aria-label="חיפוש תרגיל או שריר" value={q} onChange={e => setQ(e.target.value)} /></label>
    <Chips label="סינון לפי שריר" all={Object.entries(MUSCLES) as [Muscle, string][]} value={m} set={v => setM(v.slice(-1))} /></>
  return { ui, on: (e: Exercise) => match(e, q) && (!m.length || !!shown(e)?.primary_muscles.includes(m[0])) }
}
const muscles = (e: Exercise) => (shown(e)?.primary_muscles ?? []).map(m => MUSCLES[m]).join(', ')

export function ExercisePicker({ title, exclude = [], first, pick, close }: { title: string; exclude?: string[]; first?: (e: Exercise) => boolean; pick: (e: Exercise) => void; close: () => void }) {
  const { snap } = useApp(), f = useFilter()
  const all = snap.exercises.filter(e => usable(e, snap.equipment) && !exclude.includes(e.id) && f.on(e))
  const list = first ? [...all.filter(first), ...all.filter(e => !first(e))] : all
  return <Sheet title={title} close={close}>{f.ui}{list.length ? <div className="list">{list.map(e => <button key={e.id} className="row" onClick={() => pick(e)}><ExPic id={e.id} /><span><b>{e.name}</b><small>{muscles(e)}{first?.(e) && ' · אותם שרירים'}</small></span><Icon n="plus" /></button>)}</div> : <Empty title="לא נמצא תרגיל מתאים"><p>מוצגים רק תרגילים מאושרים שהציוד שלהם זמין.</p></Empty>}</Sheet>
}

export function Exercises() {
  const { snap, go, repo, run } = useApp(), f = useFilter(), boss = snap.role !== 'member'
  const [tab, setTab] = useState<'on' | 'fav' | 'wait' | 'arch'>(() => (boss && !snap.exercises.some(e => e.active_revision_id) ? 'wait' : 'on')), [edit, setEdit] = useState(false)
  const wait = snap.exercises.filter(e => !e.archived_at && e.revisions.some(r => r.status === 'pending'))
  const list = { on: snap.exercises.filter(e => e.active_revision_id && !e.archived_at), fav: snap.exercises.filter(e => snap.favorites.includes(e.id) && e.active_revision_id && !e.archived_at), wait, arch: snap.exercises.filter(e => e.archived_at) }[tab].filter(f.on)
  const starters = boss ? starterDrafts(snap.equipment, snap.exercises.map(e => e.name)) : []
  return <main className="page"><Head title="ספריית תרגילים" end={boss && <Btn v="soft" icon="plus" act={() => setEdit(true)}>תרגיל</Btn>} />
    {f.ui}
    <Pick label="תצוגה" all={[['on', 'מאושרים'], ['fav', 'מועדפים'], ...(boss ? [['wait', `לאישור (${wait.length})`], ['arch', 'בארכיון']] as ['wait' | 'arch', string][] : [])]} value={tab} set={setTab} />
    {tab === 'wait' && starters.length > 0 && <div className="note"><b>{starters.length} טיוטות מוכנות לציוד שלך</b><p>הטקסטים נכתבו על ידי AI ועוד לא נבדקו על ידי איש מקצוע. הם ייכנסו לכאן כממתינים, ומתאמנים לא יראו אותם עד שתבדוק/י ותאשר/י כל אחד.</p><Btn v="soft" act={() => run(async () => { for (const s of starters) await repo.saveExercise(s) }, 'הטיוטות נוספו לרשימת הבדיקה')}>הוספה לבדיקה</Btn></div>}
    {list.length ? <div className="list cols">{list.map(e => <button key={e.id} className="row" onClick={() => go('exercise', e.id)}><ExPic id={e.id} /><span><b>{e.name}</b><small>{muscles(e)} · {LEVELS[shown(e)!.level]}</small>
      {tab === 'wait' ? <small className="warn">ממתין לבדיקה</small> : usable(e, snap.equipment) ? <small className="good">זמין בחדר</small> : <small className="warn">הציוד לא זמין</small>}</span><Icon n="next" s={18} /></button>)}</div>
      : <Empty title={tab === 'wait' ? 'אין תרגילים שמחכים לבדיקה' : tab === 'fav' ? 'עוד אין מועדפים' : tab === 'arch' ? 'הארכיון ריק' : 'לא נמצאו תרגילים'}>{tab === 'fav' && <p>לחיצה על הכוכב בדף תרגיל מוסיפה אותו לכאן.</p>}{tab === 'on' && !snap.exercises.some(e => e.active_revision_id) && <p>{boss ? 'עוברים ל"לאישור" כדי לבדוק ולאשר.' : 'מנהל החדר עוד לא אישר תרגילים.'}</p>}</Empty>}
    {edit && <ExerciseForm close={() => setEdit(false)} />}
  </main>
}

export function ExercisePage() {
  const { snap, id, repo, run, go } = useApp(), e = snap.exercises.find(x => x.id === id), boss = snap.role !== 'member'
  const [edit, setEdit] = useState(false), [appr, setAppr] = useState(false), [who, setWho] = useState(''), [sure, setSure] = useState(false), [arch, setArch] = useState(false)
  if (!e) return <main className="page"><Head title="התרגיל לא נמצא" back="exercises" /></main>
  const pend = e.revisions.find(r => r.status === 'pending'), r = (boss && pend) || shown(e)!, fav = snap.favorites.includes(e.id)
  const eqs = snap.equipment.filter(q => e.equipment_ids.includes(q.id) && q.status !== 'archived'), pic = eqs.find(q => q.media.length)
  return <main className="page ex"><Head title={e.name} back="exercises" sub={<>{e.name_en && <bdi dir="ltr">{e.name_en}</bdi>}{e.name_en && ' · '}{LEVELS[r.level]}</>} end={<IconBtn n="star" on={fav} label={fav ? 'הסרה מהמועדפים' : 'הוספה למועדפים'} act={() => run(() => repo.favorite(e.id, !fav))} />} />
    <div className="ex-grid"><div>
      {pic ? <figure className="ex-pic"><Pic k={pic.media[0].object_key} alt={pic.name} cls="big" /><figcaption>{pic.name}</figcaption></figure> : e.bodyweight && <div className="ex-pic body"><Icon n="user" s={64} /><span>תרגיל משקל גוף</span></div>}
      <p className="fine">הדגמת תנועה עוד לא קיימת לתרגיל הזה. תופיע כאן רק אחרי שתיבדק ותאושר.</p>
      <div className="muscles"><h2>שרירים</h2><div className="chips">{r.primary_muscles.map(m => <span key={m} className="tag main">{MUSCLES[m]}</span>)}{r.secondary_muscles.map(m => <span key={m} className="tag">{MUSCLES[m]}</span>)}</div><small>בכתום: עיקריים. באפור: מסייעים.</small></div>
      {eqs.length > 0 && <div className="list">{eqs.map(q => <button key={q.id} className="row" onClick={() => go('equipment', q.id)}><Pic k={q.media[0]?.thumb_key} alt={q.name} cls="thumb" /><span><b>{q.name}</b><small>{q.zone ?? 'בלי אזור'}</small>{q.status === 'available' ? <small className="good">זמין</small> : <small className="warn">לא זמין כרגע</small>}</span><Icon n="next" s={18} /></button>)}</div>}
    </div><div>
      {r.status === 'pending' && <div className="note warnbox"><b>{e.active_revision_id ? 'גרסה חדשה ממתינה לבדיקה' : 'טיוטה, ממתינה לבדיקה'}</b><p>{r.source === 'starter' ? 'הטקסט נכתב על ידי AI ולא נבדק מקצועית. ' : ''}מתאמנים {e.active_revision_id ? 'רואים בינתיים את הגרסה המאושרת.' : 'לא רואים את התרגיל עד לאישור.'}</p>
        <div className="btns"><Btn act={() => setAppr(true)}>בדיקה ואישור</Btn><Btn v="ghost" act={() => run(() => repo.reviewExercise(r.id, false, ''), 'הטיוטה נדחתה')}>דחייה</Btn></div></div>}
      <h2>איך מבצעים</h2><ol className="how">{r.instructions.map((t, i) => <li key={i}>{t}</li>)}</ol>
      {r.mistakes.length > 0 && <><h2>טעויות נפוצות</h2><ul className="dots">{r.mistakes.map((t, i) => <li key={i}>{t}</li>)}</ul></>}
      {r.safety.length > 0 && <><h2>בטיחות</h2><ul className="dots">{r.safety.map((t, i) => <li key={i}>{t}</li>)}</ul></>}
      {r.status === 'approved' && <p className="fine">אושר על ידי {r.approver_name}, {dateHe(r.approved_at!, { day: 'numeric', month: 'numeric', year: 'numeric' })}</p>}
      {boss && <div className="btns"><Btn v="soft" icon="edit" act={() => setEdit(true)}>עריכה</Btn><Btn v="ghost" act={() => (e.archived_at ? run(() => repo.archiveExercise(e.id, false), 'התרגיל חזר') : setArch(true))}>{e.archived_at ? 'החזרה מהארכיון' : 'העברה לארכיון'}</Btn></div>}
    </div></div>
    {edit && <ExerciseForm e={e} close={() => setEdit(false)} />}
    {arch && <Confirm title="להעביר לארכיון?" text="התרגיל לא יוצע בתוכניות חדשות. אימונים שכבר בוצעו נשארים בהיסטוריה." yes="לארכיון" close={() => setArch(false)} act={() => run(() => repo.archiveExercise(e.id, true), 'התרגיל בארכיון')} />}
    {appr && <Sheet title={`אישור: ${e.name}`} close={() => setAppr(false)} foot={<Btn disabled={!who.trim() || !sure} act={async () => { if (await run(() => repo.reviewExercise(r.id, true, who), 'התרגיל אושר וזמין למתאמנים')) { setAppr(false); setWho(''); setSure(false) } }}>אישור ופרסום</Btn>}>
      <p>אחרי האישור כל המתאמנים יראו את ההנחיות האלה. כדאי שמי שמאשר יהיה מאמן או איש מקצוע.</p>
      <Field label="מי בדק את התוכן?"><input id="approver" value={who} maxLength={80} onChange={x => setWho(x.target.value)} placeholder="שם מלא" /></Field>
      <label className="check"><input type="checkbox" checked={sure} onChange={x => setSure(x.target.checked)} /><span>השלבים, השרירים והציוד נבדקו ומתאימים לחדר</span></label></Sheet>}
  </main>
}

function ExerciseForm({ e, close }: { e?: Exercise; close: () => void }) {
  const { snap, repo, run, go } = useApp(), r = e && (e.revisions.find(x => x.status === 'pending') ?? shown(e))
  const [d, set] = useState<ExerciseDraft>({ id: e?.id, name: e?.name ?? '', name_en: e?.name_en ?? '', aliases: e?.aliases ?? [], metric: e?.metric ?? 'weight_reps', bodyweight: e?.bodyweight ?? false, level: r?.level ?? 'new', source: 'manual',
    instructions: r?.instructions ?? [], mistakes: r?.mistakes ?? [], safety: r?.safety ?? [], primary_muscles: r?.primary_muscles ?? [], secondary_muscles: r?.secondary_muscles ?? [], equipment_ids: e?.equipment_ids ?? [] })
  const up = (p: Partial<ExerciseDraft>) => set({ ...d, ...p }), M = Object.entries(MUSCLES) as [Muscle, string][]
  const lines = (k: 'instructions' | 'mistakes' | 'safety', label: string, hint?: string) => <Field label={label} hint={hint}><textarea id={`f-${k}`} rows={k === 'instructions' ? 5 : 3} value={d[k].join('\n')} onChange={x => up({ [k]: x.target.value.split('\n') })} /></Field>
  const problem = !d.name.trim() ? 'חסר שם' : !d.primary_muscles.length ? 'חסר שריר עיקרי' : !d.instructions.some(x => x.trim()) ? 'חסרים שלבי ביצוע' : !d.bodyweight && !d.equipment_ids.length ? 'צריך לבחור ציוד או משקל גוף' : ''
  return <Sheet title={e ? 'עריכת תרגיל' : 'תרגיל חדש'} close={close} foot={<Btn disabled={!!problem} act={async () => { let id = ''; if (await run(async () => { id = await repo.saveExercise({ ...d, instructions: d.instructions.filter(x => x.trim()), mistakes: d.mistakes.filter(x => x.trim()), safety: d.safety.filter(x => x.trim()) }) }, 'נשמר וממתין לאישור')) { close(); go('exercise', id) } }}>{problem || 'שמירה לבדיקה'}</Btn>}>
    <Field label="שם"><input id="f-name" value={d.name} maxLength={80} onChange={x => up({ name: x.target.value })} /></Field>
    <Field label="שם באנגלית"><input id="f-en" dir="ltr" value={d.name_en} maxLength={80} onChange={x => up({ name_en: x.target.value })} /></Field>
    <Field label="מילות חיפוש נוספות" hint="מופרדות בפסיק"><input id="f-alias" value={d.aliases.join(',')} onChange={x => up({ aliases: x.target.value.split(',').map(y => y.trimStart()) })} /></Field>
    {!e && <div className="field"><span>מה מודדים?</span><Pick label="מדידה" all={[['weight_reps', 'משקל וחזרות'], ['reps', 'חזרות'], ['time', 'זמן']] as [Metric, string][]} value={d.metric} set={metric => up({ metric })} /></div>}
    <div className="field"><span>ציוד מתאים</span><Chips label="ציוד" all={snap.equipment.filter(q => q.status !== 'archived').map(q => [q.id, q.name])} value={d.equipment_ids} set={equipment_ids => up({ equipment_ids })} /></div>
    <label className="check"><input type="checkbox" checked={d.bodyweight} onChange={x => up({ bodyweight: x.target.checked })} /><span>אפשר לבצע במשקל גוף, בלי ציוד</span></label>
    <div className="field"><span>שרירים עיקריים</span><Chips label="שרירים עיקריים" all={M} value={d.primary_muscles} set={v => up({ primary_muscles: v, secondary_muscles: d.secondary_muscles.filter(x => !v.includes(x)) })} /></div>
    <div className="field"><span>שרירים מסייעים</span><Chips label="שרירים מסייעים" all={M.filter(([k]) => !d.primary_muscles.includes(k))} value={d.secondary_muscles} set={secondary_muscles => up({ secondary_muscles })} /></div>
    <div className="field"><span>רמה</span><Pick label="רמה" all={Object.entries(LEVELS) as [Level, string][]} value={d.level} set={level => up({ level })} /></div>
    {lines('instructions', 'שלבי ביצוע', 'שלב בכל שורה, 3–5 שלבים')}{lines('mistakes', 'טעויות נפוצות', 'אחת בכל שורה')}{lines('safety', 'בטיחות')}
  </Sheet>
}
