import { expect, test } from '@playwright/test'
import { CLOUD, PW, approveAll, btn, goto, join, newOwner, onboard, sql, stock } from './util'

const sets = (email: string) => sql(`select count(*) from public.workout_sets w join public.workout_items i on i.id=w.item_id join public.workout_sessions s on s.id=i.session_id join auth.users u on u.id=s.member_id where u.email='${email}' and w.state='completed'`)
const sessions = (email: string) => sql(`select string_agg(state, ',' order by started_at) from public.workout_sessions s join auth.users u on u.id=s.member_id where u.email='${email}'`)

test('מסע מלא: הקמה, תמונה, אישורים, תוכנית, אימון, רענון, אופליין, סיכום, תיקון', async ({ page, context }) => {
  const email = await newOwner(page)
  await stock(page, true); approveAll(email); await page.reload()
  await goto(page, 'planedit'); await btn(page, 'מילוי מהיר').click(); await btn(page, 'שמירת התוכנית').click(); await expect(page.locator('.day')).toHaveCount(7)
  await goto(page, 'home'); await btn(page, 'התחל אימון').click(); await btn(page, 'מתחילים').dblclick(); await expect(page.locator('.live')).toBeVisible()
  await expect(page.locator('.sync')).toHaveText('נשמר'); expect(sessions(email)).toBe('in_progress')
  // בלי משקל אי אפשר לסמן
  await expect(btn(page, 'צריך להזין משקל')).toBeDisabled()
  await page.locator('.dial input').first().fill('12.5'); await btn(page, 'סט בוצע').dblclick()
  await expect(page.locator('.rest')).toBeVisible(); await expect(page.locator('.sets .completed')).toHaveCount(1); await expect(page.locator('.sync')).toHaveText('נשמר'); expect(sets(email)).toBe('1')
  await page.reload(); await expect(page.locator('.sets .completed')).toHaveCount(1); await expect(page.locator('.rest')).toBeVisible()
  // אופליין: רישום, רענון מלא בלי רשת, וחזרה
  await page.evaluate(() => navigator.serviceWorker.ready); await page.reload(); await expect(page.locator('.live')).toBeVisible()
  const API = /127\.0\.0\.1:54321/ // setOffline לבדו לא תופס אחרי רענון דרך service worker
  await context.route(API, r => r.abort()); await context.setOffline(true)
  await btn(page, 'סט בוצע').click(); await expect(page.locator('.sync')).toHaveText('שמור בטלפון')
  await page.reload(); await expect(page.locator('.sets .completed')).toHaveCount(2); expect(sets(email)).toBe('1')
  await context.unroute(API); await context.setOffline(false); await expect(page.locator('.sync')).toHaveText('נשמר', { timeout: 25000 }); expect(sets(email)).toBe('2')
  // דילוג, החלפה, סיום מוקדם
  await btn(page, 'דילוג על הסט').click(); await btn(page, 'החלפה').click(); await page.locator('dialog .list .row').first().click(); await expect(page.getByText('התרגיל הוחלף באימון')).toBeVisible()
  await btn(page, 'אפשרויות').click(); await page.locator('dialog .row', { hasText: 'סיום אימון' }).click(); await btn(page, 'סיום ושמירה').click()
  await expect(page.getByRole('heading', { name: 'כל הכבוד' })).toBeVisible(); await expect(page.locator('.sum3 div').nth(1)).toHaveText('2סטים')
  await expect.poll(() => sessions(email)).toBe('completed')
  await page.locator('.setchip').first().click(); await page.locator('dialog .dial input').nth(1).fill('7'); await btn(page, 'שמירה').click(); await expect(page.locator('.setchip').first()).toContainText('7')
  await expect.poll(() => sql(`select count(*) from public.set_corrections c join public.workout_sets w on w.id=c.set_id join public.workout_items i on i.id=w.item_id join public.workout_sessions s on s.id=i.session_id join auth.users u on u.id=s.member_id where u.email='${email}'`)).toBe('1')
  await goto(page, 'progress'); await expect(page.locator('.bars div').last().locator('b')).toHaveText('1')
})

