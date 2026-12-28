import { expect, test, type Page } from '@playwright/test'
import { LOCAL, btn, goto, stock } from './util'

/** תחליף ל-window.claude לפי חוזה 0.2.114: מאגר אחד לכל המכשירים, מחוץ לדפדפן */
const store = () => ({ docs: new Map<string, string>(), blobs: new Map<string, string>(), pages: new Set<Page>(), down: new Set<Page>(), writes: [] as string[] })
async function device(page: Page, s: ReturnType<typeof store>) {
  await page.exposeFunction('__get', () => (s.down.has(page) ? null : [...s.docs]))
  await page.exposeFunction('__put', async (k: string, v: string | null) => {
    if (s.down.has(page)) return 'unavailable'
    if (v && v.length > 256 * 1024) return 'invalid_argument'
    if (!/^data\/users\/u_1\/[A-Za-z0-9_.~:@+-]+$/.test(k)) return 'invalid_argument'
    s.writes.push(k); if (v === null) s.docs.delete(k); else s.docs.set(k, v)
    for (const p of s.pages) if (!s.down.has(p)) void p.evaluate(() => (window as unknown as { __tick?: () => void }).__tick?.()).catch(() => {})
    return ''
  })
  await page.exposeFunction('__blob', (id: string | null, v: string) => { if (id) { s.blobs.delete(id); return id } const n = `b${s.blobs.size + 1}`; s.blobs.set(n, v); return n })
  await page.route('**/_blob/*', r => r.fulfill({ contentType: 'image/jpeg', body: Buffer.from(s.blobs.get(r.request().url().split('/').pop()!) ?? '', 'base64') }))
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, (...a: unknown[]) => Promise<unknown>> & { __tick: () => void; claude: unknown }
    const ls = new Set<() => void>(); (w as { __tick: () => void }).__tick = () => ls.forEach(f => f())
    const freeze = (o: unknown): unknown => { if (o && typeof o === 'object') { Object.values(o).forEach(freeze); Object.freeze(o) } return o }
    const put = async (k: string, v: string | null) => { const code = await w.__put(k, v); if (code) throw { code, message: code } }
    const db = { collection: (p: string) => { if (p.split('/').length % 2 === 0) throw new TypeError(p); return {
      doc: (id: string) => ({ set: (d: unknown) => put(`${p}/${id}`, JSON.stringify(d)), delete: () => put(`${p}/${id}`, null) }),
      onSnapshot: (next: (s: unknown) => void) => { const f = async () => { const all = await w.__get() as [string, string][] | null; if (all) next({ docs: all.filter(([k]) => k.startsWith(p + '/')).map(([k, v]) => ({ id: k.split('/').pop(), data: () => freeze(JSON.parse(v)) })), metadata: { fromCache: false, hasPendingWrites: false } }) }
        next({ docs: [], metadata: { fromCache: true, hasPendingWrites: false } }); ls.add(f); void f(); return () => ls.delete(f) } } } }
    const assets = { upload: async (b: Blob) => { const u = new Uint8Array(await b.arrayBuffer()); let t = ''; u.forEach(c => { t += String.fromCharCode(c) }); return { id: await w.__blob(null, btoa(t)) } }, delete: (id: string) => w.__blob(id, '') }
    w.claude = { use: async (n: string) => ({ db, assets, user: { id: async () => 'u_1' } } as Record<string, unknown>)[n] ?? null }
  })
  s.pages.add(page)
}
const setup = async (page: Page) => {
  await page.getByLabel('שם החדר').fill('החדר שלי'); await btn(page, 'יצירת החדר').click()
  await page.getByLabel('אני בן/בת 18 ומעלה').check(); await btn(page, 'המשך').click(); await btn(page, 'המשך').click(); await btn(page, 'ראשון').click(); await btn(page, 'סיום').click()
  await expect(page.locator('.home')).toBeVisible()
}

