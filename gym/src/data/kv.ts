import { del, get, set } from 'idb-keyval'
// אחסון בדפדפן. אם הדפדפן חוסם – ממשיכים בזיכרון, והממשק מציג שאין שמירה.
const mem = new Map<string, unknown>()
export let persistent = true
export const kv = {
  async get<T>(k: string): Promise<T | undefined> { try { const v = await get<T>(k); return v ?? (mem.get(k) as T) } catch { persistent = false; return mem.get(k) as T } },
  async set(k: string, v: unknown) { mem.set(k, v); try { await set(k, v) } catch { persistent = false } },
  async del(k: string) { mem.delete(k); try { await del(k) } catch { persistent = false } },
}
