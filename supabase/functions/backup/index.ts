// פידבק – גיבוי שבועי של כל הנתונים לדלי backups (נשמרים 8 האחרונים).
// מופעל ע"י pg_cron (כותרת x-cron-secret) או ידנית ע"י מנהל (JWT). Verify JWT כבוי – האימות בקוד.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const KEEP = 8;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  // הרשאה: סוד ה-cron, או מנהל פעיל
  const { data: sec } = await db.from("app_secrets").select("value").eq("key", "cron").single();
  let ok = !!sec?.value && req.headers.get("x-cron-secret") === sec.value;
  if (!ok) {
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: { user } } = await db.auth.getUser(jwt);
    if (user) {
      const { data: me } = await db.from("profiles").select("role, active").eq("id", user.id).single();
      ok = me?.role === "manager" && !!me.active;
    }
  }
  if (!ok) return json({ error: "רק מנהל יכול לגבות" }, 403);

  const { data: snap, error } = await db.rpc("backup_snapshot");
  if (error) return json({ error: error.message }, 500);
  const stamp = new Date().toISOString().slice(0, 16).replace("T", "_").replace(":", "-");
  const body = JSON.stringify(snap);
  const up = await db.storage.from("backups").upload(`backup-${stamp}.json`, new Blob([body], { type: "application/json" }), { upsert: true });
  if (up.error) return json({ error: up.error.message }, 500);

  // משאירים רק את האחרונים
  const { data: files } = await db.storage.from("backups").list("", { sortBy: { column: "name", order: "desc" }, limit: 100 });
  const old = (files ?? []).filter((f) => f.name.startsWith("backup-")).slice(KEEP).map((f) => f.name);
  if (old.length) await db.storage.from("backups").remove(old);
  return json({ ok: true, file: `backup-${stamp}.json`, bytes: body.length, removed: old.length });
});
