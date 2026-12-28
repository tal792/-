import { useEffect, useState } from 'react'
import { kv } from '../data/kv'
import { GOALS, LEVELS, ROLES, dateHe } from '../domain/labels'
import { finished } from '../domain/stats'
import type { Invitation, Person, Prefs, Role, Scope, Unit } from '../domain/types'
import { packKey, useApp, useLive } from '../ui/app'
import { Btn, Chips, Confirm, Field, Head, Icon, IconBtn, Num, Pic, Pick, Sheet } from '../ui/kit'
import { PhotoSheet } from './gym'
import { BLANK_PREFS, PrefsForm } from './setup'

export function More() {
  const { snap, go } = useApp(), boss = snap.role !== 'member'
  const L = ([['gym', 'bell', 'הציוד בחדר', snap.gym!.name], ['exercises', 'search', 'ספריית תרגילים', 'חיפוש, מועדפים והנחיות'], ['profile', 'user', 'פרופיל והגדרות', 'מטרה, פרטיות, ייצוא ומחיקה'], ...(boss ? [['admin', 'gear', 'ניהול החדר', 'חברים, הזמנות ומיתוג']] : [])])
  return <main className="page"><Head title="עוד" /><div className="list cols">{L.map(([r, i, t, d]) => <button key={r} className="row" onClick={() => go(r)}><Icon n={i} /><span><b>{t}</b><small>{d}</small></span><Icon n="next" s={18} /></button>)}</div></main>
}