test('חשבון: הקמה, תמונה, אימון עם נתק, מכשיר שני, מחיקה', async ({ browser }) => {
  const s = store(), A = await (await browser.newContext()).newPage(), B = await (await browser.newContext()).newPage()
  const errs: string[] = []; for (const p of [A, B]) p.on('pageerror', e => errs.push(e.message)); await device(A, s); await device(B, s)
  await A.goto(LOCAL); await expect(A.getByText('בחשבון Claude שלך')).toBeVisible(); await btn(A, 'לחדר שלי').click(); await expect(A.getByLabel('שם החדר')).toBeVisible()
  expect(s.docs.size).toBe(0) // לא שומרים טיוטה לפני פעולה
  await setup(A); expect([...s.docs.keys()].some(k => k.includes('/eq-'))).toBe(true)
  // ציוד חדש עם תמונה, ותרגילים
  await stock(A, true); expect(s.blobs.size).toBe(2); await goto(A, 'gym'); await expect(A.locator('img[src^="/_blob/"]').first()).toBeVisible()
  await expect.poll(() => [...s.docs.keys()].filter(k => k.includes('/ex-')).length).toBeGreaterThan(5)
  for (const [k, v] of s.docs) if (k.includes('/ex-')) { const d = JSON.parse(v), r = d.item.revisions[0]; r.status = 'approved'; r.approver_name = 'בדיקה'; d.item.active_revision_id = r.id; s.docs.set(k, JSON.stringify(d)) }
  // מכשיר שני רואה את אותו חדר
  await B.goto(LOCAL); await btn(B, 'לחדר שלי').click(); await expect(B.locator('.home')).toBeVisible(); await goto(B, 'gym'); await expect(B.getByText('מזרן בדיקה')).toBeVisible()
  await A.reload(); await goto(A, 'planedit'); await btn(A, 'מילוי מהיר').click(); await btn(A, 'שמירת התוכנית').click(); await expect(A.locator('.day').first()).toBeVisible()
  await goto(B, 'plan'); await expect(B.locator('.day').first()).toBeVisible() // הגיע בלי רענון
  await goto(A, 'home'); await btn(A, /התחל/).click(); await btn(A, 'מתחילים').click(); await expect(A.locator('.live')).toBeVisible()
  await expect(A.locator('.sync')).toHaveText('נשמר')
  s.down.add(A); await A.locator('.dial input').first().fill('12.5'); await btn(A, 'סט בוצע').click(); await expect(A.locator('.sync')).not.toHaveText('נשמר'); await A.reload(); s.down.delete(A)
  if (!(await A.locator('.live').count())) { await A.waitForTimeout(300); if (await btn(A, 'ניסיון נוסף').isVisible()) await btn(A, 'ניסיון נוסף').click() }
  await expect(A.locator('.sets .completed')).toHaveCount(1, { timeout: 20000 }); await expect(A.locator('.sync')).toHaveText('נשמר', { timeout: 25000 })
  const w = [...s.docs].filter(([k]) => k.includes('/w-')); expect(w).toHaveLength(1); expect(w[0][1].match(/"state":"completed"/g)).toHaveLength(1)
  // הזמנות לא מוצעות בחדר אישי
  await goto(B, 'admin'); await expect(B.getByText('החדר הזה אישי')).toBeVisible(); await expect(B.getByRole('button', { name: 'הזמנה' })).toHaveCount(0)
  // איפוס מוחק הכול, כולל תמונות
  await goto(B, 'profile'); await btn(B, 'איפוס ומחיקת הנתונים').click(); await B.locator('#del-word').fill('מחיקה'); await btn(B, 'מחיקה לצמיתות').click()
  await expect.poll(() => s.docs.size).toBe(0); await expect.poll(() => s.blobs.size).toBe(0); await expect(btn(B, 'לחדר שלי')).toBeVisible()
  expect(errs).toEqual([])
})
test('חדר שהוקם קודם בדפדפן עובר לחשבון', async ({ page }) => {
  await page.goto(LOCAL); await btn(page, 'לחדר שלי').click(); await setup(page)
  const s = store(); await device(page, s); await page.reload(); await expect(page.locator('.home')).toBeVisible()
  await expect(page.locator('.pbar')).toHaveCount(0); await expect.poll(() => [...s.docs.keys()].some(k => k.endsWith('/core'))).toBe(true); expect([...s.docs.values()].join()).toContain('החדר שלי')
})
test('כשהשמירה נכשלת לא מציגים שנשמר', async ({ page }) => {
  const s = store(); await device(page, s); await page.goto(LOCAL); await btn(page, 'לחדר שלי').click(); await page.getByLabel('שם החדר').fill('x'); s.down.add(page)
  await btn(page, 'יצירת החדר').click(); await expect(page.getByText('השמירה לא הצליחה')).toBeVisible(); await expect(page.getByLabel('שם החדר')).toBeVisible()
  s.down.delete(page); await btn(page, 'יצירת החדר').click(); await expect(page.getByLabel('אני בן/בת 18 ומעלה')).toBeVisible()
})
