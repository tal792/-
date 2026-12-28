import { useState } from 'react'
import { sb } from '../data/cloud'
import { errText } from '../domain/labels'
import { Logo } from '../ui/app'
import { Btn, Field } from '../ui/kit'

type Mode = 'in' | 'up' | 'forgot' | 'sent' | 'mail'
export function Auth({ join, clearJoin }: { join: string | null; clearJoin: () => void }) {
  const [mode, setMode] = useState<Mode>(join ? 'up' : 'in'), [email, setE] = useState(''), [pw, setP] = useState(''), [name, setN] = useState(''), [err, setErr] = useState('')
  const go = async (f: () => Promise<{ error: unknown }>, then?: () => void) => { setErr(''); try { const { error } = await f(); if (error) setErr(errText(error)); else then?.() } catch (e) { setErr(errText(e)) } }
  const to = (m: Mode) => { setErr(''); setMode(m) }, back = location.origin + location.pathname
  const submit = () => mode === 'in' ? go(() => sb!.auth.signInWithPassword({ email, password: pw }))
    : mode === 'up' ? go(async () => { const r = await sb!.auth.signUp({ email, password: pw, options: { data: { display_name: name.trim(), join_code: join }, emailRedirectTo: back } }); if (!r.error) { clearJoin(); if (!r.data.session) setMode('mail') } return r })
      : go(() => sb!.auth.resetPasswordForEmail(email, { redirectTo: back }), () => setMode('sent'))
  if (mode === 'mail' || mode === 'sent') return <main className="narrow"><Logo /><h1>בדקו את המייל</h1><p>{mode === 'mail' ? 'שלחנו קישור לאישור הכתובת. אחרי האישור נכנסים כאן עם המייל והסיסמה.' : 'אם הכתובת רשומה, נשלח אליה קישור לבחירת סיסמה חדשה.'}</p><Btn v="soft" act={() => to('in')}>למסך הכניסה</Btn></main>
  const ok = email.includes('@') && (mode === 'forgot' || pw.length >= 8) && (mode !== 'up' || !!name.trim())
  return <main className="narrow"><Logo /><h1>{mode === 'in' ? 'כניסה' : mode === 'up' ? 'הוזמנת לחדר הכושר' : 'איפוס סיסמה'}</h1>{mode === 'up' && <p>יוצרים חשבון אישי. ההזמנה טובה לשימוש אחד.</p>}
    <form onSubmit={e => { e.preventDefault(); if (ok) void submit() }}>
      {mode === 'up' && <Field label="שם"><input id="a-name" value={name} maxLength={60} autoComplete="name" onChange={e => setN(e.target.value)} /></Field>}
      <Field label="מייל"><input id="a-email" type="email" dir="ltr" autoComplete="email" value={email} onChange={e => setE(e.target.value.trim())} /></Field>
      {mode !== 'forgot' && <Field label="סיסמה" hint={mode === 'up' ? 'לפחות 8 תווים' : undefined}><input id="a-pw" type="password" dir="ltr" autoComplete={mode === 'up' ? 'new-password' : 'current-password'} value={pw} onChange={e => setP(e.target.value)} /></Field>}
      {err && <p className="warn" role="alert">{err}</p>}
      <Btn act={submit} disabled={!ok}>{mode === 'in' ? 'כניסה' : mode === 'up' ? 'יצירת חשבון' : 'שליחת קישור'}</Btn>
    </form>
    <div className="btns">{mode === 'in' ? <Btn v="ghost" act={() => to('forgot')}>שכחתי סיסמה</Btn> : <Btn v="ghost" act={() => to('in')}>{mode === 'up' ? 'כבר יש לי חשבון' : 'חזרה לכניסה'}</Btn>}{mode === 'in' && join && <Btn v="ghost" act={() => to('up')}>חשבון חדש עם ההזמנה</Btn>}</div>
    {mode === 'in' && !join && <p className="fine">חדר פרטי. מצטרפים רק עם קישור הזמנה מבעל החדר.</p>}
  </main>
}
export function NewPassword({ done }: { done: () => void }) {
  const [pw, set] = useState(''), [err, setErr] = useState('')
  return <main className="narrow"><Logo /><h1>סיסמה חדשה</h1><Field label="סיסמה" hint="לפחות 8 תווים"><input id="n-pw" type="password" dir="ltr" autoComplete="new-password" value={pw} onChange={e => set(e.target.value)} /></Field>{err && <p className="warn" role="alert">{err}</p>}<Btn disabled={pw.length < 8} act={async () => { const { error } = await sb!.auth.updateUser({ password: pw }); if (error) setErr(errText(error)); else done() }}>שמירה</Btn></main>
}