const Row = ({ i, t, d, act }: { i: string; t: string; d: string; act: () => void }) => <button className="row" onClick={act}><Icon n={i} /><span><b>{t}</b><small>{d}</small></span><Icon n="next" s={18} /></button>
export function Profile() {
  const { snap, repo, run, leave, toast, wo } = useApp(), live = useLive()
  const [sheet, setSheet] = useState<'me' | 'prefs' | 'trainer' | 'export' | 'del' | 'out' | null>(null), [name, setName] = useState(snap.me.name), [units, setUnits] = useState<Unit>(snap.me.units)
  const [p, setP] = useState<Prefs>(snap.prefs ?? BLANK_PREFS), [lim, setLim] = useState(snap.limitations), [json, setJson] = useState(''), [word, setWord] = useState(''), [keep, setKeep] = useState(false)
  const k = `${packKey(repo, snap.me.id)}-on`, trainers = snap.people.filter(x => x.role !== 'member' && x.status === 'active' && x.id !== snap.me.id)
  useEffect(() => { void kv.get<boolean>(k).then(x => setKeep(!!x)) }, [k])
  const out = async () => { await wo.wipe(); await kv.del(packKey(repo, snap.me.id)); await kv.del(k); await leave() }
  return <main className="page"><Head title="פרופיל והגדרות" back="more" />
    <div className="me"><span className="ava">{snap.me.name.trim()[0]}</span><div><b>{snap.me.name}</b><small>{ROLES[snap.role!]}</small></div></div>
    <div className="list cols">
      <Row i="user" t="שם ויחידות" d={snap.me.units === 'kg' ? 'ק״ג' : 'ליברות'} act={() => setSheet('me')} />
      <Row i="plan" t="מטרה, ימים וזמן" d={snap.prefs ? `${GOALS[snap.prefs.goal][0]} · ${snap.prefs.days.length} ימים · ${snap.prefs.minutes} דק׳ · ${LEVELS[snap.prefs.experience]}` : ''} act={() => setSheet('prefs')} />
      {repo.kind !== 'host' && <Row i="users" t="גישה למאמן" d={snap.grants.length ? `יש גישה ל־${snap.grants.length}` : 'אין לאף אחד גישה'} act={() => setSheet('trainer')} />}
      <Row i="down" t="ייצוא הנתונים שלי" d="כל מה ששמור עליך, בקובץ אחד" act={async () => { try { setJson(JSON.stringify(await repo.exportData(), null, 2)); setSheet('export') } catch { toast('הייצוא נכשל. נסו שוב.', true) } }} />
    </div>
    {repo.kind === 'cloud' && <label className="check"><input type="checkbox" checked={keep} onChange={async e => { setKeep(e.target.checked); if (e.target.checked) await kv.set(k, true); else await kv.del(k); await run(async () => {}, e.target.checked ? 'התוכנית זמינה גם בלי רשת' : 'העותק נמחק מהטלפון') }} /><span>התוכנית וההיסטוריה זמינות גם בלי רשת<small>שומר עותק בטלפון הזה, בלי מדידות ובלי מגבלות. נמחק ביציאה.</small></span></label>}
    <div className="note"><b>פרטיות</b><p>האימונים, המדידות וההערות שלך גלויים רק לך, גם לא לבעל החדר. מאמן רואה רק מה שאישרת לו. הציוד והתרגילים משותפים לחדר. בגרסה הזאת אין AI, ושום מידע לא נשלח לספק AI.</p></div>
    <div className="btns"><Btn v="soft" act={() => (live.queue.length || live.session?.state === 'in_progress' ? setSheet('out') : out())}>{repo.kind === 'cloud' ? 'יציאה מהחשבון' : 'חזרה למסך הפתיחה'}</Btn><Btn v="ghost" act={() => setSheet('del')}>{repo.kind === 'cloud' ? 'מחיקת החשבון' : 'איפוס ומחיקת הנתונים'}</Btn></div>
    <p className="fine"><bdi dir="ltr">TAL GYM AI 0.1</bdi> · שלב A</p>
    {sheet === 'me' && <Sheet title="שם ויחידות" close={() => setSheet(null)} foot={<Btn disabled={!name.trim()} act={async () => { if (await run(() => repo.saveProfile(name.trim(), units), 'נשמר')) setSheet(null) }}>שמירה</Btn>}><Field label="שם"><input id="p-name" value={name} maxLength={60} onChange={e => setName(e.target.value)} /></Field><div className="field"><span>יחידות משקל</span><Pick label="יחידות" all={[['kg', 'ק״ג'], ['lb', 'ליברות']]} value={units} set={setUnits} /></div><p className="fine">מה שכבר נרשם נשאר ביחידה המקורית, והגרפים ממירים אותו.</p></Sheet>}
    {sheet === 'prefs' && <Sheet title="מטרה, ימים וזמן" close={() => setSheet(null)} foot={<Btn disabled={!p.days.length} act={async () => { if (await run(() => repo.savePrefs(p, lim.trim()), 'נשמר')) setSheet(null) }}>שמירה</Btn>}><PrefsForm p={p} set={setP} lim={lim} setLim={setLim} /></Sheet>}
    {sheet === 'trainer' && <Sheet title="גישה למאמן" close={() => setSheet(null)}><p>מאמן עם גישה לתוכנית רואה גם את המטרה והימים שלך, ויכול להציע תוכנית. היא לא נכנסת לתוקף בלי אישור שלך. מדידות ומגבלות לא נחשפות אף פעם.</p>
      {trainers.length ? trainers.map(t => { const g = snap.grants.find(x => x.trainer_id === t.id)?.scopes ?? []; return <div key={t.id} className="field"><span>{t.name} · {ROLES[t.role]}</span><Chips<Scope> label={t.name} all={[['programs', 'תוכנית'], ['workouts', 'אימונים שבוצעו']]} value={g} set={v => void run(() => repo.setTrainerAccess(t.id, v), v.length ? 'הגישה עודכנה' : 'הגישה בוטלה')} /></div> }) : <p className="sub">אין כרגע מנהל או מאמן אחר בחדר.</p>}</Sheet>}
    {sheet === 'export' && <Sheet title="הנתונים שלי" close={() => setSheet(null)} foot={<><Btn act={async () => { try { await navigator.clipboard.writeText(json); toast('הועתק') } catch { toast('ההעתקה נחסמה. אפשר לסמן ולהעתיק ידנית.', true) } }}>העתקה</Btn>{repo.kind === 'cloud' && <a className="btn soft" download="tal-gym-export.json" href={`data:application/json;charset=utf-8,${encodeURIComponent(json)}`}>הורדה</a>}</>}><textarea aria-label="נתונים" dir="ltr" rows={12} readOnly value={json} /></Sheet>}
    {sheet === 'out' && <Confirm title="יש נתונים שעוד לא נשמרו בחשבון" text="אימון פתוח או סטים שלא סונכרנו יימחקו מהטלפון אם תצא/י עכשיו." yes="יציאה בכל זאת" danger close={() => setSheet(null)} act={out} />}
    {sheet === 'del' && <Sheet title={repo.kind === 'cloud' ? 'מחיקת החשבון' : 'מחיקת כל הנתונים'} close={() => setSheet(null)} foot={<Btn v="danger" disabled={word.trim() !== 'מחיקה' || (repo.kind === 'cloud' && snap.role === 'owner')} act={async () => { if (await run(async () => { await repo.deleteAccount(); await out() })) return }}>מחיקה לצמיתות</Btn>}>
      {repo.kind === 'cloud' && snap.role === 'owner' ? <p>בעל/ת החדר לא יכול/ה למחוק את החשבון כל עוד החדר פעיל, כי כל החברים תלויים בו.</p> : <><p>יימחקו התוכנית, האימונים, המדידות והפרופיל. אי אפשר לשחזר. כדאי לייצא קודם.</p><Field label='כדי לאשר, כותבים "מחיקה"'><input id="del-word" value={word} onChange={e => setWord(e.target.value)} /></Field></>}</Sheet>}
  </main>
}

