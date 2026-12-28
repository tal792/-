// תצוגה מקדימה: בלי שרת, הכול נשמר בדפדפן הזה בלבד. לא נכלל בבנייה לסביבת אמת.
import { useEffect, useState } from 'react'
import { demoDb } from './data/demo'
import { kv, persistent } from './data/kv'
import { blankDb, LocalRepo } from './data/local'
import { ROLES } from './domain/labels'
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
class MineRepo { static async open() { const r = await LocalRepo.open('mine', mineDb); const make = r.createGym.bind(r); r.createGym = async n => { await make(n); const c = (r as unknown as { db: { cover?: string } }).db.cover; if (c) await r.updateGym({ name: n, accent: '#FF7138', cover_key: c }) }; return r } }

type Sel = { mode: 'demo' | 'mine'; me?: string }
export function Preview() {
  const [repo, setRepo] = useState<LocalRepo | null | undefined>(undefined)
  const open = async (s: Sel) => { await kv.set('preview', s); setRepo(s.mode === 'mine' ? await MineRepo.open() : await LocalRepo.open('demo', demoDb, s.me)) }
  useEffect(() => { void kv.get<Sel>('preview').then(s => (s ? open(s) : setRepo(null))) }, [])
  const leave = async () => { await kv.del('preview'); location.hash = ''; setRepo(null) }
  if (repo === undefined) return <div className="splash"><Logo /></div>
  if (!repo) return <main className="gate"><img src="./room/cover.jpg" alt="" onError={e => e.currentTarget.remove()} /><div><Logo /><h1>תצוגה מקדימה</h1><p>הכול עובד, אבל נשמר רק בדפדפן הזה. עוד אין שרת וחשבונות.</p>
    <button className="btn main" onClick={() => void open({ mode: 'mine' })}>להקים את החדר שלי</button><button className="btn soft" onClick={() => void open({ mode: 'demo' })}>לראות חדר דמו מלא</button><p className="fine">הדמו הוא חדר פיקטיבי עם 3 משתמשים סינתטיים, תוכנית והיסטוריה.</p></div></main>
  return <><div className="pbar"><b>{repo.kind === 'demo' ? 'DEMO' : 'תצוגה מקדימה'}</b>{repo.kind === 'demo' ? <select id="who" aria-label="החלפת משתמש" value={repo.me} onChange={e => void open({ mode: 'demo', me: e.target.value })}>{repo.users().map(u => <option key={u.id} value={u.id}>{u.name} · {ROLES[u.role]}</option>)}</select> : <span>{persistent ? 'נשמר בדפדפן הזה בלבד' : 'הדפדפן חוסם שמירה. הנתונים ייעלמו בסגירה'}</span>}<button onClick={() => void leave()}>יציאה</button></div>
    <AppProvider key={repo.kind + repo.me} repo={repo} me={repo.me} leave={leave}>{s => <Shell snap={s} />}</AppProvider></>
}
