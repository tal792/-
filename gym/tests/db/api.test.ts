// רץ מול Supabase מקומי בלבד (npm run db:start). יוצר משתמשים סינתטיים דרך ה-API האמיתי.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { execSync } from 'node:child_process'
import { beforeAll, describe, expect, it } from 'vitest'

const URL = 'http://127.0.0.1:54321'
const ANON = process.env.SUPABASE_ANON_KEY ?? 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH' // מפתח ברירת מחדל ציבורי של Supabase מקומי
const sql = (q: string) => execSync('docker exec -i supabase_db_gym psql -U postgres -At', { input: q }).toString().trim()
const uuid = () => crypto.randomUUID()
const mk = () => createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
const ok = <T,>(r: { data: T; error: unknown }) => { if (r.error) throw Object.assign(new Error(JSON.stringify(r.error))); return r.data as NonNullable<T> }
const run = uuid().slice(0, 8)
async function signup(name: string, code: string) {
  const c = mk()
  const r = await c.auth.signUp({ email: `${name}-${run}@example.test`, password: 'Test-pass-123', options: { data: { display_name: name, join_code: code } } })
  if (r.error) throw r.error
  return { c, id: r.data.user!.id }
}
type U = { c: SupabaseClient; id: string }
let owner: U, a: U, b: U, coach: U, owner2: U, gym: string, gym2: string
let eq: string, eq2: string, ex: string, rev: string, usedToken: string

const prog = (over = {}, item = {}) => ({ title: 'תוכנית', goal: 'strength', days: [{ weekday: 1, name: 'A', items: [{ exercise_id: ex, equipment_id: eq, sets: 3, rep_min: 8, rep_max: 10, rest_seconds: 60, ...item }] }], ...over })
const invite = async (role: string) => ok(await owner.c.rpc('create_invitation', { p_gym: gym, p_role: role, p_label: null, p_days: 7 })) as string

beforeAll(async () => {
  owner = await signup('owner', sql('select private.new_setup_code()'))
  gym = ok(await owner.c.rpc('create_gym', { p_name: 'חדר בדיקה' }))
  owner2 = await signup('owner2', sql('select private.new_setup_code()'))
  gym2 = ok(await owner2.c.rpc('create_gym', { p_name: 'חדר אחר' }))
  usedToken = await invite('member')
  a = await signup('a', usedToken)
  b = await signup('b', await invite('member'))
  coach = await signup('coach', await invite('manager'))
  eq = ok(await owner.c.rpc('save_equipment', { p_gym: gym, p: { name: 'משקולות', category: 'dumbbells' } }))
  eq2 = ok(await owner.c.rpc('save_equipment', { p_gym: gym, p: { name: 'ספסל', category: 'bench' } }))
  ok({ ...(await owner.c.rpc('set_equipment_status', { p_id: eq, p_status: 'available' })), data: 1 })
  ex = ok(await owner.c.rpc('save_exercise', { p_gym: gym, p: { name: 'חתירה', metric: 'weight_reps', instructions: ['שלב'], primary_muscles: ['back'], equipment_ids: [eq, eq2] } }))
  rev = ok(await owner.c.from('exercise_revisions').select('id').eq('exercise_id', ex).single()).id
}, 60000)

describe('הרשמה והזמנות', () => {
  it('אין הרשמה בלי הזמנה, עם קוד מומצא או עם הזמנה שכבר שומשה', async () => {
    await expect(signup('x1', '')).rejects.toBeTruthy()
    await expect(signup('x2', 'nope')).rejects.toBeTruthy()
    await expect(signup('x3', usedToken)).rejects.toBeTruthy()
  })
  it('הזמנה שפגה או בוטלה נדחית', async () => {
    const t = await invite('member')
    sql(`update public.invitations set expires_at = now() - interval '1 minute' where token_hash = private.hash('${t}')`)
    await expect(signup('x4', t)).rejects.toBeTruthy()
    const t2 = await invite('member')
    const row = ok(await owner.c.from('invitations').select('id').is('used_at', null).order('created_at', { ascending: false }).limit(1).single())
    ok({ ...(await owner.c.rpc('revoke_invitation', { p_id: row.id })), data: 1 })
    await expect(signup('x5', t2)).rejects.toBeTruthy()
  })
  it('שתי הצטרפויות במקביל – רק אחת מצליחה', async () => {
    const t = await invite('member')
    const r = await Promise.allSettled([signup('p1', t), signup('p2', t)])
    expect(r.filter(x => x.status === 'fulfilled')).toHaveLength(1)
  })
  it('רק בעל החדר מזמין ומשנה תפקידים; hash לא נחשף', async () => {
    for (const u of [a, coach, owner2]) expect((await u.c.rpc('create_invitation', { p_gym: gym, p_role: 'manager', p_label: null, p_days: 7 })).error).toBeTruthy()
    expect((await a.c.rpc('set_member', { p_gym: gym, p_user: a.id, p_role: 'manager', p_status: 'active' })).error).toBeTruthy()
    expect((await a.c.from('memberships').update({ role: 'owner' }).eq('user_id', a.id)).error).toBeTruthy()
    expect((await owner.c.from('invitations').select('token_hash')).error).toBeTruthy()
    expect((await a.c.rpc('create_gym', { p_name: 'x' })).error).toBeTruthy()
  })
})

