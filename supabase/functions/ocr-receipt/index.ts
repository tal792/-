// פידבק – קריאת פתק משלוח במודל ראייה. עדיפות: Claude (מפתח app_secrets.anthropic, דגם ocr_model, ברירת מחדל claude-haiku-5-5);
// אחרת Gemini (app_secrets.gemini, gemini_model). קלט: { image: base64 jpeg }. פלט: { name, phone, street, city, routing }.
// כל עובד מחובר ופעיל רשאי (או x-cron-secret לבדיקות). Verify JWT כבוי – האימות בקוד.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import Anthropic from "npm:@anthropic-ai/sdk";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const PROMPT = `זו תמונה של חשבונית/פתק מחנות "פידבק". מתחת למילה "לכבוד" מודפסים פרטי הלקוח לפי הסדר: שם, רחוב ומספר בית (למשל "דולב 10/א"), יישוב, טלפון.
החזר רק את פרטי הלקוח המודפסים בבלוק הזה (לא של החנות בראש הפתק, לא "מספר לקוח", לא כתב יד).
אם כתוב "לא נבחר רחוב" או "אין רחוב" – street ריק. אם יש שני טלפונים – הראשון, בפורמט 05X-XXXXXXX.
delivery_date: התאריך המודפס מתחת לכותרת "נתונים למשלוח:" (בפורמט DD/MM/YY בפתק) – החזר כ-YYYY-MM-DD; אם אין – ריק.
cash_due: תסתכל על הסכום ליד "סה״כ כולל מע״מ". אם עליו קו, X או קשקוש בעט (מחוק) – "0" (כבר שולם). אם הוא לא מחוק (נקי, או מוקף בעיגול, או שכתוב לידו בכתב יד "מזומן") – הסכום לגבייה במספר בלבד, למשל "149".
routing: הטקסט המודפס מתחת לכותרת "ניתוב:" בתחתית הפתק (הוראות הגעה), אם יש; אחרת ריק.
אם אינך בטוח בשדה – השאר אותו ריק, אל תנחש.
items: כל שורות הפריטים המודפסות בטבלה, לפי הסדר, כולל מתנות ומשלוח. name – שם הפריט בדיוק כפי שמודפס (שם שנמשך לשורה הבאה – לחבר). qty – הכמות במספר; אם לא קריאה – ריק. לא לכלול סיכומים, מע״מ או שורות הנחה. מילה לא קריאה – [?] במקומה.`;
const FIELDS = ["name", "street", "city", "phone", "routing", "delivery_date", "cash_due"] as const;
const ITEMS = { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "qty"], properties: { name: { type: "string" }, qty: { type: "string" } } } };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: sec } = await db.from("app_secrets").select("key, value").in("key", ["anthropic", "ocr_model", "gemini", "gemini_model", "cron"]);
  const S = (k: string) => sec?.find((s) => s.key === k)?.value as string | undefined;
  const cron = req.headers.get("x-cron-secret");
  if (!(cron && cron === S("cron"))) {
    const { data: { user } } = await db.auth.getUser((req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, ""));
    if (!user) return json({ error: "auth" }, 401);
    const { data: me } = await db.from("profiles").select("active").eq("id", user.id).single();
    if (!me?.active) return json({ error: "forbidden" }, 403);
  }
  let image = "";
  try { image = String((await req.json()).image || ""); } catch { /* */ }
  if (!image || image.length > 4_000_000) return json({ error: "bad_image" }, 400);
  const clean = (v: unknown) => String(v ?? "").trim().slice(0, 400);
  const shape = (o: Record<string, unknown>, extra = {}) => json({ name: clean(o.name).slice(0, 80), street: /נבחר|אין רחוב/.test(String(o.street)) ? "" : clean(o.street).slice(0, 80),
    city: clean(o.city).slice(0, 80), phone: clean(o.phone).replace(/[^\d-]/g, ""), routing: clean(o.routing), cash_due: Math.max(0, parseFloat(clean(o.cash_due).replace(/[^\d.]/g, "")) || 0), delivery_date: /^\d{4}-\d{2}-\d{2}$/.test(clean(o.delivery_date)) ? clean(o.delivery_date) : "",
    items: (Array.isArray(o.items) ? o.items : []).slice(0, 60).map((i) => ({ name: clean(i?.name).slice(0, 200), qty: clean(i?.qty).replace(/[^\d.]/g, "").replace(/\.0+$/, "") })).filter((i) => i.name), ...extra });

  if (S("anthropic")) {
    try {
      const client = new Anthropic({ apiKey: S("anthropic") });
      const msg = await client.messages.create({
        model: S("ocr_model") || "claude-haiku-5-5", max_tokens: 4000,
        output_config: { effort: "low", format: { type: "json_schema", schema: { type: "object", additionalProperties: false, required: [...FIELDS, "items"],
          properties: { ...Object.fromEntries(FIELDS.map((f) => [f, { type: "string" }])), items: ITEMS } } } },
        messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: image } }, { type: "text", text: PROMPT }] }],
      } as never) as Anthropic.Message;
      if (msg.stop_reason === "refusal") return json({ error: "refusal" }, 502);
      const text = msg.content.find((b) => b.type === "text") as { text: string } | undefined;
      return shape(JSON.parse(text?.text || "{}"), { usage: msg.usage, model: msg.model });
    } catch (e) { return json({ error: "model", detail: String(e).slice(0, 300) }, 502); }
  }
  const key = S("gemini"), model = S("gemini_model") || "gemini-flash-latest";
  if (!key) return json({ error: "no_key" }, 503);
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{ parts: [{ text: PROMPT }, { inline_data: { mime_type: "image/jpeg", data: image } }] }],
      generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: { type: "OBJECT",
        properties: Object.fromEntries(FIELDS.map((f) => [f, { type: "STRING" }])) } },
    }),
  });
  if (!r.ok) return json({ error: "model", status: r.status, detail: (await r.text()).slice(0, 300) }, 502);
  try { return shape(JSON.parse((await r.json()).candidates[0].content.parts[0].text)); } catch { return json({ error: "parse" }, 502); }
});
