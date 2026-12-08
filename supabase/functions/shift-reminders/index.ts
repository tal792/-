// פידבק – תזכורות פוש לתחילת משמרת ולסופה (כל 5 דקות ע"י pg_cron), והתראות מיידיות (notify).
// פריסה: Edge Functions → shift-reminders, עם Verify JWT כבוי (נבדק סוד x-cron-secret)
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";

const TZ = "Asia/Jerusalem";
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: secrets } = await db.from("app_secrets").select("key, value").in("key", ["cron", "vapid_public", "vapid_private"]);
  const sec = Object.fromEntries((secrets ?? []).map((r) => [r.key, r.value]));
  if (!sec.cron || req.headers.get("x-cron-secret") !== sec.cron) return json({ error: "forbidden" }, 403);
  webpush.setVapidDetails("https://tal792.github.io/-/staff/", sec.vapid_public, sec.vapid_private);

  // בדיקה: {"test_user": "<username>"} שולח התראת ניסיון לעובד
  const body = await req.json().catch(() => ({}));
  // התראה מיידית (ממשימה, הודעה או דיווח): {"notify": {users, title, body, url}}
  if (body.notify?.users?.length) {
    const n = body.notify;
    const { data: subs } = await db.from("push_subscriptions").select("*").in("user_id", n.users);
    let ok = 0;
    await Promise.all((subs ?? []).map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify({ title: n.title, body: n.body, url: n.url || "./#home", tag: `n-${Date.now()}` }));
        ok++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await db.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
      }
    }));
    return json({ notify: true, delivered: ok });
  }
  if (body.test_user) {
    const { data: u } = await db.from("profiles").select("id").eq("username", body.test_user).single();
    const { data: subs } = await db.from("push_subscriptions").select("*").eq("user_id", u?.id ?? "");
    let ok = 0;
    for (const s of subs ?? []) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify({ title: "🐾 בדיקת התראות", body: "ההתראות עובדות! כך תקבלו תזכורות משמרת.", url: "./#home", tag: "test" }));
        ok++;
      } catch (e) { return json({ error: String(e) }, 500); }
    }
    return json({ test: true, subscriptions: subs?.length ?? 0, delivered: ok });
  }

  // תמונות סגירת יום נשמרות 3 ימים בלבד
  const { data: old } = await db.from("day_closings").select("id, photos")
    .lt("closed_at", new Date(Date.now() - 3 * 864e5).toISOString()).is("photos_deleted_at", null).limit(50);
  for (const c of old ?? []) {
    const { error } = await db.storage.from("photos").remove(c.photos);
    if (!error) await db.from("day_closings").update({ photos: [], photos_deleted_at: new Date().toISOString() }).eq("id", c.id);
  }

  // התאריך והשעה עכשיו בשעון ישראל
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  const now = +parts.hour * 60 + +parts.minute;
  const dow = new Date(today + "T12:00:00Z").getUTCDay();
  const weekStart = new Date(Date.parse(today + "T12:00:00Z") - dow * 864e5).toISOString().slice(0, 10);

  // תזכורת אילוצים לשבוע הבא (נסגר ביום שלישי בחצות): ראשון 18:00, שני 18:00, שלישי 12:00 ו-20:00
  const SLOTS: [number, number, string, string][] = [
    [0, 18 * 60, "sun", "📅 אל תשכח/י להגיש אילוצים לשבוע הבא – אפשר עד שלישי בחצות"],
    [1, 18 * 60, "mon", "📅 עוד לא הגשת אילוצים לשבוע הבא – נשאר עד מחר בחצות"],
    [2, 12 * 60, "tue_noon", "⏰ היום יום אחרון להגשת אילוצים לשבוע הבא"],
    [2, 20 * 60, "tue_last", "⏰ נשארו כמה שעות! הגשת האילוצים נסגרת הלילה בחצות"],
  ];
  const slot = SLOTS.find(([d, t]) => d === dow && now >= t && now < t + 30);
  let availSent = 0;
  if (slot) {
    const nextWeek = new Date(Date.parse(weekStart + "T12:00:00Z") + 7 * 864e5).toISOString().slice(0, 10);
    const [{ data: ppl }, { data: subsW }, { data: done }] = await Promise.all([
      db.from("profiles").select("id").eq("active", true).eq("hidden", false).neq("role", "manager"),
      db.from("availability_weeks").select("user_id").eq("week_start", nextWeek),
      db.from("avail_reminders").select("user_id").eq("week_start", nextWeek).eq("slot", slot[2]),
    ]);
    const skip = new Set([...(subsW ?? []), ...(done ?? [])].map((x) => x.user_id));
    const todo = (ppl ?? []).map((p) => p.id).filter((id) => !skip.has(id));
    if (todo.length) {
      const { data: subs } = await db.from("push_subscriptions").select("*").in("user_id", todo);
      for (const s of subs ?? []) {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify({ title: "הגשת אילוצים", body: slot[3], url: "./#shifts", tag: `avail-${nextWeek}` }));
          availSent++;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) await db.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
        }
      }
      await db.from("avail_reminders").insert(todo.map((user_id) => ({ user_id, week_start: nextWeek, slot: slot[2] })));
    }
  }

  const { data: wk } = await db.from("schedule_weeks").select("status").eq("week_start", weekStart).maybeSingle();
  if (wk?.status !== "published") return json({ today, sent: 0, availSent, note: "week not published" });

  const { data: asg } = await db.from("assignments").select("id, user_id, start_time, end_time, shift_types(name, start_time, end_time)").eq("day", today);
  // שעות מותאמות לשיבוץ גוברות על שעות המשמרת
  // deno-lint-ignore no-explicit-any
  for (const a of (asg ?? []) as any[]) if (a.start_time && a.shift_types) a.shift_types = { ...a.shift_types, start_time: a.start_time, end_time: a.end_time };
  if (!asg?.length) return json({ today, sent: 0, availSent });
  const users = [...new Set(asg.map((a) => a.user_id))];
  const [{ data: open }, { data: sent }, { data: subs }] = await Promise.all([
    db.from("attendance").select("user_id").is("clock_out", null).in("user_id", users),
    db.from("push_sent").select("assignment_id, kind").in("assignment_id", asg.map((a) => a.id)),
    db.from("push_subscriptions").select("*").in("user_id", users),
  ]);
  const onShift = new Set((open ?? []).map((a) => a.user_id));
  const wasSent = (id: number, k: string) => (sent ?? []).some((s) => s.assignment_id === id && s.kind === k);
  const m = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);

  const jobs: { a: typeof asg[number]; kind: string; title: string; body: string }[] = [];
  for (const a of asg) {
    // deno-lint-ignore no-explicit-any
    const st = a.shift_types as any;
    if (!st) continue;
    const start = m(st.start_time), end = m(st.end_time);
    // אם העובד ממשיך מיד למשמרת נוספת, לא מזכירים לו לצאת
    const continues = asg.some((b) => b.id !== a.id && b.user_id === a.user_id &&
      // deno-lint-ignore no-explicit-any
      m((b.shift_types as any).start_time) <= end && m((b.shift_types as any).end_time) > end);
    if (now >= start && now < start + 30 && !onShift.has(a.user_id) && !wasSent(a.id, "start"))
      jobs.push({ a, kind: "start", title: "🐾 המשמרת שלך מתחילה", body: `${st.name} ${st.start_time.slice(0, 5)}–${st.end_time.slice(0, 5)}. כשאת/ה בחנות, לחצו כדי להיכנס למשמרת.` });
    if (!continues && now >= end && now < end + 15 && onShift.has(a.user_id) && !wasSent(a.id, "end"))
      jobs.push({ a, kind: "end", title: "המשמרת שלך הסתיימה", body: "לא לשכוח לדווח יציאה ממשמרת 👋" });
    if (!continues && now >= end + 15 && now < end + 120 && onShift.has(a.user_id) && !wasSent(a.id, "late_out"))
      jobs.push({ a, kind: "late_out", title: "עדיין במשמרת?", body: `המשמרת הסתיימה ב-${st.end_time.slice(0, 5)}. לחצו כדי לדווח יציאה.` });
  }

  let delivered = 0;
  for (const j of jobs) {
    const payload = JSON.stringify({ title: j.title, body: j.body, url: "./#home", tag: `shift-${j.a.id}-${j.kind}` });
    for (const s of (subs ?? []).filter((x) => x.user_id === j.a.user_id)) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
        delivered++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await db.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
      }
    }
    await db.from("push_sent").insert({ assignment_id: j.a.id, kind: j.kind });
  }
  return json({ today, now, reminders: jobs.length, delivered, availSent });
});