describe('ציוד ותרגילים', () => {
  it('טיוטות מוסתרות ממתאמנים; אישור רק למנהל', async () => {
    expect(ok(await a.c.from('equipment').select('id')).map(x => x.id)).toEqual([eq])
    expect(ok(await a.c.from('exercises').select('id'))).toHaveLength(0)
    expect((await a.c.rpc('save_program', { p_gym: gym, p_member: a.id, p: prog() })).error?.message).toBe('exercise_not_approved')
    expect((await a.c.rpc('review_exercise', { p_revision: rev, p_approve: true, p_approver: 'a' })).error).toBeTruthy()
    expect((await owner.c.rpc('review_exercise', { p_revision: rev, p_approve: true, p_approver: ' ' })).error?.message).toBe('incomplete')
    expect((await owner.c.rpc('review_exercise', { p_revision: rev, p_approve: true, p_approver: 'בודק' })).error).toBeNull()
    expect(ok(await a.c.from('exercises').select('id'))).toHaveLength(1)
  })
  it('חדר אחר לא רואה ולא משנה', async () => {
    for (const t of ['equipment', 'exercises', 'exercise_revisions', 'programs'])
      expect(ok(await owner2.c.from(t).select('*').eq('gym_id', gym))).toHaveLength(0)
    expect((await owner2.c.rpc('set_equipment_status', { p_id: eq, p_status: 'archived' })).error).toBeTruthy()
    expect((await owner2.c.rpc('save_equipment', { p_gym: gym2, p: { id: eq, name: 'גנוב', category: 'other' } })).error).toBeTruthy()
    expect((await owner2.c.rpc('save_exercise', { p_gym: gym2, p: { id: ex, name: 'גנוב', metric: 'reps' } })).error).toBeTruthy()
  })
})

describe('תוכניות', () => {
  it('תוכנית תקינה נשמרת; ציוד לא זמין, מזויף או חסר נדחה', async () => {
    const v = ok(await a.c.rpc('save_program', { p_gym: gym, p_member: a.id, p: prog() }))
    expect(ok(await a.c.from('programs').select('active_version_id').single()).active_version_id).toBe(v)
    expect((await a.c.rpc('save_program', { p_gym: gym, p_member: a.id, p: prog({}, { equipment_id: eq2 }) })).error?.message).toBe('equipment_unavailable')
    expect((await a.c.rpc('save_program', { p_gym: gym, p_member: a.id, p: prog({}, { equipment_id: null }) })).error?.message).toBe('equipment_required')
    expect((await a.c.rpc('save_program', { p_gym: gym, p_member: a.id, p: prog({}, { exercise_id: uuid() }) })).error?.message).toBe('exercise_not_approved')
    // כישלון לא השאיר גרסה חצי-שמורה
    expect(ok(await a.c.from('program_versions').select('id'))).toHaveLength(1)
  })
  it('חבר אחר, מאמן בלי הרשאה ובעל החדר לא רואים; עם הרשאה כן; ביטול נועל', async () => {
    for (const u of [b, coach, owner, owner2]) {
      expect(ok(await u.c.from('programs').select('id').eq('member_id', a.id))).toHaveLength(0)
      expect((await u.c.rpc('save_program', { p_gym: gym, p_member: a.id, p: prog() })).error).toBeTruthy()
    }
    expect((await a.c.rpc('set_trainer_access', { p_gym: gym, p_trainer: b.id, p_scopes: ['programs'] })).error?.message).toBe('not_trainer')
    expect((await a.c.rpc('set_trainer_access', { p_gym: gym, p_trainer: coach.id, p_scopes: ['programs'] })).error).toBeNull()
    const before = ok(await a.c.from('programs').select('active_version_id').single()).active_version_id
    const v = ok(await coach.c.rpc('save_program', { p_gym: gym, p_member: a.id, p: prog({ title: 'מהמאמן' }) }))
    expect(ok(await a.c.from('programs').select('active_version_id').single()).active_version_id).toBe(before) // הצעה לא משנה כלום לפני אישור
    expect((await coach.c.rpc('respond_program', { p_version: v, p_accept: true })).error).toBeTruthy()
    expect((await a.c.rpc('respond_program', { p_version: v, p_accept: true })).error).toBeNull()
    expect(ok(await a.c.from('programs').select('active_version_id').single()).active_version_id).toBe(v)
    expect(ok(await coach.c.from('workout_sessions').select('id'))).toHaveLength(0)
    ok({ ...(await a.c.rpc('set_trainer_access', { p_gym: gym, p_trainer: coach.id, p_scopes: [] })), data: 1 })
    expect(ok(await coach.c.from('programs').select('id'))).toHaveLength(0)
  })
})

