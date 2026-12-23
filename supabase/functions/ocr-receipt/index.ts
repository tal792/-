// פידבק – קריאת פתק משלוח במודל ראייה (Gemini, מכסה חינמית של Google AI Studio).
// קלט: { image: base64 jpeg }. פלט: { name, phone, street, city }. מפתח ב-app_secrets (gemini), אופציונלי gemini_model.
// כל עובד מחובר ופעיל רשאי. Verify JWT כבוי – האימות בקוד.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const PROMPT = `זו תמונה של חשבונית/פתק מחנות "פידבק". מתחת למילה "לכבוד" מודפסים פרטי הלקוח לפי הסדר: שם, רחוב ומספר בית (למשל "דולב 10/א"), יישוב, טלפון.
החזר רק את פרטי הלקוח המודפסים בתוך הבלוק הזה (לא של החנות בראש הפתק, לא "מספר לקוח", לא כתב יד).
אם כתוב "לא נבחר רחוב" – street ריק. אם יש שני טלפונים – הראשון. אם אינך בטוח בשדה – השאר אותו ריק, אל תנחש.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: { user } } = await db.auth.getUser((req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, ""));
  if (!user) return json({ error: "auth" }, 401);
  const { data: me } = await db.from("profiles").select("active").eq("id", user.id).single();
  if (!me?.active) return json({ error: "forbidden" }, 403);
  const { data: sec } = await db.from("app_secrets").select("key, value").in("key", ["gemini", "gemini_model"]);
  const key = sec?.find((s) => s.key === "gemini")?.value, model = sec?.find((s) => s.key === "gemini_model")?.value || "gemini-flash-latest";
  if (!key) return json({ error: "no_key" }, 503);
  let image = "";
  try { image = String((await req.json()).image || ""); } catch { /* */ }
  if (!image || image.length > 4_000_000) return json({ error: "bad_image" }, 400);
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{ parts: [{ text: PROMPT }, { inline_data: { mime_type: "image/jpeg", data: image } }] }],
      generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: { type: "OBJECT",
        properties: { name: { type: "STRING" }, street: { type: "STRING" }, city: { type: "STRING" }, phone: { type: "STRING" } } } },
    }),
  });
  if (!r.ok) return json({ error: "model", status: r.status, detail: (await r.text()).slice(0, 300) }, 502);
  try {
    const out = JSON.parse((await r.json()).candidates[0].content.parts[0].text);
    const clean = (v: unknown) => String(v ?? "").trim().slice(0, 80);
    return json({ name: clean(out.name), street: /נבחר/.test(out.street) ? "" : clean(out.street), city: clean(out.city), phone: clean(out.phone).replace(/[^\d-]/g, "") });
  } catch { return json({ error: "parse" }, 502); }
});
