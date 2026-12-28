import { useEffect, useRef, useState } from 'react'
import { decode, draw, encode, ImageError, type Edit } from '../data/image'
import type { Uploaded } from '../data/repo'
import { usable } from '../domain/fill'
import { CATS, EQ_STATUS, MUSCLES } from '../domain/labels'
import type { EqCategory, Equipment } from '../domain/types'
import { useApp } from '../ui/app'
import { Btn, Confirm, Empty, Field, Head, Icon, IconBtn, Pic, Pick, Sheet } from '../ui/kit'

function Card({ e }: { e: Equipment }) {
  const { snap, go } = useApp()
  return <button className="eq" onClick={() => go('equipment', e.id)}><Pic k={e.media[0]?.object_key} alt={e.name} cls="eq-pic" icon={snap.role !== 'member' ? 'camera' : 'bell'} /><b>{e.name}</b><small className={e.status === 'available' ? 'good' : 'warn'}>{EQ_STATUS[e.status]}</small></button>
}
export function GymRoom() {
  const { snap } = useApp(), boss = snap.role !== 'member', [form, setForm] = useState(false), [q, setQ] = useState('')
  const live = snap.equipment.filter(e => e.status !== 'archived' && (e.name + CATS[e.category] + (e.zone ?? '')).includes(q.trim()))
  const drafts = live.filter(e => e.status === 'draft'), zones = [...new Set(live.filter(e => e.status !== 'draft').map(e => e.zone ?? ''))], gone = snap.equipment.filter(e => e.status === 'archived')
  return <main className="page"><Head title={snap.gym!.name} back="more" end={boss && <Btn v="soft" icon="plus" act={() => setForm(true)}>ציוד</Btn>} />
    {snap.gym!.cover_key && <Pic k={snap.gym!.cover_key} alt="תמונת החדר" cls="cover" />}
    {snap.equipment.length > 6 && <label className="search"><Icon n="search" /><input id="eq-search" type="search" placeholder="חיפוש ציוד" aria-label="חיפוש ציוד" value={q} onChange={e => setQ(e.target.value)} /></label>}
    {boss && drafts.length > 0 && <section><h2>מחכים לאישור שלך</h2><p className="sub">בודקים שם, משקלים ותקינות. עד האישור אף אחד לא יכול לבחור אותם.</p><div className="eqs">{drafts.map(e => <Card key={e.id} e={e} />)}</div></section>}
    {zones.map(z => <section key={z}><h2>{z || 'ציוד'}</h2><div className="eqs">{live.filter(e => e.status !== 'draft' && (e.zone ?? '') === z).map(e => <Card key={e.id} e={e} />)}</div></section>)}
    {!live.length && <Empty title={q ? 'לא נמצא ציוד' : 'עוד לא נוסף ציוד'}>{boss && !q && <><p>מצלמים כל מכשיר מקרוב ונותנים לו שם.</p><Btn act={() => setForm(true)}>הוספת ציוד</Btn></>}</Empty>}
    {boss && gone.length > 0 && <details><summary>הוצאו מהחדר ({gone.length})</summary><div className="eqs">{gone.map(e => <Card key={e.id} e={e} />)}</div></details>}
    {form && <EqForm close={() => setForm(false)} />}
  </main>
}