describe('אימון חי', () => {
  const s = uuid(), i = uuid(), set1 = uuid(), at = new Date().toISOString()
  const m = (type: string, extra = {}, session = s) => ({ id: uuid(), session_id: session, type, ...extra })
  const setM = (base_rev: number, over = {}) => m('set', { base_rev, set: { id: set1, item_id: i, sort_order: 0, weight: 20, unit: 'kg', reps: 10, state: 'completed', completed_at: at, ...over } })
  const sync = async (u: U, ms: unknown[]) => ok(await u.c.rpc('sync_workout', { p_gym: gym, p_mutations: ms })) as { status: string; rev?: number; session_id?: string }[]
  it('התחלה וסט; שליחה חוזרת לא מכפילה; אימון פתוח שני נדחה', async () => {
    const day = ok(await a.c.from('program_days').select('id, planned_items(id)').limit(1).single())
    const q = [m('start', { at, title: 'A', day_id: day.id }), m('item', { item: { id: i, exercise_revision_id: rev, equipment_id: eq, sort_order: 0, planned_item_id: day.planned_items[0].id } }), setM(0)]
    expect((await sync(a, q)).map(x => x.status)).toEqual(['ok', 'ok', 'ok'])
    expect((await sync(a, q)).map(x => x.status)).toEqual(['ok', 'ok', 'ok'])
    expect(ok(await a.c.from('workout_sets').select('rev'))).toEqual([{ rev: 1 }])
    expect(ok(await a.c.from('workout_items').select('planned').single()).planned.sets).toBe(3)
    expect((await sync(a, [m('start', { at, title: 'B' }, uuid())]))[0]).toMatchObject({ status: 'open_elsewhere', session_id: s })
  })
  it('שינוי ממכשיר אחר מוחזר כקונפליקט ולא נדרס', async () => {
    expect((await sync(a, [setM(1, { reps: 9 })]))[0]).toMatchObject({ status: 'ok', rev: 2 })
    expect((await sync(a, [setM(1, { reps: 5 })]))[0]).toMatchObject({ status: 'conflict', set: { reps: 9 } })
    expect(ok(await a.c.from('workout_sets').select('reps').single()).reps).toBe(9)
  })
  it('אדם אחר לא קורא ולא כותב לאימון', async () => {
    for (const u of [b, owner, coach]) for (const t of ['workout_sessions', 'workout_items', 'workout_sets', 'set_corrections'])
      expect(ok(await u.c.from(t).select('*'))).toHaveLength(0)
    expect((await b.c.rpc('sync_workout', { p_gym: gym, p_mutations: [setM(2, { reps: 1 })] })).error).toBeTruthy()
    expect((await a.c.from('workout_sets').update({ reps: 99 }).eq('id', set1)).error).toBeTruthy()
    expect((await owner2.c.rpc('sync_workout', { p_gym: gym, p_mutations: [m('start', { at, title: 'x' }, uuid())] })).error).toBeTruthy()
  })
  it('סיום, ואז תיקון נרשם בהיסטוריה; שינוי תוכנית לא נוגע באימון', async () => {
    expect((await sync(a, [m('finish', { at })]))[0].status).toBe('ok')
    expect((await sync(a, [setM(2, { reps: 8 })]))[0]).toMatchObject({ status: 'ok', rev: 3 })
    const c = ok(await a.c.from('set_corrections').select('before, after').single())
    expect([c.before.reps, c.after.reps]).toEqual([9, 8])
    ok(await a.c.rpc('save_program', { p_gym: gym, p_member: a.id, p: prog({ title: 'חדשה' }) }))
    expect(ok(await a.c.from('workout_items').select('planned').single()).planned.sets).toBe(3)
  })
})

