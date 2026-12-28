import { firstOpenStep } from './setup'
import { usable } from '../domain/fill'
import { DAYS, GOALS, dateHe } from '../domain/labels'
import { estimate, finished, nextDay, perWeek, records } from '../domain/stats'
import { useApp, useLive, useSessions } from '../ui/app'
import { Btn, Icon, Num, Pic } from '../ui/kit'

export function Home() {
  const { snap, look, go, repo } = useApp(), live = useLive(), ss = useSessions()
  const open = live.session?.state === 'in_progress' ? live.session : null
  const next = snap.version && nextDay(snap.version.days, ss)
  const week = perWeek(ss, 1)[0].count, goal = snap.version?.days.length ?? snap.prefs?.days.length ?? 0
  const rec = records(ss, look, snap.me.units)[0], last = finished(ss)[0]
  const step = snap.role !== 'member' ? firstOpenStep(snap) : null
  const favs = snap.exercises.filter(e => snap.favorites.includes(e.id) && usable(e, snap.equipment)).slice(0, 6)
  const when = next && (next.offset === 0 ? 'היום' : next.offset === 1 ? 'מחר' : `יום ${DAYS[next.day.weekday]}`)
  return <main className="page home">
    <section className="hero">
      {snap.gym!.cover_key ? <Pic k={snap.gym!.cover_key} alt={`תמונת ${snap.gym!.name}`} cls="hero-pic" /> : <div className="hero-none"><Icon n="bell" s={120} /></div>}
      <div className="hero-top"><p>{dateHe(new Date().toISOString())}</p><h1>שלום, {snap.me.name.split(' ')[0]}</h1></div>
      <div className="hero-card">
        {open ? <><small>אימון פתוח</small><h2>{open.title}</h2><p>התחיל ב־<Num>{new Date(open.started_at).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}</Num>. כל מה שרשמת שמור.</p><Btn icon="play" act={() => go('workout')}>המשך אימון</Btn></>
          : next ? <><small>האימון הבא · {when}</small><h2>{next.day.name}</h2><p>{next.day.items.length} תרגילים · כ־{estimate(next.day.items)} דק׳</p><Btn icon="play" act={() => go('workout', next.day.id)}>{next.offset === 0 ? 'התחל אימון' : 'התחל כבר עכשיו'}</Btn></>
            : step ? <><small>הקמת החדר</small><h2>{step.title}</h2><p>{step.text}</p><Btn act={() => go(step.route)}>{step.cta}</Btn></>
              : <><small>עוד אין תוכנית</small><h2>בונים שבוע אימונים</h2><p>בוחרים ימים ותרגילים לפי הציוד שבחדר.</p><Btn act={() => go('planedit')}>בנה תוכנית</Btn></>}
      </div>
    </section>
    {snap.proposals.length > 0 && <button className="banner hot" onClick={() => go('plan')}><Icon n="plan" /><span><b>יש הצעת תוכנית חדשה מהמאמן</b><small>התוכנית שלך לא משתנה עד שתאשר/י</small></span><Icon n="next" /></button>}
    {next && step && <button className="banner" onClick={() => go(step.route)}><Icon n="gear" /><span><b>{step.title}</b><small>{step.text}</small></span><Icon n="next" /></button>}
    <div className="stats3">
      <button className="stat" onClick={() => go('progress')}><small>השבוע</small><strong><Num>{goal ? `${week}/${goal}` : week}</Num></strong><span>אימונים</span></button>
      <button className="stat" onClick={() => go('profile')}><small>המטרה שלי</small><strong className="txt">{snap.prefs ? GOALS[snap.prefs.goal][0] : '—'}</strong><span>{snap.prefs?.goal2 ? `וגם ${GOALS[snap.prefs.goal2][0]}` : 'אפשר לשנות'}</span></button>
      <button className="stat wide" onClick={() => go('progress')}><small>{rec ? 'שיא אישי אחרון' : 'אימון אחרון'}</small>
        <strong className="txt">{rec ? look.ex.get(rec.exercise_id)?.name : last ? last.title : 'עוד לא תועד אימון'}</strong>
        <span>{rec ? <PointText p={rec.point} /> : last ? dateHe(last.started_at) : 'השיאים יופיעו אחרי שני אימונים'}</span></button>
    </div>
    {favs.length > 0 && <section><h2>המועדפים שלי</h2><div className="rail">{favs.map(e => <button key={e.id} className="mini" onClick={() => go('exercise', e.id)}><ExPic id={e.id} /><b>{e.name}</b></button>)}</div></section>}
    <div className="links2">
      <button className="row" onClick={() => go('gym')}><Icon n="bell" /><span><b>הציוד בחדר</b><small>{snap.equipment.filter(e => e.status === 'available').length} פריטים זמינים</small></span><Icon n="next" s={18} /></button>
      <button className="row" onClick={() => go('exercises')}><Icon n="search" /><span><b>ספריית תרגילים</b><small>{snap.exercises.filter(e => e.active_revision_id && !e.archived_at).length} תרגילים מאושרים</small></span><Icon n="next" s={18} /></button>
    </div>
    {repo.kind === 'demo' && <p className="fine">כל השמות, האימונים והמספרים כאן הם נתוני דמו סינתטיים.</p>}
  </main>
}
export function PointText({ p }: { p: { weight: number | null; reps: number | null; seconds: number | null } }) {
  const { snap } = useApp()
  if (p.seconds !== null && !p.reps) return <><Num>{p.seconds}</Num> שנ׳</>
  return p.weight !== null ? <><Num>{p.weight}</Num> {snap.me.units === 'kg' ? 'ק״ג' : 'ליב׳'} × <Num>{p.reps}</Num></> : <><Num>{p.reps}</Num> חזרות</>
}
export function ExPic({ id, eq, cls }: { id: string; eq?: string | null; cls?: string }) {
  const { snap } = useApp(), e = snap.exercises.find(x => x.id === id)
  const q = snap.equipment.find(x => x.id === eq) ?? snap.equipment.find(x => e?.equipment_ids.includes(x.id) && x.media.length && x.status !== 'archived')
  return <Pic k={q?.media[0]?.thumb_key} alt={q?.name ?? e?.name ?? ''} cls={cls ?? 'thumb'} icon={e?.metric === 'time' ? 'clock' : e?.bodyweight ? 'user' : 'bell'} />
}
