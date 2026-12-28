import '@fontsource-variable/heebo/index.css'
import './style.css'
import { StrictMode, useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { CloudRepo, cloudReady, sb } from './data/cloud'
import { kv } from './data/kv'
import { errText } from './domain/labels'
import { Auth, NewPassword } from './screens/auth'
import { Shell } from './screens/shell'
import { AppProvider, Logo } from './ui/app'

const DEMO = import.meta.env.VITE_DEMO === '1'
const Preview = DEMO ? (await import('./preview')).Preview : null

/** קוד ההזמנה מגיע אחרי # ולכן לא נשלח לשרת בכתובת; נמחק משורת הכתובת מיד */
function takeJoin() {
  const m = /^#join-([0-9a-f]{32,64})$/.exec(location.hash)
  if (m) { sessionStorage.setItem('join', m[1]); history.replaceState(null, '', location.pathname) }
  return sessionStorage.getItem('join')
}
function Cloud() {
  const [uid, setUid] = useState<string | null | undefined>(undefined), [join, setJoin] = useState(takeJoin), [recover, setRecover] = useState(false), [msg, setMsg] = useState('')
  const clearJoin = () => { sessionStorage.removeItem('join'); setJoin(null) }
  useEffect(() => {
    const { data } = sb!.auth.onAuthStateChange((ev, s) => {
      if (ev === 'PASSWORD_RECOVERY') setRecover(true)
      if (s) { setUid(s.user.id); void kv.set('last-user', s.user.id) }
      // בלי רשת הכניסה השמורה לא מתחדשת; ממשיכים עם העותק המקומי אם יש
      else if (ev === 'INITIAL_SESSION' && !navigator.onLine) void kv.get<string>('last-user').then(x => setUid(x ?? null))
      else if (ev === 'INITIAL_SESSION' || ev === 'SIGNED_OUT') setUid(null)
    })
    return () => data.subscription.unsubscribe()
  }, [])
  const repo = useMemo(() => (uid ? new CloudRepo(sb!, uid) : null), [uid])
  if (uid === undefined) return <div className="splash"><Logo /></div>
  if (recover) return <NewPassword done={() => setRecover(false)} />
  if (!uid || !repo) return <Auth join={join} clearJoin={clearJoin} />
  if (join) return <main className="narrow"><Logo /><h1>הצטרפות לחדר</h1><p>להצטרף עם החשבון המחובר?</p>{msg && <p className="warn" role="alert">{msg}</p>}<div className="btns"><button className="btn main" onClick={async () => { const { error } = await sb!.rpc('accept_invitation', { p_token: join }); if (error) setMsg(errText(error)); else clearJoin() }}>הצטרפות</button><button className="btn ghost" onClick={clearJoin}>לא עכשיו</button></div></main>
  return <AppProvider key={uid} repo={repo} me={uid} leave={async () => { await kv.del('last-user'); await sb!.auth.signOut({ scope: 'local' }); setUid(null); location.hash = '' }}>{s => <Shell snap={s} />}</AppProvider>
}
createRoot(document.getElementById('root')!).render(<StrictMode>{Preview ? <Preview /> : cloudReady ? <Cloud /> : <main className="narrow"><Logo /><h1>חסר חיבור לשרת</h1><p>צריך להגדיר את כתובת Supabase והמפתח הציבורי לפני הבנייה. ההוראות ב־README.</p></main>}</StrictMode>)
if (import.meta.env.PROD && !DEMO && 'serviceWorker' in navigator) void navigator.serviceWorker.register('./sw.js')
