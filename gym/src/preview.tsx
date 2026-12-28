// גרסה אישית בתוך Claude: החדר נשמר בחשבון של הצופה. בלי חשבון מחובר, נשמר בדפדפן בלבד. לא נכלל בבנייה לענן.
import { useEffect, useState } from 'react'
import { demoDb } from './data/demo'
import { HostRepo } from './data/host'
import { kv, persistent } from './data/kv'
import { blankDb, LocalRepo } from './data/local'
import { errText, ROLES } from './domain/labels'
import type { EqCategory } from './domain/types'
import { Shell } from './screens/shell'
import { AppProvider, Logo } from './ui/app'

interface Pack { cover: string; equipment: { name: string; category: EqCategory; zone: string; photo: string }[] }
async function mineDb() {
  const db = blankDb('טל')
  const p: Pack | null = await fetch('./room/room.json').then(r => (r.ok ? r.json() : null)).catch(() => null)
  if (p) {
    db.equipment = p.equipment.map(e => ({ id: crypto.randomUUID(), name: e.name, category: e.category, zone: e.zone, specs: null, status: 'draft', media: [{ id: crypto.randomUUID(), object_key: `./room/${e.photo}`, thumb_key: `./room/${e.photo}` }] }))
    ;(db as { cover?: string }).cover = `./room/${p.cover}`
  }
  return db
}
/** תמונת החדר מהחבילה הופכת לתמונת השער כשיוצרים את החדר */
function withCover<T extends LocalRepo>(r: T): T {
  const make = r.createGym.bind(r)
  r.createGym = async n => { const c = (r as unknown as { db: { cover?: string } }).db.cover; await make(n); if (c) await r.updateGym({ name: n, accent: '#FF7138', cover_key: c }) }
  return r
}
const openMine = async () => withCover((await HostRepo.connect(mineDb)) ?? (await LocalRepo.open('mine', mineDb)))

type Sel = { mode: 'demo' | 'mine'; me?: string }
const BAR = { demo: 'DEMO', mine: 'תצוגה מקדימה', host: '' }
export function Preview() {
  const [repo, setRepo] = useState<LocalRepo | null | undefined>(undefined), [err, setErr] = useState('')
  const open = async (s: Sel) => {
    setErr(''); setRepo(undefined)
    try { const r = s.mode === 'mine' ? await openMine() : await LocalRepo.open('demo', demoDb, s.me); await kv.set('preview', s); setRepo(r) } catch (e) { setErr(errText(e)) }
  }
  useEffect(() => { void kv.get<Sel>('preview').then(s => (s ? open(s) : setRepo(null))) }, [])
  const leave = async () => { if (repo instanceof HostRepo) repo.close(); await kv.del('preview'); location.hash = ''; setErr(''); setRepo(null) }
  if (repo === undefined) return <div className="splash"><Logo />{err ? <><h1>לא הצלחנו לטעון</h1><p role="alert">{err}</p><p>הנתונים שכבר נשמרו לא נמחקו.</p><button className="btn main" onClick={() => void open({ mode: 'mine' })}>ניסיון נוסף</button><button className="btn soft" onClick={() => void leave()}>למסך הפתיחה</button></> : <p role="status">טוען את החדר…</p>}</div>
  if (!repo) return <main className="gate"><img src="./room/cover.jpg" alt="" onError={e => e.currentTarget.remove()} /><div><Logo /><h1>חדר הכושר שלך</h1><p>{window.claude ? 'הכול נשמר בחשבון Claude שלך, ורק לך יש גישה.' : 'הכול נשמר בדפדפן הזה בלבד.'}</p>
    <button className="btn main" onClick={() => void open({ mode: 'mine' })}>לחדר שלי</button><button className="btn soft" onClick={() => void open({ mode: 'demo' })}>לראות חדר דמו מלא</button><p className="fine">הדמו הוא חדר פיקטיבי עם 3 משתמשים סינתטיים, תוכנית והיסטוריה.</p></div></main>
  return <>{repo.kind !== 'host' && <div className="pbar"><b>{BAR[repo.kind]}</b>{repo.kind === 'demo' ? <select id="who" aria-label="החלפת משתמש" value={repo.me} onChange={e => void open({ mode: 'demo', me: e.target.value })}>{repo.users().map(u => <option key={u.id} value={u.id}>{u.name} · {ROLES[u.role]}</option>)}</select> : <span>{persistent ? 'נשמר בדפדפן הזה בלבד' : 'הדפדפן חוסם שמירה. הנתונים ייעלמו בסגירה'}</span>}<button onClick={() => void leave()}>יציאה</button></div>}
    <AppProvider key={repo.kind + repo.me} repo={repo} me={repo.me} leave={leave}>{s => <Shell snap={s} />}</AppProvider></>
}