describe('נתונים אישיים', () => {
  it('מדידות ומגבלות רק לבעליהן', async () => {
    expect((await a.c.from('measurements').insert({ gym_id: gym, user_id: a.id, type: 'weight', value: 80, unit: 'kg', measured_at: '2026-12-01' })).error).toBeNull()
    expect((await a.c.from('member_private_data').insert({ gym_id: gym, user_id: a.id, limitations: 'x' })).error).toBeNull()
    expect((await b.c.from('measurements').insert({ gym_id: gym, user_id: a.id, type: 'weight', value: 1, unit: 'kg', measured_at: '2026-12-01' })).error).toBeTruthy()
    for (const u of [owner, coach, b]) for (const t of ['measurements', 'member_private_data'])
      expect(ok(await u.c.from(t).select('*'))).toHaveLength(0)
    const o = ok(await owner.c.rpc('admin_overview', { p_gym: gym }))
    expect(Object.keys(o).sort()).toEqual(['members', 'programs', 'workouts7'])
  })
  it('משתמש לא מחובר לא מקבל כלום', async () => {
    const c = mk()
    for (const t of ['gyms', 'profiles', 'workout_sessions']) expect((await c.from(t).select('*')).error).toBeTruthy()
    expect((await c.rpc('export_my_data')).error).toBeTruthy()
  })
  it('השהיה חוסמת גישה מיד', async () => {
    ok({ ...(await owner.c.rpc('set_member', { p_gym: gym, p_user: b.id, p_role: 'member', p_status: 'suspended' })), data: 1 })
    expect(ok(await b.c.from('equipment').select('id'))).toHaveLength(0)
  })
})

describe('תמונות', () => {
  const jpg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' })
  it('העלאה רק למנהל, רק לחדר שלו, רק סוג וגודל מותרים; קריאה לפי פרסום', async () => {
    const id = uuid(), k = `${gym}/${id}.jpg`, t = `${gym}/${id}_t.jpg`, S = (u: U) => u.c.storage.from('gym-media')
    expect((await S(a).upload(k, jpg)).error).toBeTruthy()
    expect((await S(owner2).upload(k, jpg)).error).toBeTruthy()
    expect((await S(owner).upload(`${gym}/../${gym2}/x.jpg`, jpg)).error).toBeTruthy()
    expect((await S(owner).upload(k, new Blob(['<svg/>'], { type: 'image/svg+xml' }))).error).toBeTruthy()
    expect((await S(owner).upload(k, new Blob([new Uint8Array(6e6)], { type: 'image/jpeg' }))).error).toBeTruthy()
    expect((await S(owner).upload(k, jpg)).error).toBeNull()
    expect((await S(owner).upload(t, jpg)).error).toBeNull()
    expect((await owner.c.rpc('add_equipment_media', { p_equipment: eq2, p_key: k, p_thumb: t })).error).toBeNull()
    expect((await S(a).createSignedUrl(k, 60)).error).toBeTruthy() // eq2 עדיין טיוטה
    ok({ ...(await owner.c.rpc('set_equipment_status', { p_id: eq2, p_status: 'available' })), data: 1 })
    const url = (await S(a).createSignedUrl(k, 1)).data!.signedUrl
    expect((await fetch(url)).status).toBe(200)
    expect((await S(owner2).createSignedUrl(k, 60)).error).toBeTruthy()
    await new Promise(r => setTimeout(r, 2200))
    expect((await fetch(url)).status).toBe(400) // קישור שפג
  })
})

describe('ייצוא ומחיקה', () => {
  it('ייצוא מחזיר רק את שלי; מחיקה מוחקת הכול ולא פוגעת באחרים; בעל חדר לא נמחק', async () => {
    const e = ok(await a.c.rpc('export_my_data'))
    expect(e.workouts).toHaveLength(1); expect(e.measurements).toHaveLength(1); expect(e.programs.length).toBeGreaterThan(1)
    expect(JSON.stringify(e)).not.toContain(b.id)
    expect((await owner.c.rpc('delete_my_account')).error?.message).toBe('owner_cannot_delete')
    expect((await a.c.rpc('delete_my_account')).error).toBeNull()
    expect(sql(`select count(*) from public.workout_sessions where member_id='${a.id}'`)).toBe('0')
    expect(sql(`select count(*) from public.exercises where gym_id='${gym}'`)).toBe('1')
  })
})
