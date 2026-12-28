import { execSync } from 'node:child_process'
import { expect, type Page } from '@playwright/test'
export const CLOUD = 'http://127.0.0.1:4301/', LOCAL = 'http://127.0.0.1:4302/'
export const sql = (q: string) => execSync('docker exec -i supabase_db_gym psql -U postgres -At', { input: q }).toString().trim()
export const btn = (p: Page, n: string | RegExp) => p.getByRole('button', { name: n }).first()
export const goto = (p: Page, r: string) => p.evaluate(x => { location.hash = x }, r)
export const mail = (n: string) => `${n}-${crypto.randomUUID().slice(0, 8)}@example.test`
export const PW = 'E2e-pass-1234'

export async function join(p: Page, link: string, name: string, email = mail('u')) {
  await p.goto(link)
  await expect(p).toHaveURL(CLOUD) // קוד ההזמנה נמחק משורת הכתובת
  await p.getByLabel('שם').fill(name); await p.getByLabel('מייל').fill(email); await p.getByLabel('סיסמה').fill(PW)
  await btn(p, 'יצירת חשבון').click()
  return email
}
export async function onboard(p: Page) {
  await p.getByLabel('אני בן/בת 18 ומעלה').check(); await btn(p, 'המשך').click(); await btn(p, 'המשך').click()
  for (const d of [0, 1, 2, 3, 4, 5, 6]) await btn(p, ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'][d]).click()
  await btn(p, 'סיום').click(); await expect(p.locator('.home')).toBeVisible()
}
export async function newOwner(p: Page) {
  const email = await join(p, `${CLOUD}#join-${sql('select private.new_setup_code()')}`, 'בעלים בדיקה')
  await p.getByLabel('שם החדר').fill('חדר בדיקה'); await btn(p, 'יצירת החדר').click(); await onboard(p)
  return email
}
/** ציוד + תרגילים מאושרים, דרך הממשק */
export async function stock(p: Page, photo = false) {
  for (const [n, c] of [['משקולות', 'משקולות יד'], ['מזרן בדיקה', 'מזרן']]) {
    await goto(p, 'gym'); await btn(p, /^ציוד$/).click(); await p.getByLabel('שם', { exact: true }).fill(n); await p.getByRole('radio', { name: c }).click(); await btn(p, 'שמירה').click()
    await expect(p.getByRole('heading', { name: n, level: 1 })).toBeVisible()
    if (photo && c === 'משקולות יד') {
      await btn(p, 'הוספת תמונה').click()
      await p.locator('#photo').setInputFiles({ name: 'x.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not an image') }); await expect(p.getByRole('alert')).toContainText('לא הצלחנו לפתוח')
      await p.locator('#photo').setInputFiles('public/icon-512.png'); await expect(p.locator('.crop canvas')).toBeVisible()
      await btn(p, 'סיבוב').click(); await btn(p, 'שמירת התמונה').click(); await expect(p.locator('img.big')).toBeVisible()
    }
    await btn(p, 'אישור הציוד').click(); await btn(p, 'הציוד תקין, אישור').click(); await expect(p.locator('.status')).toHaveText('זמין')
  }
  await goto(p, 'exercises'); await btn(p, 'הוספה לבדיקה').click(); await expect(p.getByText('הטיוטות נוספו')).toBeVisible()
  // אישור אחד דרך הממשק; השאר ישירות כדי לקצר
  await p.locator('.list .row', { hasText: 'סקוואט גביע' }).click(); await btn(p, 'בדיקה ואישור').click()
  await expect(btn(p, 'אישור ופרסום')).toBeDisabled()
  await p.getByLabel('מי בדק את התוכן?').fill('בודק'); await p.getByLabel(/השלבים, השרירים/).check(); await btn(p, 'אישור ופרסום').click(); await expect(p.getByText('אושר על ידי בודק')).toBeVisible()
}
export const approveAll = (email: string) => sql(`with g as (select m.gym_id from public.memberships m join auth.users u on u.id=m.user_id where u.email='${email}'), r as (update public.exercise_revisions set status='approved', approver_name='בודק', approved_at=now() where status='pending' and gym_id in (select gym_id from g) returning id, exercise_id) update public.exercises x set active_revision_id=r.id from r where x.id=r.exercise_id`)
