import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { useApp } from './app'

const I: Record<string, string> = {
  home: 'M3 11.5 12 4l9 7.5M5.5 10v10h13V10M10 20v-5.5h4V20', plan: 'M5 5h14v15H5zM5 9.5h14M9 3v4M15 3v4M8.5 13h3M8.5 16.5h7', play: 'M8 5.5v13l10.5-6.5z', stats: 'M4 20h16M7 16v-5M12 16V6M17 16v-8',
  more: 'M4 7h16M4 12h16M4 17h16', back: 'M9 5l7 7-7 7', next: 'M15 5l-7 7 7 7', check: 'M5 12.5l4.5 4.5L19 7.5', x: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 20 20', star: 'M12 4l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z', swap: 'M7 4 3.5 7.5 7 11M3.5 7.5H17M17 13l3.5 3.5L17 20M20.5 16.5H7',
  bell: 'M3 9.5v5M6 7v10M18 7v10M21 9.5v5M6 12h12', camera: 'M4 8h3.5L9 5.5h6L16.5 8H20v11H4zM12 10.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4', trash: 'M5 7h14M10 4h4M7 7l1 13h8l1-13M10.5 11v5M13.5 11v5',
  user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4.5 20c1-4 4-5.5 7.5-5.5s6.500 1.500 7.500 5.500', users: 'M9 5a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7zM2.500 19.500c.8-3.500 3.300-5 6.500-5s5.700 1.500 6.500 5M15.500 5.300a3.500 3.500 0 0 1 0 6.400M18 14.800c1.800.8 3 2.300 3.500 4.700',
  gear: 'M12 8.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7zM12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.100 2.100M16.300 16.300l2.100 2.100M18.400 5.600l-2.100 2.100M7.700 16.300l-2.100 2.100', note: 'M6 4h9l4 4v12H6zM9 12h7M9 16h5', alert: 'M12 4 2.500 20h19zM12 10v4.500M12 17.200v.1', cloud: 'M7 18a4.500 4.500 0 0 1-.5-9A6 6 0 0 1 18 10.500 3.800 3.800 0 0 1 17.500 18z', up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6', rotate: 'M19 12a7 7 0 1 1-2.200-5M19 4v4h-4', clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4.500l3 2',
}
export const Icon = ({ n, s = 22, fill }: { n: string; s?: number; fill?: boolean }) =>
  <svg width={s} height={s} viewBox="0 0 24 24" fill={fill || n === 'play' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={I[n]} /></svg>

type B = ButtonHTMLAttributes<HTMLButtonElement> & { v?: 'main' | 'soft' | 'ghost' | 'danger'; icon?: string; act?: () => unknown }
/** כפתור שנועל את עצמו בזמן פעולה, כדי שלחיצה כפולה לא תשלח פעמיים */
export function Btn({ v = 'main', icon, act, children, className = '', disabled, ...p }: B) {
  const [busy, setBusy] = useState(false), lock = useRef(false)
  const click = act && (async () => { if (lock.current) return; lock.current = true; setBusy(true); try { await act() } finally { lock.current = false; setBusy(false) } })
  return <button type="button" className={`btn ${v} ${className}`} onClick={click} disabled={disabled || busy} aria-busy={busy} {...p}>{icon && <Icon n={icon} s={20} />}{children}</button>
}
export const IconBtn = ({ n, label, act, on }: { n: string; label: string; act: () => unknown; on?: boolean }) =>
  <button type="button" className={`ib ${on ? 'on' : ''}`} aria-label={label} title={label} aria-pressed={on} onClick={act}><Icon n={n} fill={on} /></button>

export function Sheet({ title, close, children, foot }: { title: string; close?: () => void; children: ReactNode; foot?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close() }, [])
  return <dialog ref={ref} className="sheet" aria-label={title} onCancel={e => { e.preventDefault(); close?.() }} onClick={e => { if (e.target === ref.current) close?.() }}>
    <div className="sheet-in"><header><h2>{title}</h2>{close && <IconBtn n="x" label="סגירה" act={close} />}</header><div className="sheet-body">{children}</div>{foot && <footer>{foot}</footer>}</div>
  </dialog>
}
export const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>

export function Chips<T extends string | number>({ all, value, set, label }: { all: [T, string][]; value: T[]; set: (v: T[]) => void; label: string }) {
  return <div className="chips" role="group" aria-label={label}>{all.map(([k, t]) => <button type="button" key={k} className="chip" aria-pressed={value.includes(k)} onClick={() => set(value.includes(k) ? value.filter(x => x !== k) : [...value, k])}>{t}</button>)}</div>
}
export function Pick<T extends string | number>({ all, value, set, label }: { all: [T, string][]; value: T | null; set: (v: T) => void; label: string }) {
  return <div className="chips" role="radiogroup" aria-label={label}>{all.map(([k, t]) => <button type="button" role="radio" key={k} className="chip" aria-checked={value === k} onClick={() => set(k)}>{t}</button>)}</div>
}
/** תמונה פרטית: כתובת זמנית נטענת לפי הרשאה. בלי תמונה – סימן ניטרלי, לא תמונה מומצאת. */
export function Pic({ k, alt, cls = '', icon = 'bell' }: { k?: string | null; alt: string; cls?: string; icon?: string }) {
  const { repo } = useApp(), [got, setGot] = useState<{ k: string; url: string } | null>(null)
  useEffect(() => { let on = true; if (k) repo.url(k).then(url => on && setGot({ k, url }), () => {}); return () => { on = false } }, [k, repo])
  return got && got.k === k ? <img className={`pic ${cls}`} src={got.url} alt={alt} loading="lazy" onError={() => setGot(null)} /> : <span className={`pic none ${cls}`} role="img" aria-label={`${alt} – אין תמונה`}><Icon n={icon} s={26} /></span>
}
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="empty"><h3>{title}</h3>{children}</div>
export const Head = ({ title, sub, back, end }: { title: string; sub?: ReactNode; back?: string; end?: ReactNode }) => {
  const { go } = useApp()
  return <header className="head">{back && <IconBtn n="back" label="חזרה" act={() => go(back)} />}<div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{end && <div className="head-end">{end}</div>}</header>
}
export const Num = ({ children }: { children: ReactNode }) => <bdi dir="ltr" className="n">{children}</bdi>

export function Confirm({ title, text, yes, danger, act, close }: { title: string; text: ReactNode; yes: string; danger?: boolean; act: () => unknown; close: () => void }) {
  return <Sheet title={title} close={close} foot={<><Btn v={danger ? 'danger' : 'main'} act={async () => { await act(); close() }}>{yes}</Btn><Btn v="soft" act={close}>ביטול</Btn></>}><p>{text}</p></Sheet>
}
