import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { kv } from '../data/kv'
import type { Repo } from '../data/repo'
import { errText } from '../domain/labels'
import { lookup, type Lookup } from '../domain/stats'
import type { Snapshot } from '../domain/types'
import { Workout } from './workout'

export interface App {
  repo: Repo; snap: Snapshot; look: Lookup; wo: Workout; offline: boolean
  route: string; id: string; go: (route: string, id?: string) => void
  reload: () => Promise<void>
  /** מריץ פעולה, מרענן, ומציג הודעה. מחזיר false אם נכשל. */
  run: (f: () => Promise<unknown>, ok?: string) => Promise<boolean>
  toast: (t: string, bad?: boolean) => void
  leave: () => Promise<void>
}
const Ctx = createContext<App>(null!)
export const useApp = () => useContext(Ctx)
export const useLive = () => { const { wo } = useApp(); return useSyncExternalStore(wo.sub, wo.get) }

/** היסטוריה כולל אימון שהסתיים בטלפון ועוד לא הגיע לשרת */
export const useSessions = () => {
  const { snap } = useApp(), { session } = useLive()
  return useMemo(() => {
    const rest = snap.sessions.filter(s => s.state === 'completed' && s.id !== session?.id)
    return session?.state === 'completed' ? [session, ...rest] : rest.concat(snap.sessions.filter(s => s.state === 'completed' && s.id === session?.id))
  }, [snap, session])
}
const parse = () => { const h = location.hash.slice(1), i = h.indexOf('-'); return i < 0 ? { route: h || 'home', id: '' } : { route: h.slice(0, i), id: h.slice(i + 1) } }
export function useRoute() {
  const [r, set] = useState(parse)
  useEffect(() => { const f = () => { set(parse()); scrollTo(0, 0) }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  return r
}
export const go = (route: string, id = '') => { location.hash = id ? `${route}-${id}` : route }
export const packKey = (repo: Repo, me: string) => `pack-${repo.kind}-${me}`

export function AppProvider({ repo, me, leave, children }: { repo: Repo; me: string; leave: () => Promise<void>; children: (s: Snapshot) => ReactNode }) {
  const [snap, setSnap] = useState<Snapshot | null>(null), [fail, setFail] = useState(''), [offline, setOffline] = useState(false)
  const [msg, setMsg] = useState<{ t: string; bad?: boolean; n: number } | null>(null)
  const { route, id } = useRoute()
  const wo = useMemo(() => new Workout(repo, me), [repo, me]), opened = useRef(false)
  const toast = useCallback((t: string, bad?: boolean) => setMsg({ t, bad, n: Date.now() }), [])
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), 4200); return () => clearTimeout(t) }, [msg])

  const reload = useCallback(async () => {
    let done = false
    const local = async () => {
      const pack = await kv.get<Snapshot>(packKey(repo, me))
      if (done || !pack?.gym) return false
      ;(repo as { restore?: (id: string) => void }).restore?.(pack.gym.id)
      setSnap(s => s ?? pack); setOffline(true)
      if (!opened.current) { await wo.open(undefined); opened.current = !!wo.s.session }
      return true
    }
    // רשת חלשה: אחרי 3 שניות מציגים את העותק המקומי וממשיכים לנסות ברקע
    const slow = setTimeout(() => void local(), 3000)
    try {
      const s = await repo.load()
      done = true; setSnap(s); setFail(''); setOffline(false)
      if (!opened.current) { opened.current = true; await wo.open(s.sessions.find(x => x.state === 'in_progress')) }
      // עותק לשימוש בלי רשת נשמר רק אם המשתמש בחר בכך, או בזמן אימון פתוח. בלי מדידות ובלי מגבלות.
      const k = packKey(repo, me)
      if (repo.kind === 'cloud') {
        if (wo.s.session || (await kv.get(`${k}-on`))) await kv.set(k, { ...s, measurements: [], limitations: '', trainees: [], invitations: [] })
        else await kv.del(k)
      }
    } catch (e) {
      if (!(await local())) setFail(errText(e))
    } finally { clearTimeout(slow) }
  }, [repo, me, wo])
  useEffect(() => { void Promise.resolve().then(reload) }, [reload])
  useEffect(() => repo.watch?.(() => void reload()), [repo, reload])
  useEffect(() => {
    wo.whenSynced(() => {
      if (wo.s.session?.state === 'in_progress') return
      void reload().then(() => { if (wo.s.session && wo.s.session.state !== 'in_progress' && !wo.s.queue.length && !wo.s.conflicts.length) wo.clear() })
    })
    const up = () => { if (document.visibilityState === 'visible') void wo.flush() }
    const on = () => { void wo.flush(); void reload() }
    addEventListener('online', on); document.addEventListener('visibilitychange', up)
    const t = setInterval(() => { if (wo.s.queue.length) void wo.flush() }, 20000)
    return () => { removeEventListener('online', on); document.removeEventListener('visibilitychange', up); clearInterval(t) }
  }, [wo, reload])
  const run = useCallback(async (f: () => Promise<unknown>, ok?: string) => {
    try { await f(); await reload(); if (ok) toast(ok); return true } catch (e) { toast(errText(e), true); return false }
  }, [reload, toast])
  const accent = snap?.gym?.accent ?? '#FF7138'
  useEffect(() => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(accent.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    document.documentElement.style.setProperty('--accent', accent)
    document.documentElement.style.setProperty('--on-accent', 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#101114' : '#fff')
  }, [accent])
  const look = useMemo(() => lookup(snap?.exercises ?? []), [snap])
  if (!snap) return <div className="splash">{fail ? <><h1>לא הצלחנו לטעון</h1><p>{fail}</p><button className="btn main" onClick={() => void reload()}>ניסיון נוסף</button><button className="btn soft" onClick={() => void leave()}>יציאה</button></> : <><Logo /><p role="status">טוען את החדר…</p></>}</div>
  return <Ctx.Provider value={{ repo, snap, look, wo, offline, route, id, go, reload, run, toast, leave }}>
    {children(snap)}
    <div className="toasts" role="status" aria-live="polite">{msg && <div key={msg.n} className={`toast ${msg.bad ? 'bad' : ''}`}>{msg.t}</div>}</div>
  </Ctx.Provider>
}
export const Logo = () => <strong className="logo" dir="ltr">TAL <span>GYM</span> AI</strong>
