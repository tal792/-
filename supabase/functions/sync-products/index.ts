// פידבק – סנכרון קטלוג המוצרים מאתר החנות (WooCommerce Store API): שם, קטגוריה וגדלים.
// מופעלת ע"י מנהל מהאפליקציה (כפתור "עדכון מהאתר"). פריסה עם Verify JWT כבוי – האימות בקוד.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const SHOP = "https://lightskyblue-heron-835992.hostingersite.com";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const unescape = (s: string) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
  .replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();
const PRI = ["משקל", "מידות", "כמות", "גודל כלב", "טעמים", "צבע"];
const num = (t: string) => { const m = t.match(/^\s*([\d.,]+)/); return m ? parseFloat(m[1].replace(",", ".")) : null; };
const fmt = (x: number) => String(Math.round(x * 1000) / 1000);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  // הרשאה: מנהל מחובר, או קריאה מהשרת עם סוד התזמון
  const { data: cron } = await db.from("app_secrets").select("value").eq("key", "cron").single();
  const bySecret = !!cron?.value && req.headers.get("x-cron-secret") === cron.value;
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: { user } } = bySecret ? { data: { user: null } } : await db.auth.getUser(jwt);
  const { data: me } = user ? await db.from("profiles").select("role, active").eq("id", user.id).single() : { data: null };
  if (!bySecret && (me?.role !== "manager" || !me.active)) return json({ error: "רק מנהל יכול לעדכן את הקטלוג" }, 403);

  // deno-lint-ignore no-explicit-any
  const items: any[] = [];
  for (let page = 1; page <= 30; page++) {
    const r = await fetch(`${SHOP}/wp-json/wc/store/v1/products?per_page=100&page=${page}`);
    if (!r.ok) return json({ error: `האתר לא החזיר מוצרים (${r.status})` }, 502);
    const batch = await r.json();
    items.push(...batch);
    if (batch.length < 100) break;
  }

  const rows = new Map<string, unknown>();
  for (const p of items) {
    const name = unescape(p.name);
    if (!name || rows.has(name)) continue;
    const attrs: Record<string, string[]> = {};
    for (const a of p.attributes ?? []) attrs[a.name] = (a.terms ?? []).map((t: { name: string }) => unescape(t.name));
    const key = PRI.find((k) => attrs[k]?.length);
    let unit = "unit", sizes: string[] = [];
    if (key === "משקל") {
      const ts = attrs[key], kg = ts.some((t) => /ק["״]ג/.test(t)), g = ts.some((t) => t.includes("גרם"));
      if (g && !kg) { unit = "g"; sizes = ts.map(num).filter((x) => x !== null).map((x) => fmt(x!)); }
      else { unit = "kg"; sizes = ts.map((t) => { const n = num(t); return n === null ? null : fmt(t.includes("גרם") ? n / 1000 : n); }).filter(Boolean) as string[]; }
    } else if (key === "מידות" || key === "גודל כלב") { unit = "size"; sizes = attrs[key]; }
    else if (key) { unit = "variant"; sizes = attrs[key]; }
    const category = (p.categories ?? []).map((c: { name: string }) => unescape(c.name)).filter((c: string) => c !== "חנות").join(" | ") || null;
    const brand = (p.brands ?? []).map((b: { name: string }) => unescape(b.name))[0] || null;
    rows.set(name, { shop_id: p.id, name, unit, sizes: [...new Set(sizes)], category, brand, active: true });
  }

  const list = [...rows.values()];
  for (let i = 0; i < list.length; i += 200) {
    const { error } = await db.from("products").upsert(list.slice(i, i + 200), { onConflict: "name" });
    if (error) return json({ error: error.message }, 500);
  }
  await db.rpc("apply_brand_suppliers");
  await db.from("activity_log").insert({ actor_id: user?.id ?? null, action: "products.synced", entity: "products", details: { title: `${list.length} מוצרים` } });
  return json({ synced: list.length });
});
