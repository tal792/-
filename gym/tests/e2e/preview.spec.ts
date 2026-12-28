import { expect, test } from '@playwright/test'
import { LOCAL, btn, goto } from './util'

for (const [w, h] of [[320, 640], [390, 844], [768, 1024], [1440, 900]]) test(`בלי גלישה לרוחב, ${w}px`, async ({ page }) => {
  const errs: string[] = []; page.on('pageerror', e => errs.push(e.message))
  await page.setViewportSize({ width: w, height: h }); await page.goto(LOCAL); await btn(page, 'לראות חדר דמו מלא').click(); await expect(page.locator('.home')).toBeVisible()
  const check = async (n: string) => {
    await page.waitForTimeout(150)
    const r = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll<HTMLElement>('.shell button, dialog button')].filter(b => b.offsetWidth && b.offsetHeight < 43 && !b.closest('.segs')).map(b => b.className + b.textContent), cut: [...document.querySelectorAll<HTMLElement>('.shell *, dialog *')].filter(x => { const q = x.getBoundingClientRect(); return q.width && (q.left < -1 || q.right > innerWidth + 1) && !x.closest('.rail, .chips, .hero, .tabs') }).map(x => x.className) }))
    expect(r, n).toEqual({ over: 0, small: [], cut: [] }); await page.screenshot({ path: `shots/${w}-${n}.png`, fullPage: true })
  }
  await check('home')
  for (const r of ['plan', 'planedit', 'progress', 'exercises', 'gym', 'more', 'profile', 'admin', 'workout']) { await goto(page, r); await expect(page.locator('h1')).toBeVisible(); await check(r) }
  await goto(page, 'exercises'); await page.locator('.list .row').first().click(); await check('exercise')
  await goto(page, 'progress'); await page.locator('.row', { hasText: 'סטים ·' }).first().click(); await check('summary')
  await goto(page, 'workout'); await btn(page, 'התחל אימון').click(); await btn(page, 'דירוג מאמץ').click(); await check('live'); await btn(page, 'סט בוצע').click(); await expect(page.locator('.rest')).toBeVisible(); await check('rest')
  await btn(page, 'אפשרויות').click(); await check('menu')
  expect(errs).toEqual([])
})

test('הקמת חדר מקומי: שום ציוד לא מאושר מראש, ונתונים נשארים אחרי רענון', async ({ page }) => {
  await page.goto(LOCAL); await btn(page, 'להקים את החדר שלי').click(); await page.getByLabel('שם החדר').fill('החדר שלי'); await btn(page, 'יצירת החדר').click()
  await page.getByLabel('אני בן/בת 18 ומעלה').check(); await btn(page, 'המשך').click(); await btn(page, 'המשך').click(); await btn(page, 'שני').click(); await btn(page, 'סיום').click()
  await expect(btn(page, 'לציוד')).toBeVisible(); await page.reload(); await expect(page.getByRole('heading', { name: 'מאשרים את הציוד' })).toBeVisible()
  await goto(page, 'gym'); await expect(page.locator('.eq .good')).toHaveCount(0)
})
test('כל תפקיד בדמו רואה מה שמותר לו', async ({ page }) => {
  await page.goto(LOCAL); await btn(page, 'לראות חדר דמו מלא').click(); await page.locator('#who').selectOption('member'); await expect(page.getByText('שלום, רוני')).toBeVisible()
  await goto(page, 'gym'); await expect(page.locator('.eq', { hasText: 'קטלבל' })).toHaveCount(0); await goto(page, 'admin'); await expect(page.getByText('אין הרשאה')).toBeVisible()
  await page.locator('#who').selectOption('coach'); await goto(page, 'admin'); await expect(page.getByText('מתאמנים שנתנו לי גישה')).toBeVisible()
})