test('הזמנה, תפקידים, ציוד מושבת, גישת מאמן והצעת תוכנית', async ({ page, browser }) => {
  const email = await newOwner(page); await stock(page); approveAll(email); await page.reload()
  await goto(page, 'admin'); await btn(page, 'הזמנה').click(); await btn(page, 'יצירת קישור').click()
  const link = await page.getByLabel('קישור הזמנה').inputValue(); await btn(page, 'סגירה').click()
  const m = await (await browser.newContext()).newPage(); await join(m, link, 'מתאמן בדיקה'); await onboard(m)
  const x = await (await browser.newContext()).newPage(); await join(x, link, 'לא מוזמן'); await expect(x.getByRole('alert')).toContainText('כבר נוצלה')
  await goto(m, 'admin'); await expect(m.getByText('אין הרשאה')).toBeVisible()
  // בלי גישה בעל החדר לא רואה מתאמנים; אחרי מתן גישה הוא מציע
  await goto(m, 'profile'); await m.locator('.row', { hasText: 'גישה למאמן' }).click(); await m.locator('dialog').getByRole('button', { name: 'תוכנית', exact: true }).click(); await expect(m.getByText('הגישה עודכנה')).toBeVisible()
  await page.reload(); await btn(page, 'הצעת תוכנית').click(); await btn(page, 'מילוי מהיר').click(); await btn(page, 'שליחה לאישור').click(); await expect(page.getByText('ההצעה נשלחה')).toBeVisible()
  await goto(m, 'plan'); await m.reload(); await expect(m.getByText('עוד אין תוכנית')).toBeVisible(); await btn(m, 'אישור').click(); await expect(m.locator('.day').first()).toBeVisible()
  await m.locator('.day-head').first().click()
  // השבתת ציוד נעלמת מהבחירה
  await goto(page, 'gym'); await page.locator('.eq', { hasText: 'משקולות' }).click(); await btn(page, 'סימון כלא זמין').click(); await expect(page.locator('.status')).toHaveText('לא זמין כרגע')
  await goto(m, 'planedit'); await m.reload(); await btn(m, 'הוספת תרגיל').click(); await expect(m.locator('dialog .list .row', { hasText: 'פלאנק' }).or(m.locator('dialog .empty')).first()).toBeVisible(); await expect(m.locator('dialog .list .row', { hasText: 'סקוואט' })).toHaveCount(0)
  // השהיה
  await goto(page, 'admin'); await page.locator('.row', { hasText: 'מתאמן בדיקה' }).last().click(); await page.getByRole('radio', { name: 'מושהה' }).click(); await btn(page, 'שמירה').click(); await expect(page.getByText('עודכן')).toBeVisible()
  await m.reload(); await expect(m.getByText('אין לך חדר פעיל')).toBeVisible()
})

test('שני מכשירים: המשך אותו אימון, וקונפליקט מוצג ולא נדרס', async ({ page, browser }) => {
  const email = await newOwner(page); await stock(page); approveAll(email); await page.reload()
  await goto(page, 'planedit'); await btn(page, 'מילוי מהיר').click(); await btn(page, 'שמירת התוכנית').click(); await btn(page, 'התחל אימון').click(); await btn(page, 'מתחילים').click()
  await page.locator('.dial input').first().fill('10'); await btn(page, 'סט בוצע').click(); await expect(page.locator('.sync')).toHaveText('נשמר')
  const b = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(); await b.goto(CLOUD); await b.getByLabel('מייל').fill(email); await b.getByLabel('סיסמה').fill(PW); await btn(b, 'כניסה').click()
  await btn(b, 'המשך אימון').click(); await expect(b.locator('.sets .completed')).toHaveCount(1)
  const fix = async (p: typeof page, r: string) => { await p.locator('.sets .completed').getByRole('button', { name: 'תיקון' }).click(); await p.locator('dialog .dial input').nth(1).fill(r); await p.locator('dialog').getByRole('button', { name: 'שמירה' }).click() }
  await fix(b, '5'); await expect(b.locator('.sync')).toHaveText('נשמר'); await fix(page, '11')
  await expect(page.getByText('הסט הזה עודכן במכשיר אחר')).toBeVisible(); await btn(page, /מה שרשום כאן/).click(); await expect(page.locator('.sync')).toHaveText('נשמר')
  await expect.poll(() => sql(`select w.reps from public.workout_sets w join public.workout_items i on i.id=w.item_id join public.workout_sessions s on s.id=i.session_id join auth.users u on u.id=s.member_id where u.email='${email}'`)).toBe('11')
})