export function EquipmentPage() {
  const { snap, id, repo, run, go } = useApp(), e = snap.equipment.find(x => x.id === id), boss = snap.role !== 'member'
  const [form, setForm] = useState(false), [pic, setPic] = useState(false), [ask, setAsk] = useState<'report' | 'archive' | 'approve' | null>(null), [at, setAt] = useState(0), [rm, setRm] = useState(false)
  if (!e) return <main className="page"><Head title="הציוד לא נמצא" back="gym" /></main>
  const exs = snap.exercises.filter(x => x.equipment_ids.includes(e.id) && !x.archived_at && (boss || x.active_revision_id)), m = e.media[at] ?? e.media[0]
  const status = (s: Equipment['status'], t: string) => run(() => repo.setEquipmentStatus(e.id, s), t)
  return <main className="page"><Head title={e.name} back="gym" sub={`${CATS[e.category]}${e.zone ? ` · ${e.zone}` : ''}`} end={boss && <IconBtn n="edit" label="עריכה" act={() => setForm(true)} />} />
    <div className="ex-grid"><div>
      <div className="ex-pic">{m ? <Pic k={m.object_key} alt={e.name} cls="big" /> : <Pic alt={e.name} cls="big" icon="camera" />}</div>
      {e.media.length > 1 && <div className="rail">{e.media.map((x, i) => <button key={x.id} aria-label={`תמונה ${i + 1}`} aria-pressed={x === m} className="pick-pic" onClick={() => setAt(i)}><Pic k={x.thumb_key} alt="" cls="thumb" /></button>)}</div>}
      {boss && <div className="btns"><Btn v="soft" icon="camera" act={() => setPic(true)}>{e.media.length ? 'תמונה נוספת' : 'הוספת תמונה'}</Btn>{m && <Btn v="ghost" act={() => setRm(true)}>מחיקת התמונה</Btn>}</div>}
    </div><div>
      <p className={`status ${e.status}`}>{EQ_STATUS[e.status]}</p>
      <dl><dt>משקלים והתאמות</dt><dd>{e.specs ?? <em>עוד לא הוזן</em>}</dd></dl>
      {boss ? <div className="btns">
        {e.status === 'draft' && <Btn act={() => setAsk('approve')}>אישור הציוד</Btn>}
        {e.status === 'available' && <Btn v="soft" act={() => status('maintenance', 'סומן כלא זמין')}>סימון כלא זמין</Btn>}
        {(e.status === 'maintenance' || e.status === 'archived') && <Btn act={() => status('available', 'הציוד זמין')}>החזרה לשימוש</Btn>}
        {e.status !== 'archived' && <Btn v="ghost" act={() => setAsk('archive')}>הוצאה מהחדר</Btn>}
      </div> : e.status === 'available' && <Btn v="soft" icon="alert" act={() => setAsk('report')}>הציוד לא זמין? דיווח</Btn>}
      <h2>תרגילים</h2>
      {exs.length ? <div className="list">{exs.map(x => <button key={x.id} className="row" onClick={() => go('exercise', x.id)}><span><b>{x.name}</b><small>{(x.revisions[0]?.primary_muscles ?? []).map(y => MUSCLES[y]).join(', ')}{!x.active_revision_id ? ' · ממתין לאישור' : !usable(x, snap.equipment) ? ' · לא זמין' : ''}</small></span><Icon n="next" s={18} /></button>)}</div> : <p className="sub">עוד לא שויכו תרגילים.</p>}
    </div></div>
    {form && <EqForm e={e} close={() => setForm(false)} />}
    {pic && <PhotoSheet close={() => setPic(false)} done={u => run(() => repo.addMedia(e.id, u), 'התמונה נוספה')} />}
    {rm && m && <Confirm title="למחוק את התמונה?" text="היא תימחק מהאחסון ואי אפשר לשחזר." yes="מחיקה" danger close={() => setRm(false)} act={() => run(() => repo.removeMedia(m.id, { key: m.object_key, thumb: m.thumb_key }), 'התמונה נמחקה')} />}
    {ask === 'approve' && <Confirm title={`לאשר את ${e.name}?`} text={e.specs ? `משקלים והתאמות: ${e.specs}. אחרי האישור אפשר לבחור את הציוד בתוכניות.` : 'עוד לא הוזנו משקלים או התאמות. אפשר לאשר עכשיו ולהשלים אחר כך. האישור אומר שהציוד קיים ותקין לשימוש.'} yes="הציוד תקין, אישור" close={() => setAsk(null)} act={() => status('available', 'הציוד אושר')} />}
    {ask === 'archive' && <Confirm title="להוציא מהחדר?" text="הציוד לא יוצע בתוכניות. אימונים שבוצעו איתו נשארים בהיסטוריה." yes="הוצאה" danger close={() => setAsk(null)} act={() => status('archived', 'הציוד הוצא מהחדר')} />}
    {ask === 'report' && <Confirm title="לדווח שהציוד לא זמין?" text="הוא יסומן כלא זמין לכל החברים עד שמנהל החדר יבדוק ויחזיר." yes="דיווח" close={() => setAsk(null)} act={() => run(() => repo.reportEquipment(e.id), 'תודה, הציוד סומן כלא זמין')} />}
  </main>
}