export function Admin() {
  const { snap, repo, run, go, toast } = useApp(), owner = snap.role === 'owner', o = snap.overview
  const [inv, setInv] = useState(false), [link, setLink] = useState(''), [m, setM] = useState<Person | null>(null), [brand, setBrand] = useState(false), [cover, setCover] = useState(false)
  if (snap.role === 'member') return <main className="page"><Head title="אין הרשאה" back="more" /></main>
  const wait = snap.exercises.filter(e => !e.archived_at && e.revisions.some(r => r.status === 'pending')).length, draft = snap.equipment.filter(e => e.status === 'draft').length, down = snap.equipment.filter(e => e.status === 'maintenance').length
  const state = (i: Invitation) => i.used_at ? 'נוצלה' : i.revoked_at ? 'בוטלה' : new Date(i.expires_at) < new Date() ? 'פג תוקף' : `בתוקף עד ${dateHe(i.expires_at, { day: 'numeric', month: 'numeric' })}`, open = (i: Invitation) => state(i).startsWith('בתוקף')
  return <main className="page"><Head title="ניהול החדר" back="more" sub={snap.gym!.name} />
    <div className="admin-stats"><div><strong><Num>{o?.members ?? '—'}</Num></strong><span>חברים פעילים</span></div><div><strong><Num>{o?.workouts7 ?? '—'}</Num></strong><span>אימונים ב־7 ימים</span></div>
      <button onClick={() => go('gym')}><strong><Num>{draft}</Num></strong><span>ציוד לאישור</span></button><button onClick={() => go('exercises')}><strong><Num>{wait}</Num></strong><span>תרגילים לאישור</span></button><button onClick={() => go('gym')}><strong><Num>{down}</Num></strong><span>ציוד לא זמין</span></button></div>
    <p className="fine">כאן מוצגים מספרים כלליים בלבד. האימונים והנתונים של כל חבר פרטיים.</p>
    {snap.trainees.length > 0 && <section><h2>מתאמנים שנתנו לי גישה</h2><div className="list cols">{snap.trainees.map(t => <div key={t.id} className="row"><span><b>{t.name}</b><small>{t.scopes.includes('programs') ? t.pending ? 'יש הצעה שמחכה לאישור' : t.version ? t.version.title : 'אין תוכנית' : 'אין גישה לתוכנית'}</small>{t.scopes.includes('workouts') && <small>{finished(t.sessions).length} אימונים{finished(t.sessions).length > 0 && `, אחרון ${dateHe(finished(t.sessions).map(s => s.started_at).sort().at(-1)!, { day: 'numeric', month: 'numeric' })}`}</small>}</span>{t.scopes.includes('programs') && <Btn v="soft" act={() => go('planedit', t.id)}>הצעת תוכנית</Btn>}</div>)}</div></section>}
    <section><div className="h-row"><h2>חברים</h2>{owner && repo.kind !== 'host' && <Btn v="soft" icon="plus" act={() => { setLink(''); setInv(true) }}>הזמנה</Btn>}</div><div className="list cols">{snap.people.map(p => <button key={p.id} className="row" disabled={!owner || p.role === 'owner'} onClick={() => setM(p)}><span className="ava s">{p.name[0]}</span><span><b>{p.name}</b><small>{ROLES[p.role]}{p.status === 'suspended' && ' · מושהה'}</small></span>{owner && p.role !== 'owner' && <Icon n="edit" s={18} />}</button>)}</div></section>
    {repo.kind === 'host' && <p className="sub">החדר הזה אישי, רק לך. הזמנת חברים תיפתח אחרי חיבור לשרת משותף.</p>}
    {owner && snap.invitations.length > 0 && <section><h2>הזמנות</h2><div className="list cols">{snap.invitations.slice(0, 12).map(i => <div key={i.id} className="row"><span><b>{i.label ?? 'הזמנה'}</b><small>{ROLES[i.role]} · {state(i)}</small></span>{open(i) && <IconBtn n="x" label="ביטול ההזמנה" act={() => run(() => repo.revokeInvitation(i.id), 'ההזמנה בוטלה')} />}</div>)}</div></section>}
    {owner && <section><h2>מראה</h2><div className="brand">{snap.gym!.cover_key ? <Pic k={snap.gym!.cover_key} alt="תמונת החדר" cls="cover" /> : <p className="sub">עוד אין תמונת חדר.</p>}<div className="btns"><Btn v="soft" icon="camera" act={() => setCover(true)}>{snap.gym!.cover_key ? 'החלפת תמונה' : 'תמונת החדר'}</Btn><Btn v="soft" icon="edit" act={() => setBrand(true)}>שם וצבע</Btn></div></div></section>}
    {inv && <InviteSheet link={link} setLink={setLink} close={() => setInv(false)} />}
    {m && <MemberSheet p={m} close={() => setM(null)} />}
    {brand && <BrandSheet close={() => setBrand(false)} />}
    {cover && <PhotoSheet wide close={() => setCover(false)} done={u => run(() => repo.updateGym({ name: snap.gym!.name, accent: snap.gym!.accent, cover_key: u.key }), 'תמונת החדר עודכנה').then(ok => { if (!ok) toast('התמונה לא נשמרה', true) })} />}
  </main>
}
function InviteSheet({ link, setLink, close }: { link: string; setLink: (s: string) => void; close: () => void }) {
  const { repo, run, toast } = useApp(), [role, setRole] = useState<Role>('member'), [label, setLabel] = useState(''), [days, setDays] = useState(7)
  if (link) return <Sheet title="ההזמנה מוכנה" close={close} foot={repo.kind === 'cloud' && <Btn act={async () => { try { await navigator.clipboard.writeText(link); toast('הקישור הועתק') } catch { toast('ההעתקה נחסמה. אפשר לסמן ולהעתיק ידנית.', true) } }}>העתקת הקישור</Btn>}>{repo.kind === 'cloud' ? <><p>הקישור מוצג פעם אחת, מתאים לאדם אחד, ופג אחרי {days} ימים. שלחו אותו רק למי שמצטרף.</p><textarea aria-label="קישור הזמנה" dir="ltr" rows={3} readOnly value={link} /></> : <p>ההזמנה נרשמה לדוגמה בלבד. קישור אמיתי נוצר רק אחרי שהאפליקציה מחוברת לשרת.</p>}</Sheet>
  return <Sheet title="הזמנת חבר/ה" close={close} foot={<Btn act={() => run(async () => { const t = await repo.createInvitation(role, label.trim(), days); setLink(`${location.origin}${location.pathname}#join-${t}`) })}>יצירת קישור</Btn>}>
    <Field label="למי ההזמנה?" hint="לזיהוי שלך בלבד"><input id="inv-label" value={label} maxLength={60} onChange={e => setLabel(e.target.value)} /></Field>
    <div className="field"><span>תפקיד</span><Pick<Role> label="תפקיד" all={[['member', 'מתאמן/ת'], ['manager', 'מנהל/ת או מאמן/ת']]} value={role} set={setRole} /></div>
    <div className="field"><span>תוקף</span><Pick label="תוקף" all={[[1, 'יום'], [7, 'שבוע'], [30, 'חודש']]} value={days} set={setDays} /></div></Sheet>
}
function MemberSheet({ p, close }: { p: Person; close: () => void }) {
  const { repo, run } = useApp(), [role, setRole] = useState<Role>(p.role), [status, setS] = useState(p.status)
  return <Sheet title={p.name} close={close} foot={<Btn act={async () => { if (await run(() => repo.setMember(p.id, role, status), 'עודכן')) close() }}>שמירה</Btn>}>
    <div className="field"><span>תפקיד</span><Pick<Role> label="תפקיד" all={[['member', 'מתאמן/ת'], ['manager', 'מנהל/ת או מאמן/ת']]} value={role} set={setRole} /></div>
    <div className="field"><span>גישה לחדר</span><Pick<Person['status']> label="גישה" all={[['active', 'פעיל/ה'], ['suspended', 'מושהה']]} value={status} set={setS} /></div>
    <p className="fine">השהיה חוסמת גישה מיד, ולא מוחקת היסטוריה. הורדה מתפקיד מאמן או השהיה מבטלות גם גישה שמתאמנים נתנו לו.</p></Sheet>
}
function BrandSheet({ close }: { close: () => void }) {
  const { snap, repo, run } = useApp(), [name, setN] = useState(snap.gym!.name), [accent, setA] = useState(snap.gym!.accent)
  const C = [['#FF7138', 'כתום'], ['#F5B83D', 'ענבר'], ['#4CC38A', 'ירוק'], ['#5AA9FF', 'כחול'], ['#FF6B81', 'ורוד']]
  return <Sheet title="שם וצבע" close={close} foot={<Btn disabled={!name.trim()} act={async () => { if (await run(() => repo.updateGym({ name: name.trim(), accent, cover_key: snap.gym!.cover_key }), 'נשמר')) close() }}>שמירה</Btn>}>
    <Field label="שם החדר"><input id="b-name" value={name} maxLength={60} onChange={e => setN(e.target.value)} /></Field>
    <div className="field"><span>צבע דגש</span><div className="swatches" role="radiogroup" aria-label="צבע">{C.map(([c, t]) => <button key={c} role="radio" aria-checked={accent === c} aria-label={t} style={{ background: c }} onClick={() => setA(c)}>{accent === c && <Icon n="check" />}</button>)}</div></div></Sheet>
}
