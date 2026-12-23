// פידבק – יצירה ועריכה של עובדים. רק מנהל פעיל יכול לקרוא לפונקציה.
// פריסה: Edge Functions → admin-users, עם Verify JWT כבוי (האימות נעשה בקוד)
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const LOGIN_DOMAIN = "staff.feedback-pets.app"; // חייב להיות זהה ל-config.js
const USERNAME_RE = /^[a-z0-9._-]{3,30}$/;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "שיטה לא נתמכת" }, 405);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: { user } } = await admin.auth.getUser(jwt);
  if (!user) return json({ error: "יש להתחבר מחדש" }, 401);

  const { data: me } = await admin.from("profiles").select("role, active").eq("id", user.id).single();
  if (me?.role !== "manager" || !me.active) return json({ error: "רק מנהל יכול לבצע פעולה זו" }, 403);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "בקשה לא תקינה" }, 400); }

  const log = (action: string, entity_id: string, details: unknown) =>
    admin.from("activity_log").insert({ actor_id: user.id, action, entity: "profiles", entity_id, details });

  if (body.action === "create") {
    const full_name = String(body.full_name ?? "").trim();
    const username = String(body.username ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    const phone = String(body.phone ?? "").trim() || null;
    const role = ["manager", "lead", "warehouse", "courier"].includes(String(body.role)) ? String(body.role) : "employee";
    if (!full_name) return json({ error: "חסר שם מלא" }, 400);
    if (!USERNAME_RE.test(username)) return json({ error: "שם משתמש: 3–30 תווים באנגלית קטנה, ספרות, נקודה או מקף" }, 400);
    if (password.length < 6) return json({ error: "הסיסמה צריכה לפחות 6 תווים" }, 400);

    // קוד הזמנה סודי: בלעדיו מסד הנתונים חוסם יצירת משתמשים (אין הרשמה ציבורית)
    const { data: secret } = await admin.from("app_secrets").select("value").eq("key", "invite").single();
    const { data, error } = await admin.auth.admin.createUser({
      email: `${username}@${LOGIN_DOMAIN}`,
      password,
      email_confirm: true,
      user_metadata: { full_name, username, invite: secret?.value },
    });
    if (error) {
      const taken = /already|registered|exists/i.test(error.message);
      return json({ error: taken ? "שם המשתמש כבר תפוס" : error.message }, 400);
    }
    const id = data.user.id;
    await admin.from("profiles").update({ full_name, username, phone, role }).eq("id", id);
    await log("employee.created", id, { full_name, username, role });
    return json({ id });
  }

  if (body.action === "update") {
    const id = String(body.id ?? "");
    if (!id) return json({ error: "חסר מזהה עובד" }, 400);
    const patch: Record<string, unknown> = {};
    if (typeof body.full_name === "string" && body.full_name.trim()) patch.full_name = body.full_name.trim();
    if (typeof body.phone === "string") patch.phone = body.phone.trim() || null;
    if (["manager", "lead", "employee", "warehouse", "courier"].includes(String(body.role))) patch.role = body.role;
    if (typeof body.active === "boolean") patch.active = body.active;

    if (id === user.id && ((patch.role && patch.role !== "manager") || patch.active === false))
      return json({ error: "אי אפשר להוריד הרשאות או להשבית את עצמך" }, 400);

    if (typeof body.password === "string" && body.password) {
      if (body.password.length < 6) return json({ error: "הסיסמה צריכה לפחות 6 תווים" }, 400);
      const { error } = await admin.auth.admin.updateUserById(id, { password: body.password });
      if (error) return json({ error: error.message }, 400);
    }
    if (typeof patch.active === "boolean") {
      // עובד מושבת לא יכול להתחבר עד שיופעל מחדש
      await admin.auth.admin.updateUserById(id, { ban_duration: patch.active ? "none" : "876000h" });
    }
    if (Object.keys(patch).length) {
      const { error } = await admin.from("profiles").update(patch).eq("id", id);
      if (error) return json({ error: error.message }, 400);
    }
    await log("employee.updated", id, { ...patch, password_changed: !!body.password });
    return json({ ok: true });
  }

  return json({ error: "פעולה לא מוכרת" }, 400);
});