function EqForm({ e, close }: { e?: Equipment; close: () => void }) {
  const { repo, run, go, snap } = useApp(), [d, set] = useState({ id: e?.id, name: e?.name ?? '', category: e?.category ?? ('' as EqCategory), zone: e?.zone ?? '', specs: e?.specs ?? '' })
  const zones = [...new Set(snap.equipment.map(x => x.zone).filter(Boolean))] as string[]
  return <Sheet title={e ? 'עריכת ציוד' : 'ציוד חדש'} close={close} foot={<Btn disabled={!d.name.trim() || !d.category} act={async () => { let id = ''; if (await run(async () => { id = await repo.saveEquipment({ ...d, zone: d.zone.trim() || null, specs: d.specs.trim() || null }) }, 'נשמר')) { close(); go('equipment', id) } }}>שמירה</Btn>}>
    <Field label="שם"><input id="eq-name" value={d.name} maxLength={80} onChange={x => set({ ...d, name: x.target.value })} /></Field>
    <div className="field"><span>סוג</span><Pick label="סוג" all={Object.entries(CATS) as [EqCategory, string][]} value={d.category} set={category => set({ ...d, category })} /></div>
    <Field label="אזור בחדר"><input id="eq-zone" list="zones" value={d.zone} maxLength={60} onChange={x => set({ ...d, zone: x.target.value })} /><datalist id="zones">{zones.map(z => <option key={z} value={z} />)}</datalist></Field>
    <Field label="משקלים והתאמות" hint="רק מה שבדקת בפועל. למשל: זוגות 2.5, 5, 7.5, 10 ק״ג"><textarea id="eq-specs" rows={3} maxLength={500} value={d.specs} onChange={x => set({ ...d, specs: x.target.value })} /></Field>
  </Sheet>
}

export function PhotoSheet({ close, done, wide }: { close: () => void; done: (u: Uploaded) => Promise<unknown>; wide?: boolean }) {
  const { repo, toast } = useApp(), [img, setImg] = useState<ImageBitmap | null>(null), [err, setErr] = useState(''), [e, set] = useState<Edit>({ rotate: 0, crop: wide ? 'wide' : 'square', focus: 0.5 }), view = useRef<HTMLDivElement>(null)
  useEffect(() => { if (img) view.current?.replaceChildren(draw(img, e, 700)) }, [img, e])
  const load = async (f?: File) => { if (!f) return; setErr(''); try { setImg(await decode(f)) } catch (x) { setImg(null); setErr(x instanceof ImageError ? x.message : 'לא הצלחנו לפתוח את התמונה.') } }
  return <Sheet title="תמונה" close={close} foot={<Btn disabled={!img} act={async () => { try { const { full, thumb } = await encode(img!, e); await done(await repo.upload(full, thumb)); close() } catch { toast('ההעלאה נכשלה. נסו שוב.', true) } }}>שמירת התמונה</Btn>}>
    <label className="drop"><Icon n="camera" s={30} /><b>{img ? 'בחירת תמונה אחרת' : 'צילום או בחירה מהגלריה'}</b><input id="photo" type="file" accept="image/jpeg,image/png,image/webp,image/heic" onChange={x => void load(x.target.files?.[0])} /></label>
    {err && <p className="warn" role="alert">{err}</p>}
    {img && <><div className="crop" ref={view} /><div className="field"><span>חיתוך</span><Pick label="חיתוך" all={[['square', 'ריבוע'], ['wide', 'רחב'], ['full', 'מלא']]} value={e.crop} set={crop => set({ ...e, crop })} /></div>
      {e.crop !== 'full' && <label className="field"><span>מיקום החיתוך</span><input type="range" min="0" max="1" step="0.02" value={e.focus} onChange={x => set({ ...e, focus: +x.target.value })} /></label>}
      <Btn v="soft" icon="rotate" act={() => set({ ...e, rotate: ((e.rotate + 90) % 360) as Edit['rotate'] })}>סיבוב</Btn></>}
    <p className="fine">בלי אנשים אחרים בתמונה, אלא אם נתנו רשות. פרטי מיקום ומכשיר נמחקים מהקובץ לפני ההעלאה, והוא גלוי רק לחברי החדר.</p>
  </Sheet>
}
