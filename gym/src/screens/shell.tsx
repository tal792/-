import { useEffect, type JSX } from 'react'
import type { Snapshot } from '../domain/types'
import { Logo, useApp, useLive } from '../ui/app'
import { Icon } from '../ui/kit'
import { EquipmentPage, GymRoom } from './gym'
import { Home } from './home'
import { ExercisePage, Exercises } from './library'
import { Admin, More, Profile } from './more'
import { Plan, PlanEdit } from './plan'
import { Progress } from './progress'
import { CreateGym, Onboarding } from './setup'
import { Summary, WorkoutPage } from './workout'

const PAGES: Record<string, [() => JSX.Element, string]> = {
  home: [Home, 'home'], plan: [Plan, 'plan'], planedit: [PlanEdit, 'plan'], workout: [WorkoutPage, 'workout'], summary: [Summary, 'progress'], progress: [Progress, 'progress'],
  more: [More, 'more'], gym: [GymRoom, 'gym'], equipment: [EquipmentPage, 'gym'], exercises: [Exercises, 'exercises'], exercise: [ExercisePage, 'exercises'], profile: [Profile, 'profile'], admin: [Admin, 'admin'],
}
export function Shell({ snap }: { snap: Snapshot }) {
  const { route, id, go, offline } = useApp(), live = useLive(), [Page, tab] = PAGES[route] ?? PAGES.home, open = live.session?.state === 'in_progress'
  useEffect(() => { document.title = snap.gym ? `${snap.gym.name} · TAL GYM AI` : 'TAL GYM AI' }, [snap.gym])
  if (!snap.gym) return <CreateGym />
  if (!snap.prefs || !snap.me.adult) return <Onboarding />
  const main: [string, string, string][] = [['home', 'home', 'בית'], ['plan', 'plan', 'תוכנית'], ['workout', 'play', open ? 'ממשיכים' : 'אימון'], ['progress', 'stats', 'התקדמות']]
  const side: [string, string, string][] = [['gym', 'bell', 'הציוד בחדר'], ['exercises', 'search', 'תרגילים'], ['profile', 'user', 'פרופיל'], ...(snap.role !== 'member' ? [['admin', 'gear', 'ניהול החדר'] as [string, string, string]] : [])]
  const Tab = ([r, i, t]: [string, string, string], cls = '') => <button key={r} className={`${cls} ${r === 'workout' && open ? 'live-on' : ''}`} aria-current={tab === r || (r === 'more' && !main.some(m => m[0] === tab)) ? 'page' : undefined} onClick={() => go(r)}><Icon n={i} /><span>{t}</span></button>
  return <div className={`shell ${route === 'workout' && open ? 'in-live' : ''}`}>
    <nav className="tabs" aria-label="ניווט ראשי"><div className="tabs-logo"><Logo /><small>{snap.gym.name}</small></div>{main.map(t => Tab(t))}{Tab(['more', 'more', 'עוד'], 'mob')}{side.map(t => Tab(t, 'desk'))}</nav>
    <div className="view">{offline && <p className="off" role="status">אין רשת. מוצג העותק השמור בטלפון, ואימון נשמר ויסונכרן אחר כך.</p>}<Page key={route + id} /></div>
  </div>
}
