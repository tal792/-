import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { buildMatcher, itemKind } from './match.js';

const cfg = window.FEEDBACK_CONFIG || {};
const $app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initials = n => (n || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('');
const fmtTime = d => new Date(d).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 2800);
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// מקלדת פתוחה בטלפון: מסתירים את התפריט התחתון כדי שלא יכסה את השדה
const isTyping = el => el?.matches?.('input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, select');
document.addEventListener('focusin', e => { if (matchMedia('(pointer:coarse)').matches && isTyping(e.target)) document.body.classList.add('kbd'); });
document.addEventListener('focusout', () => setTimeout(() => { if (!isTyping(document.activeElement)) document.body.classList.remove('kbd'); }, 120));

// עדכון אוטומטי: כשחוזרים לאפליקציה בודקים אם עלתה גרסה חדשה, ואם כן טוענים אותה
let loadedVersion = null;
const checkVersion = async () => {
  try {
    const v = (await (await fetch('version.txt', { cache: 'no-store' })).text()).trim();
    if (loadedVersion && v && v !== loadedVersion && !document.querySelector('dialog[open]') && !['#pick', '#shipnew'].includes(location.hash)) location.reload();
    loadedVersion ||= v;
  } catch {}
};
checkVersion();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { checkVersion(); if (me) { checkLeftStore(); gateCheck(); } } });
setInterval(checkVersion, 5 * 60000);

// ---------- התקנה למסך הבית ----------
let installEvent = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; });
const isStandalone = () => ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'].some(m => matchMedia(`(display-mode: ${m})`).matches) || navigator.standalone || document.referrer.startsWith('android-app://');
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);

if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
  $app.innerHTML = `<div class="login"><div class="card"><h1>כמעט מוכן</h1>
    <p class="muted">חסרים פרטי החיבור ל-Supabase בקובץ <b>staff/config.js</b>. ההוראות נמצאות ב-staff/README.md.</p></div></div>`;
  throw new Error('missing config');
}

// "זכור אותי": החיבור נשמר במכשיר. בלי הסימון הוא נמחק כשסוגרים את האפליקציה.
const ls = { get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} }, del: k => { try { localStorage.removeItem(k); } catch {} } };
const remember = () => ls.get('feedback-remember') !== '0';
const authStorage = {
  getItem: k => ls.get(k) ?? (() => { try { return sessionStorage.getItem(k); } catch { return null; } })(),
  setItem: (k, v) => { if (remember()) ls.set(k, v); else try { sessionStorage.setItem(k, v); } catch {} },
  removeItem: k => { ls.del(k); try { sessionStorage.removeItem(k); } catch {} },
};
const sb = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { storage: authStorage } });
let me = null;
let loginNotice = ''; // הודעה שתוצג במסך הכניסה אחרי התנתקות

// ---------- ניתוב ----------
const ROUTES = {
  manager: [
    ['home', '📊', 'לוח בקרה'], ['schedule', '🗓️', 'סידור'], ['tasks', '✅', 'משימות'],
    ['goods', '📋', 'סחורה'], ['employees', '👥', 'עובדים'], ['reports', '📈', 'דוחות'],
    ['pmatch', '🏷️', 'זיהוי מוצרים'], ['orders', '🛒', 'הזמנות'], ['attendance', '🕒', 'נוכחות'], ['pick', '📋', 'ליקוט'], ['ship', '📦', 'משלוחים'], ['shipnew', '📦', 'משלוח חדש'], ['shipview', '📦', 'משלוח'], ['chat', '💬', 'צ׳אט'], ['chatroom', '💬', 'שיחה'], ['chatinfo', '💬', 'פרטי קבוצה'], ['deliv', '🛵', 'שליחים'], ['djob', '📦', 'משלוח'], ['returns', '↩️', 'החזרות'], ['short', '⏳', 'מוצרים חסרים'], ['more', '☰', 'ניהול'],
  ],
  // עובד: רק צ׳אט, משימות, משמרות (+אילוצים, חופש), דיווח והתראות. כל השאר – מנהל/אחראי משמרת
  employee: [
    ['home', '🏠', 'בית'], ['tasks', '✅', 'משימות'], ['shifts', '🗓️', 'משמרות'],
    ['report', '📣', 'דיווח'], ['chat', '💬', 'צ׳אט'], ['chatroom', '💬', 'שיחה'], ['chatinfo', '💬', 'פרטי קבוצה'], ['more', '☰', 'עוד'],
  ],
  warehouse: [
    ['home', '🏠', 'בית'], ['tasks', '✅', 'משימות'], ['shifts', '🗓️', 'משמרות'], ['report', '📣', 'דיווח'], ['goods', '📋', 'סחורה'],
    ['returns', '↩️', 'החזרות'], ['short', '⏳', 'מוצרים חסרים'], ['messages', '💬', 'הודעות'], ['pick', '📋', 'ליקוט'], ['ship', '📦', 'משלוחים'], ['shipnew', '📦', 'משלוח חדש'], ['shipview', '📦', 'משלוח'], ['chat', '💬', 'צ׳אט'], ['chatroom', '💬', 'שיחה'], ['chatinfo', '💬', 'פרטי קבוצה'], ['more', '☰', 'עוד'],
  ],
  courier: [['home', '🛵', 'המשלוחים שלי'], ['route', '🗺️', 'מסלול'], ['hist', '🕘', 'היסטוריה'], ['djob', '📦', 'משלוח'], ['chat', '💬', 'צ׳אט'], ['chatroom', '💬', 'שיחה'], ['chatinfo', '💬', 'פרטי קבוצה'], ['more', '☰', 'עוד']],
  lead: [
    ['home', '🏠', 'בית'], ['tasks', '✅', 'משימות'], ['shifts', '🗓️', 'משמרות'],
    ['report', '📣', 'דיווח'], ['goods', '📋', 'סחורה'], ['messages', '💬', 'הודעות'], ['pick', '📋', 'ליקוט'], ['ship', '📦', 'משלוחים'], ['short', '⏳', 'מוצרים חסרים'], ['shipnew', '📦', 'משלוח חדש'], ['shipview', '📦', 'משלוח'], ['chat', '💬', 'צ׳אט'], ['chatroom', '💬', 'שיחה'], ['chatinfo', '💬', 'פרטי קבוצה'], ['more', '☰', 'עוד'],
  ],
};
// 4 לשוניות בלבד; כל השאר דרך "עוד"
const NAV = { manager: ['home', 'schedule', 'ship', 'chat', 'more'], employee: ['home', 'tasks', 'chat', 'shifts', 'more'], lead: ['home', 'ship', 'chat', 'shifts', 'more'], warehouse: ['home', 'ship', 'chat', 'goods', 'more'], courier: ['home', 'route', 'chat', 'hist', 'more'] };
const canTasks = () => me.role === 'manager' || me.role === 'lead';
const isWh = () => me.role === 'warehouse' || me.role === 'manager';
const COMING = {};

function currentRoute() {
  const r = location.hash.slice(1);
  if (r === 'orders' && me.role === 'manager') return r;
  return ROUTES[me.role].some(([k]) => k === r) ? r : 'home';
}

addEventListener('hashchange', () => me && renderShell());

sb.auth.onAuthStateChange((event, session) => {
  // לא מריצים קריאות Supabase בתוך הקולבק עצמו
  setTimeout(() => onSession(session), 0);
});

async function onSession(session) {
  if (!session) { me = null; ungate(); sb.removeAllChannels(); const m = loginNotice; loginNotice = ''; return renderLogin(m); }
  if (me?.id === session.user.id) return;
  // וידוא מול השרת שהחיבור עדיין תקף (למשל אחרי החלפת סיסמה)
  const { error: authErr } = await sb.auth.getUser();
  if (authErr) { loginNotice = 'החיבור פג. התחברו שוב.'; return sb.auth.signOut(); }
  const { data, error } = await sb.from('profiles').select('*').eq('id', session.user.id).single();
  if (error || !data) { await sb.auth.signOut(); return renderLogin('לא נמצא פרופיל עובד למשתמש הזה. פנו למנהל.'); }
  if (!data.active) { await sb.auth.signOut(); return renderLogin('החשבון הושבת. פנו למנהל.'); }
  me = data;
  renderShell();
  startLive();
  gateCheck();
  checkLeftStore();
  pushOnboarding();
}

// ---------- כניסה ----------
function renderLogin(msg = '') {
  document.querySelectorAll('dialog').forEach(d => d.close());
  document.body.classList.remove('has-nav');
  $app.innerHTML = `<div class="login"><div class="card">
    <img class="logo" src="icon-192.png" alt="">
    <h1>פידבק – ממלכת החיות</h1>
    <p class="muted">כניסה לעובדים ולמנהל</p>
    <form id="loginForm">
      <label for="u">שם משתמש<input id="u" dir="ltr" autocomplete="username" autocapitalize="none" required value="${esc(remember() ? ls.get('feedback-user') || '' : '')}"></label>
      <label for="p">סיסמה<input id="p" type="password" dir="ltr" autocomplete="current-password" required></label>
      <label class="check" for="rem"><input type="checkbox" id="rem" ${remember() ? 'checked' : ''}> זכור אותי במכשיר הזה</label>
      <p class="err" id="lerr">${esc(msg)}</p>
      <button class="btn block" id="lbtn">כניסה</button>
    </form>
    <p class="muted" style="font-size:.85rem">אין לך חשבון? המנהל יוצר אותו עבורך.</p>
  </div></div>`;
  document.getElementById('loginForm').onsubmit = async e => {
    e.preventDefault();
    const btn = document.getElementById('lbtn'), err = document.getElementById('lerr');
    const u = document.getElementById('u').value.trim().toLowerCase();
    const email = u.includes('@') ? u : `${u}@${cfg.loginDomain}`;
    btn.disabled = true; err.textContent = '';
    const rem = document.getElementById('rem').checked;
    ls.set('feedback-remember', rem ? '1' : '0');
    if (rem) ls.set('feedback-user', u); else ls.del('feedback-user');
    const { error } = await sb.auth.signInWithPassword({ email, password: document.getElementById('p').value });
    btn.disabled = false;
    if (error) err.textContent = /banned/i.test(error.message) ? 'החשבון הושבת. פנו למנהל.' : 'שם המשתמש או הסיסמה שגויים';
  };
}

// ---------- מעטפת ----------
function renderShell() {
  const route = currentRoute();
  document.body.classList.add('has-nav');
  const today = new Date().toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });
  $app.innerHTML = `
    <header class="top">
      <div><small>${esc(today)}</small><h1>שלום, ${esc(me.full_name.split(' ')[0])} 🐾</h1></div>
      <div class="hbtns"><button class="ghost" id="bell" aria-label="תזכורות משמרת">🔔</button><button class="ghost" id="logout">יציאה</button></div>
    </header>
    <main id="view"></main>
    <nav class="nav nav4">${NAV[me.role].map(k => { const [, i, t] = ROUTES[me.role].find(r => r[0] === k), navR = { chatroom: 'chat', chatinfo: 'chat', shipnew: 'ship', shipview: 'ship', returns: 'ship', short: 'ship', pick: 'goods', orders: 'goods' }[route] || route, on = k === (NAV[me.role].includes(navR) ? navR : 'more');
      return `<a href="#${k}" class="${on ? 'on' : ''}" ${on ? 'aria-current="page"' : ''}><span>${i}</span>${t}</a>`; }).join('')}</nav>
    <button class="fab" id="fab" aria-label="הוספה">+</button>`;
  document.getElementById('fab').onclick = fabSheet;
  document.getElementById('logout').onclick = () => sb.auth.signOut();
  document.getElementById('bell').onclick = () => {
    const go = () => { const c = document.getElementById('pushcard'); if (c) { c.scrollIntoView({ behavior: 'smooth', block: 'center' }); c.classList.add('flash'); } };
    if (currentRoute() !== 'home') { location.hash = 'home'; setTimeout(go, 900); } else go();
  };
  updateBadge();
  chatBadge();
  renderView();
}

function renderView() {
  // כל מסך מקבל מכל חדש: טעינה איטית של מסך קודם כותבת למכל מנותק ולא "דולפת" למסך הנוכחי
  const old = document.getElementById('view'), view = old.cloneNode(false);
  old.replaceWith(view);
  clearInterval(clockTimer);
  const fab = document.getElementById('fab'); if (fab) fab.hidden = ['schedule', 'pick', 'shipnew', 'shipview', 'chat', 'chatroom', 'chatinfo'].includes(currentRoute());
  document.body.classList.toggle('inroom', ['chatroom', 'chatinfo'].includes(currentRoute()));
  if (currentRoute() !== 'chatroom') room = null;
  Promise.resolve(routeTo(currentRoute(), view)).then(() => {
    // גלילה לחלק מבוקש (מ"עוד" או מ-➕), גם אם נטען מעט אחרי
    const id = pendingScroll; if (!id) return; pendingScroll = null;
    let n = 0; const t = setInterval(() => { const el = document.getElementById(id);
      if (el || ++n > 15) { clearInterval(t); if (el) { if (el.tagName === 'DETAILS') el.open = true; el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } } }, 200);
  }).catch(e => { if (document.body.contains(view)) console.error(e); });
}
function routeTo(route, view) {
  if (route === 'home' && me.role === 'courier') return viewCourier(view);
  if (route === 'route') return viewRoute(view);
  if (route === 'hist') return viewHist(view);
  if (route === 'djob') return viewJob(view);
  if (route === 'deliv') return viewDeliv(view);
  if (route === 'returns') return viewReturns(view);
  if (route === 'short') return viewShort(view);
  if (route === 'pmatch') return viewMatch(view);
  if (route === 'home') return viewHome(view);
  if (route === 'employees') return viewEmployees(view);
  if (route === 'tasks') return canTasks() ? viewManagerTasks(view) : viewMyTasks(view);
  if (route === 'report') return viewReport(view);
  if (route === 'messages') return viewMessages(view);
  if (route === 'schedule') return viewSchedule(view);
  if (route === 'shifts') return viewShifts(view);
  if (route === 'reports') return viewReports(view);
  if (route === 'orders') return viewOrders(view);
  if (route === 'goods') return viewGoods(view);
  if (route === 'more') return viewMore(view);
  if (route === 'pick') return viewPick(view);
  if (route === 'chat') return viewChat(view);
  if (route === 'chatroom') return viewRoom(view);
  if (route === 'chatinfo') return viewChatInfo(view);
  if (route === 'ship') return viewShip(view);
  if (route === 'shipnew') return viewShipNew(view);
  if (route === 'shipview') return viewShipView(view);
  if (route === 'attendance') return viewAttendance(view);
  view.innerHTML = `<section class="card"><h2>${ROUTES[me.role].find(r => r[0] === route)[2]}</h2>
    <p class="muted">המסך הזה ייבנה בשלב ${COMING[route]} של הפיתוח.</p></section>`;
}

function installCard() {
  if (isStandalone()) return '';
  const how = isIOS()
    ? 'באייפון: פתחו ב-Safari, לחצו על כפתור השיתוף ⬆️ ובחרו "הוסף למסך הבית".'
    : 'התקינו את האפליקציה כדי לפתוח אותה מהמסך הראשי ולקבל התראות.';
  return `<section class="card"><h2>התקנה בטלפון</h2><p class="muted" style="margin:0">${how}</p>
    ${!isIOS() ? '<button class="btn sun" id="install">התקנת האפליקציה</button>' : ''}</section>`;
}

const ACTIONS = {
  'employee.created': 'הוסיף/ה עובד', 'employee.updated': 'עדכן/ה פרטי עובד',
  'task.created': 'יצר/ה משימה', 'task.done': 'ביצע/ה', 'task.reopened': 'החזיר/ה לביצוע',
  'report.problem': 'דיווח/ה על בעיה', 'report.shortage': 'דיווח/ה על חוסר', 'report.damaged': 'דיווח/ה על מוצר פגום',
  'report.received': 'קלט/ה סחורה', 'report.handled': 'סימן/ה דיווח כמטופל',
  'shift.in': 'נכנס/ה למשמרת', 'shift.out': 'יצא/ה ממשמרת',
  'schedule.published': 'פרסם/ה סידור עבודה', 'swap.requested': 'ביקש/ה החלפת משמרת',
  'swap.approved': 'אישר/ה החלפת משמרת', 'swap.rejected': 'דחה/תה החלפת משמרת',
  'leave.requested': 'ביקש/ה חופש/מחלה', 'leave.approved': 'אישר/ה חופש/מחלה', 'leave.rejected': 'דחה/תה בקשת חופש',
  'shipment.created': 'שלח/ה משלוח למחסן', 'shipment.preparing': 'התחיל/ה להכין משלוח', 'shipment.pending': 'שחרר/ה משלוח', 'shipment.destination': 'שינה/תה יעד של משלוח', 'shipment.ready': 'סיים/ה הכנת משלוח', 'shipment.correction': 'יצר/ה רשומת תיקון', 'shortage.open': 'סימן/ה מוצר חסר', 'shortage.arrived': 'סימן/ה שמוצר חסר הגיע', 'shortage.date': 'עדכן/ה מתי מוצר חסר יגיע', 'shortage.told': 'עדכן/ה לקוח על מוצר חסר', 'shortage.cancel': 'ביטל/ה מוצר חסר', 'shortage.postpone': 'דחה/תה משלוח שהוכן',
  'attendance.manual': 'הוסיף/ה משמרת ידנית ל', 'attendance.closed': 'הוציא/ה ממשמרת את', 'attendance.edited': 'ערך/ה שעות נוכחות של',
  'products.synced': 'עדכן/ה קטלוג מהאתר', 'goods.requested': 'ביקש/ה סחורה מהמחסן', 'goods.sent': 'שלח/ה סחורה מהמחסן', 'goods.received': 'קיבל/ה סחורה בסניף', 'day.closed': 'סגר/ה את הסניף',
};

async function viewHome(view) {
  view.innerHTML = '<section class="card clock" id="clock"><div class="skel"></div><div class="skel short"></div></section>' + installCard() + (me.role === 'manager'
    ? `<details class="card fold"><summary><h2>📜 פעילות אחרונה</h2></summary><div id="feed" class="muted">טוען…</div></details>`
    : `<section class="card" id="mytasks"><h2>המשימות שלי היום</h2><div class="skel"></div><div class="skel short"></div></section>`);
  const ib = document.getElementById('install');
  if (ib) ib.onclick = async () => {
    if (!installEvent) return toast('פתחו את תפריט הדפדפן ובחרו "התקנת אפליקציה"');
    installEvent.prompt(); installEvent = null;
  };
  renderClock(document.getElementById('clock'));
  pushCard(document.getElementById('clock'));
  if (me.role === 'lead') leadHome(view);
  if (me.role !== 'manager') { myHome(view); return renderTodayTasks(document.getElementById('mytasks'), { title: '✅ מה עושים היום' }); }
  await managerSummary(view);
  await managerLive(view);
  await onlineCard(view);
  const { data } = await sb.from('activity_log').select('action, created_at, details, actor:profiles(full_name)')
    .order('created_at', { ascending: false }).limit(10);
  const feed = document.getElementById('feed');
  if (!feed) return;
  feed.classList.remove('muted');
  let lastDay = '';
  feed.innerHTML = data?.length
    ? data.map(a => { const d = dayHead(a.created_at), head = d !== lastDay ? `<div class="fday">${d}</div>` : ''; lastDay = d;
        return `${head}<div class="fitem"><span class="ficon" aria-hidden="true">${actIcon(a.action)}</span>
          <span class="ftext">${actorLine(a)}</span><time class="ftime">${hm(a.created_at)}</time></div>`; }).join('')
    : '<p class="muted" style="margin:0">עדיין אין פעילות. התחילו בהוספת עובדים.</p>';
}
const dayHead = t => { const d = todayIL(new Date(t)), today = todayIL();
  return d === today ? 'היום' : d === addDays(today, -1) ? 'אתמול' : dayLabel(d); };
const ACT_ICONS = { 'shipment.created': '📦', 'shipment.preparing': '🟠', 'shipment.pending': '↩️', 'shipment.ready': '🟢', 'shipment.correction': '🔁', 'attendance.manual': '🕒', 'attendance.closed': '🕒', 'attendance.edited': '🕒', 'shift.in': '🟢', 'shift.out': '👋', 'task.done': '✅', 'task.created': '📝', 'task.reopened': '↩️', 'products.synced': '🔄',
  'goods.requested': '📋', 'goods.sent': '🚚', 'goods.received': '📦', 'schedule.published': '🗓️', 'day.closed': '🌙',
  'swap.requested': '🔁', 'swap.approved': '🔁', 'swap.rejected': '🔁', 'employee.created': '👤', 'employee.updated': '👤',
  'report.problem': '⚠️', 'report.shortage': '📦', 'report.damaged': '💔', 'report.received': '🚚', 'report.handled': '✔️' };
const actIcon = k => ACT_ICONS[k] || '•';
const actorLine = a => `<b>${esc(a.actor?.full_name || 'המערכת')}</b> ${ACTIONS[a.action] || esc(a.action)}${a.details?.full_name || a.details?.title ? ': ' + esc(a.details.full_name || a.details.title) : ''}${a.details?.minutes ? ` (${fmtDur(a.details.minutes)})` : ''}${a.details?.photo ? ' 📷' : ''}`;

// ---------- ניהול עובדים (מנהל) ----------
async function callAdmin(body) {
  const { data, error } = await sb.functions.invoke('admin-users', { body });
  if (error) {
    let msg = 'הפעולה נכשלה. בדקו את החיבור ונסו שוב.';
    let status = 0;
    try { status = error.context.status; msg = (await error.context.json()).error || msg; } catch {}
    if (status === 401) { loginNotice = 'החיבור פג. התחברו שוב.'; await sb.auth.signOut(); }
    throw new Error(msg);
  }
  return data;
}

async function viewEmployees(view) {
  view.innerHTML = `<section class="card"><div class="row"><h2>עובדים</h2><button class="btn sun" id="add">+ עובד חדש</button></div>
    <div class="list" id="list"><div class="skel"></div><div class="skel short"></div></div></section>`;
  document.getElementById('add').onclick = () => employeeDialog(null, () => viewEmployees(view));
  branchesCard(view);
  ocrKeyCard(view);
  const { data, error } = await sb.from('profiles').select('*').eq('hidden', false).order('active', { ascending: false }).order('full_name');
  const list = document.getElementById('list');
  if (error) return (list.innerHTML = `<p class="err">לא הצלחנו לטעון את העובדים</p>`);
  list.innerHTML = data.map(p => `<button class="item" data-id="${p.id}">
      <span class="avatar">${esc(initials(p.full_name))}</span>
      <span class="who"><b>${esc(p.full_name)}</b><span dir="ltr">${esc(p.username || '')}${p.phone ? ' · ' + esc(p.phone) : ''}</span></span>
      ${p.role === 'manager' ? '<span class="chip brand">מנהל</span>' : p.role === 'lead' ? '<span class="chip ok">אחראית משמרת</span>' : p.role === 'warehouse' ? '<span class="chip brand">מחסן</span>' : ''}
      ${p.active ? '' : '<span class="chip bad">מושבת</span>'}
    </button>`).join('');
  list.onclick = e => {
    const b = e.target.closest('.item');
    if (b) employeeDialog(data.find(p => p.id === b.dataset.id), () => viewEmployees(view));
  };
}

function employeeDialog(p, done) {
  const isNew = !p;
  const d = document.createElement('dialog');
  d.innerHTML = `<form class="card" id="ef">
    <div class="row"><h2>${isNew ? 'עובד חדש' : 'עריכת עובד'}</h2><button type="button" class="ghost" id="ecancel">סגירה</button></div>
    <label for="ename">שם מלא<input id="ename" required value="${esc(p?.full_name)}"></label>
    ${isNew ? `<label for="euser">שם משתמש לכניסה (באנגלית)<input id="euser" dir="ltr" required pattern="[a-z0-9._\\-]{3,30}" autocapitalize="none" placeholder="noa"></label>` : ''}
    <label for="epass">${isNew ? 'סיסמה ראשונית' : 'סיסמה חדשה (השאירו ריק כדי לא לשנות)'}<input id="epass" dir="ltr" minlength="6" ${isNew ? 'required' : ''} autocomplete="new-password"></label>
    <div class="grid2">
      <label for="ephone">טלפון<input id="ephone" type="tel" dir="ltr" value="${esc(p?.phone)}"></label>
      <label for="erole">הרשאה<select id="erole">
        <option value="employee" ${p?.role !== 'manager' ? 'selected' : ''}>עובד</option>
        <option value="lead" ${p?.role === 'lead' ? 'selected' : ''}>אחראי/ת משמרת</option>
        <option value="warehouse" ${p?.role === 'warehouse' ? 'selected' : ''}>מחסן</option>
        <option value="courier" ${p?.role === 'courier' ? 'selected' : ''}>שליח</option>
        <option value="manager" ${p?.role === 'manager' ? 'selected' : ''}>מנהל</option></select></label>
    </div>
    ${isNew ? '' : `<label class="check" for="eactive"><input type="checkbox" id="eactive" ${p.active ? 'checked' : ''}> חשבון פעיל</label>
      <label class="check" for="emust"><input type="checkbox" id="emust" ${p.must_clock ? 'checked' : ''}> חובת כניסה למשמרת וספירת קופה (האפליקציה ננעלת עד שמבצעים)</label>`}
    <p class="err" id="eerr"></p>
    <button class="btn block" id="esave">${isNew ? 'יצירת עובד' : 'שמירה'}</button>
  </form>`;
  document.body.append(d);
  d.showModal();
  const close = () => { d.close(); d.remove(); };
  d.querySelector('#ecancel').onclick = close;
  d.querySelector('#ef').onsubmit = async e => {
    e.preventDefault();
    const v = id => d.querySelector('#' + id)?.value.trim();
    const body = isNew
      ? { action: 'create', full_name: v('ename'), username: v('euser').toLowerCase(), password: v('epass'), phone: v('ephone'), role: v('erole') }
      : { action: 'update', id: p.id, full_name: v('ename'), password: v('epass'), phone: v('ephone'), role: v('erole'), active: d.querySelector('#eactive').checked };
    const btn = d.querySelector('#esave');
    btn.disabled = true;
    try {
      await callAdmin(body);
      if (!isNew && d.querySelector('#emust').checked !== !!p.must_clock) {
        const { error } = await sb.from('profiles').update({ must_clock: d.querySelector('#emust').checked }).eq('id', p.id);
        if (error) throw new Error('הפרטים נשמרו, אבל הגדרת הנעילה לא. נסו שוב.');
      }
      close();
      if (!isNew && p.id === me.id && body.password) {
        loginNotice = 'הסיסמה הוחלפה. התחברו עם הסיסמה החדשה.';
        return sb.auth.signOut();
      }
      if (isNew) inviteDialog(body); else toast('הפרטים נשמרו');
      done();
    } catch (err) {
      d.querySelector('#eerr').textContent = err.message;
      btn.disabled = false;
    }
  };
}

// אחרי יצירת עובד: הודעת הצטרפות מוכנה לוואטסאפ (קישור להדרכה + פרטי כניסה)
function inviteDialog(u) {
  const link = new URL('join.html', location.href.split('#')[0]).href;
  const text = `היי ${u.full_name.split(' ')[0]} 🐾\nברוכים הבאים לצוות ממלכת החיות!\n\nהאפליקציה של הצוות: ${link}\n(שם יש הסבר קצר איך מתקינים)\n\nשם משתמש: ${u.username}\nסיסמה: ${u.password}`;
  const phone = (u.phone || '').replace(/\D/g, '').replace(/^0/, '972');
  const d = openDialog(`<div class="card" style="display:grid;gap:12px">
    <h2>✓ ${esc(u.full_name)} נוסף/ה</h2>
    <p class="muted" style="margin:0">שלחו לעובד/ת את ההודעה הזו – יש בה קישור להדרכת ההתקנה ואת פרטי הכניסה:</p>
    <pre class="invite">${esc(text)}</pre>
    <a class="btn sun block" style="text-align:center;text-decoration:none" target="_blank" rel="noopener"
      href="https://wa.me/${phone}?text=${encodeURIComponent(text)}">📤 שליחה בוואטסאפ${phone ? '' : ' (בחירת איש קשר)'}</a>
    <button type="button" class="btn block" id="icopy">העתקת ההודעה</button>
    <button type="button" class="ghost" data-close>סגירה</button></div>`);
  d.querySelector('#icopy').onclick = async () => { try { await navigator.clipboard.writeText(text); toast('ההודעה הועתקה'); } catch { toast('ההעתקה נכשלה – סמנו והעתיקו ידנית'); } };
}

// ================= שלב 2: משימות, דיווחים ותמונות =================
const todayIL = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const hm = d => new Date(d).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' });
const isLate = t => t.status === 'open' && t.due_at && new Date(t.due_at) < new Date();
const WEEKDAYS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];

let namesCache = null, shiftsCache = null;
async function names() {
  if (!namesCache) {
    const { data } = await sb.rpc('staff_list');
    namesCache = Object.fromEntries((data || []).map(p => [p.id, p]));
  }
  return namesCache;
}
async function shiftTypes() {
  if (!shiftsCache) {
    const { data } = await sb.from('shift_types').select('*').eq('active', true).order('sort');
    shiftsCache = data || [];
  }
  return shiftsCache;
}
const nameOf = (map, id) => map[id]?.full_name || '—';

// תמונה: הקטנה בטלפון ל-1280 פיקסלים ו-JPEG לפני ההעלאה (בערך 150KB)
async function compressImage(file) {
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return file;
  const scale = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise(res => c.toBlob(b => res(b || file), 'image/jpeg', 0.72));
}
async function uploadPhoto(file, sub = '') {
  const blob = await compressImage(file);
  const path = `${me.id}/${sub ? sub + '/' : ''}${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;
  const { error } = await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' });
  if (error) throw new Error('העלאת התמונה נכשלה. נסו שוב.');
  return path;
}
async function photoUrls(paths) {
  paths = [...new Set(paths.filter(Boolean))];
  if (!paths.length) return {};
  const { data } = await sb.storage.from('photos').createSignedUrls(paths, 3600);
  return Object.fromEntries((data || []).map(x => [x.path, x.signedUrl]));
}
const photoField = (id, label) => `<label for="${id}">${label}
  <input id="${id}" type="file" accept="image/*" capture="environment"></label><img id="${id}-prev" class="thumb-lg" hidden alt="">`;
function bindPreview(root, id) {
  const inp = root.querySelector('#' + id), img = root.querySelector('#' + id + '-prev');
  inp.onchange = () => { const f = inp.files[0]; img.hidden = !f; if (f) img.src = URL.createObjectURL(f); };
}

// ---------- רשימת משימות ----------
function whoFor(t, map, shifts) {
  if (t.assignee_id) return nameOf(map, t.assignee_id);
  const s = shifts.find(x => x.id === t.shift_type_id);
  return s ? `משמרת ${s.name}` : 'כל העובדים';
}
function taskRow(t, map, shifts, urls = {}) {
  const done = t.status === 'done';
  const meta = done
    ? `בוצע ${hm(t.done_at)} · ${esc(nameOf(map, t.done_by))}${t.note ? ' · 💬' : ''}`
    : `${t.due_at ? 'יעד ' + hm(t.due_at) : 'ללא שעת יעד'} · ${esc(whoFor(t, map, shifts))}${t.requires_photo ? ' · 📷 נדרשת תמונה' : ''}`;
  return `<button class="item task" data-id="${t.id}">
    <span class="box ${done ? 'on' : ''}" aria-hidden="true">${done ? '✓' : ''}</span>
    <span class="who"><b>${esc(t.title)}</b><span>${meta}</span></span>
    ${isLate(t) ? '<span class="chip bad">באיחור</span>' : ''}
    ${urls[t.photo_path] ? `<img class="thumb" src="${esc(urls[t.photo_path])}" alt="תמונת ביצוע">` : ''}
  </button>`;
}
const sortTasks = ts => ts.sort((a, b) => (a.status === 'done') - (b.status === 'done')
  || (a.due_at || '9').localeCompare(b.due_at || '9'));

async function fetchTasks(date) {
  await sb.rpc('generate_tasks', { p_date: date });
  const { data, error } = await sb.from('tasks').select('*').eq('task_date', date);
  if (error) throw error;
  return sortTasks(data);
}

async function renderTodayTasks(box, { title = 'המשימות שלי היום' } = {}) {
  if (!box) return;
  try {
    const [tasks, map, shifts] = await Promise.all([fetchTasks(todayIL()), names(), shiftTypes()]);
    const done = tasks.filter(t => t.status === 'done').length;
    const pct = tasks.length ? Math.round(done / tasks.length * 100) : 0;
    box.innerHTML = `<div class="row"><h2>${title}</h2><span class="chip ok">${done} / ${tasks.length}</span></div>
      <div class="bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
      <div class="list">${tasks.length ? tasks.map(t => taskRow(t, map, shifts)).join('') : '<p class="muted">אין משימות להיום 🎉</p>'}</div>`;
    box.querySelector('.list').onclick = e => {
      const b = e.target.closest('.item');
      if (b) taskDialog(tasks.find(t => t.id == b.dataset.id), map, shifts, () => renderTodayTasks(box, { title }));
    };
    // ⏰ עכשיו: המשימה הפתוחה הבאה, בכרטיס בולט מעל הרשימה
    document.getElementById('nowcard')?.remove();
    const nx = tasks.find(t => t.status !== 'done');
    if (nx && me.role !== 'manager') {
      box.insertAdjacentHTML('beforebegin', `<section class="card now" id="nowcard"><span class="tag">⏰ עכשיו</span>
        <div class="row"><b style="font-size:1.1rem">${esc(nx.title)}</b>${nx.due_at ? `<span class="chip ${isLate(nx) ? 'bad' : 'brand'}">${isLate(nx) ? 'באיחור' : 'עד ' + hm(nx.due_at)}</span>` : ''}</div>
        <button class="btn block" id="nowdo">✓ סיימתי${nx.requires_photo ? ' · 📷 לצלם' : ''}</button></section>`);
      document.getElementById('nowdo').onclick = () => taskDialog(nx, map, shifts, () => renderTodayTasks(box, { title }));
    }
  } catch { box.innerHTML = '<p class="err">לא הצלחנו לטעון את המשימות</p>'; }
}

function viewMyTasks(view) {
  view.innerHTML = '<section class="card" id="mytasks"><div class="skel"></div><div class="skel short"></div></section>';
  renderTodayTasks(document.getElementById('mytasks'), { title: 'המשימות של היום' });
}

async function taskDialog(t, map, shifts, done) {
  const urls = await photoUrls([t.photo_path]);
  const isDone = t.status === 'done';
  const d = openDialog(`<form class="card" id="tf">
    <div class="row"><h2>${esc(t.title)}</h2><button type="button" class="ghost" data-close>סגירה</button></div>
    ${t.description ? `<p style="margin:0;white-space:pre-line">${esc(t.description)}</p>` : ''}
    <p class="muted" style="margin:0">${t.due_at ? 'יעד ' + hm(t.due_at) + ' · ' : ''}${esc(whoFor(t, map, shifts))}
      ${isLate(t) ? ' <span class="chip bad">באיחור</span>' : ''}</p>
    ${isDone ? `<p class="chip ok" style="justify-self:start;margin:0">בוצע ${hm(t.done_at)} ע״י ${esc(nameOf(map, t.done_by))}</p>` : ''}
    ${urls[t.photo_path] ? `<img class="thumb-lg" src="${esc(urls[t.photo_path])}" alt="תמונת ביצוע">` : ''}
    ${isDone ? (t.note ? `<p style="margin:0">💬 ${esc(t.note)}</p>` : '') : `
      ${photoField('tphoto', t.requires_photo ? 'תמונת הוכחה (חובה)' : 'תמונה (לא חובה)')}
      <label for="tnote">הערה<textarea id="tnote" rows="2">${esc(t.note)}</textarea></label>`}
    <p class="err" id="terr"></p>
    ${isDone ? '<button class="ghost" id="treopen" type="button">החזרה לביצוע</button>' : '<button class="btn sun block" id="tsave">סימון כבוצע</button>'}
    ${canTasks() ? '<button class="ghost danger" id="tdel" type="button">מחיקת המשימה</button>' : ''}
  </form>`);
  const err = d.querySelector('#terr');
  const act = async (fn, okMsg) => {
    d.querySelectorAll('button').forEach(b => (b.disabled = true));
    try { await fn(); d.close(); toast(okMsg); done(); }
    catch (e) { err.textContent = e.message; d.querySelectorAll('button').forEach(b => (b.disabled = false)); }
  };
  if (!isDone) {
    bindPreview(d, 'tphoto');
    d.querySelector('#tf').onsubmit = e => {
      e.preventDefault();
      act(async () => {
        const file = d.querySelector('#tphoto').files[0];
        if (t.requires_photo && !file && !t.photo_path) throw new Error('צריך לצרף תמונה לפני הסימון');
        const photo_path = file ? await uploadPhoto(file) : t.photo_path;
        const { error } = await sb.from('tasks').update({ status: 'done', note: d.querySelector('#tnote').value.trim() || null, photo_path }).eq('id', t.id);
        if (error) throw new Error(error.message.includes('תמונה') ? 'המשימה דורשת תמונה' : 'השמירה נכשלה. נסו שוב.');
      }, 'כל הכבוד! המשימה סומנה כבוצעה ✓');
    };
  } else {
    d.querySelector('#treopen').onclick = () => act(async () => {
      const { error } = await sb.from('tasks').update({ status: 'open' }).eq('id', t.id);
      if (error) throw new Error('הפעולה נכשלה');
    }, 'המשימה הוחזרה לביצוע');
  }
  const del = d.querySelector('#tdel');
  if (del) del.onclick = () => {
    if (del.dataset.sure) return act(async () => {
      const { error } = await sb.from('tasks').delete().eq('id', t.id);
      if (error) throw new Error('המחיקה נכשלה');
    }, 'המשימה נמחקה');
    del.dataset.sure = 1; del.textContent = 'ללחוץ שוב לאישור המחיקה';
  };
}

function openDialog(html) {
  const d = document.createElement('dialog');
  d.innerHTML = html;
  document.body.append(d);
  d.addEventListener('close', () => d.remove());
  d.querySelectorAll('[data-close]').forEach(b => (b.onclick = () => d.close()));
  d.showModal();
  return d;
}

// ---------- משימות – מנהל ----------
async function viewManagerTasks(view, date = todayIL()) {
  view.innerHTML = `<section class="card">
      <div class="row"><h2>משימות</h2><button class="btn sun" id="newtask">+ משימה חדשה</button></div>
      <label for="tdate" class="row" style="justify-content:flex-start">תאריך <input id="tdate" type="date" value="${date}" style="width:auto"></label>
      <div class="list" id="tlist"><div class="skel"></div><div class="skel short"></div></div></section>
    <section class="card"><h2>משימות חוזרות</h2><div class="list" id="tpl"><div class="skel"></div><div class="skel short"></div></div></section>`;
  const reload = () => viewManagerTasks(view, document.getElementById('tdate')?.value || date);
  document.getElementById('tdate').onchange = e => viewManagerTasks(view, e.target.value);
  document.getElementById('newtask').onclick = async () => newTaskDialog(await names(), await shiftTypes(), reload);
  const [tasks, map, shifts, tpl] = await Promise.all([
    fetchTasks(date).catch(() => null), names(), shiftTypes(),
    sb.from('task_templates').select('*').order('active', { ascending: false }).order('title').then(r => r.data || []),
  ]);
  const list = document.getElementById('tlist');
  if (!list) return;
  if (!tasks) list.innerHTML = '<p class="err">לא הצלחנו לטעון את המשימות</p>';
  else {
    const urls = await photoUrls(tasks.map(t => t.photo_path));
    const done = tasks.filter(t => t.status === 'done').length;
    list.innerHTML = tasks.length
      ? `<p class="muted" style="margin:0 0 4px">${done} מתוך ${tasks.length} בוצעו · ${tasks.filter(isLate).length} באיחור</p>` + tasks.map(t => taskRow(t, map, shifts, urls)).join('')
      : '<p class="muted">אין משימות בתאריך הזה</p>';
    list.onclick = e => {
      const b = e.target.closest('.item');
      if (b) taskDialog(tasks.find(t => t.id == b.dataset.id), map, shifts, reload);
    };
  }
  const tl = document.getElementById('tpl');
  tl.innerHTML = tpl.length ? tpl.map(t => `<div class="item" style="cursor:default">
      <span class="who"><b>${esc(t.title)}</b><span>${t.recurrence === 'daily' ? 'כל יום' : 'כל שבוע: ' + t.weekdays.map(i => WEEKDAYS[i]).join(' ')}
        ${t.due_time ? ' · יעד ' + t.due_time.slice(0, 5) : ''} · ${esc(whoFor(t, map, shifts))}${t.requires_photo ? ' · 📷' : ''}</span></span>
      <button class="ghost" data-tpl="${t.id}" data-on="${t.active}">${t.active ? 'השהיה' : 'הפעלה'}</button></div>`).join('')
    : '<p class="muted">עדיין אין משימות חוזרות. אפשר ליצור אותן בכפתור "משימה חדשה".</p>';
  tl.onclick = async e => {
    const b = e.target.closest('[data-tpl]');
    if (!b) return;
    b.disabled = true;
    await sb.from('task_templates').update({ active: b.dataset.on !== 'true' }).eq('id', b.dataset.tpl);
    toast(b.dataset.on === 'true' ? 'המשימה החוזרת הושהתה' : 'המשימה החוזרת הופעלה');
    reload();
  };
}

function newTaskDialog(map, shifts, done) {
  const emps = Object.values(map).filter(p => p.active);
  const d = openDialog(`<form class="card" id="nf">
    <div class="row"><h2>משימה חדשה</h2><button type="button" class="ghost" data-close>סגירה</button></div>
    <label for="ntitle">מה צריך לעשות?<input id="ntitle" required placeholder="למשל: ניקוי אקווריום 3"></label>
    <label for="ndesc">פירוט (לא חובה)<textarea id="ndesc" rows="2"></textarea></label>
    <div class="grid2">
      <label for="nrec">תדירות<select id="nrec"><option value="once">חד-פעמית</option><option value="daily">כל יום</option><option value="weekly">כל שבוע</option></select></label>
      <label for="ndate" id="ndatew">תאריך<input id="ndate" type="date" value="${todayIL()}"></label>
      <label for="ntime">שעת יעד<input id="ntime" type="time"></label>
      <label for="nwho">למי<select id="nwho">
        <option value="">כל העובדים</option>
        <optgroup label="משמרת">${shifts.map(s => `<option value="s:${s.id}">משמרת ${esc(s.name)} (${s.start_time.slice(0, 5)}–${s.end_time.slice(0, 5)})</option>`).join('')}</optgroup>
        <optgroup label="עובד">${emps.map(p => `<option value="p:${p.id}">${esc(p.full_name)}</option>`).join('')}</optgroup>
      </select></label>
    </div>
    <fieldset id="ndays" class="days" hidden><legend>באילו ימים</legend>
      ${WEEKDAYS.map((w, i) => `<label class="check" for="nd${i}"><input type="checkbox" id="nd${i}" value="${i}">${w}</label>`).join('')}</fieldset>
    <label class="check" for="nphoto"><input type="checkbox" id="nphoto"> לדרוש תמונה כהוכחת ביצוע</label>
    <p class="err" id="nerr"></p>
    <button class="btn block" id="nsave">שליחת המשימה</button>
  </form>`);
  const rec = d.querySelector('#nrec');
  rec.onchange = () => { d.querySelector('#ndays').hidden = rec.value !== 'weekly'; d.querySelector('#ndatew').hidden = rec.value !== 'once'; };
  d.querySelector('#nf').onsubmit = async e => {
    e.preventDefault();
    const q = id => d.querySelector('#' + id);
    const who = q('nwho').value;
    const base = {
      title: q('ntitle').value.trim(), description: q('ndesc').value.trim() || null, requires_photo: q('nphoto').checked,
      assignee_id: who.startsWith('p:') ? who.slice(2) : null, shift_type_id: who.startsWith('s:') ? +who.slice(2) : null,
    };
    const time = q('ntime').value;
    const days = [...d.querySelectorAll('#ndays input:checked')].map(i => +i.value);
    if (rec.value === 'weekly' && !days.length) return (q('nerr').textContent = 'בחרו לפחות יום אחד');
    q('nsave').disabled = true;
    let error;
    if (rec.value === 'once') {
      const date = q('ndate').value || todayIL();
      ({ error } = await sb.from('tasks').insert({ ...base, task_date: date, due_at: time ? new Date(`${date}T${time}`).toISOString() : null }));
    } else {
      ({ error } = await sb.from('task_templates').insert({ ...base, recurrence: rec.value, weekdays: days, due_time: time || null }));
      if (!error) await sb.rpc('generate_tasks', { p_date: todayIL() });
    }
    if (error) { q('nerr').textContent = 'השמירה נכשלה. נסו שוב.'; q('nsave').disabled = false; return; }
    d.close();
    toast('המשימה נשלחה');
    done();
  };
}

// ---------- סיכום ודיווחים פתוחים – לוח הבקרה ----------
const KINDS = { problem: ['⚠️', 'בעיה בחנות'], shortage: ['📦', 'חוסר במלאי'], damaged: ['💔', 'מוצר פגום'], received: ['🚚', 'סחורה שהתקבלה'] };

// חוסרים בסידור: מהיום עד סוף השבוע הבא
async function schedGaps() {
  const from = todayIL(), w1 = weekStartOf(from), end = addDays(w1, 13);
  const [shifts, staffing, asg] = await Promise.all([shiftTypes(), sb.from('staffing').select('*').then(r => r.data || []),
    sb.from('assignments').select('day, shift_type_id').gte('day', from).lte('day', end).then(r => r.data || [])]);
  return [w1, addDays(w1, 7)].map(week => { const days = [...Array(7)].map((_, i) => addDays(week, i)).filter(d => d >= from && missingOn({ shifts, staffing, asg }, d));
    return { week, days, n: days.reduce((t, d) => t + missingOn({ shifts, staffing, asg }, d), 0) }; }).filter(x => x.n);
}
// כל מה שמחכה למנהל – משמש את לוח הבקרה ואת מסך "ניהול"
async function managerPending() {
  const cnt = q => q.then(r => r.count || 0), head = { count: 'exact', head: true };
  const [gaps, leaves, swaps, goods, onShift, jobs, rets, shortLate] = await Promise.all([schedGaps(),
    sb.from('leave_requests').select('*').eq('status', 'pending').order('start_date').then(r => r.data || []),
    cnt(sb.from('swap_requests').select('id', head).eq('status', 'pending')),
    cnt(sb.from('goods_requests').select('id', head).in('status', ['open', 'picking'])),
    sb.from('attendance').select('*').is('clock_out', null).order('clock_in').then(r => r.data || []),
    sb.from('delivery_jobs').select('id, status, courier_id, delivery_date').not('status', 'in', '(delivered,cancelled)').then(r => r.data || []),
    sb.from('returns').select('status').in('status', ['credit_pending', 'exception']).then(r => r.data || []),
    sb.from('shipment_shortages').select('id', { count: 'exact', head: true }).eq('status', 'open').lt('expected', todayIL()).then(r => r.count || 0)]);
  return { shortLate, retCredit: rets.filter(r => r.status === 'credit_pending').length, retExc: rets.filter(r => r.status === 'exception').length, gaps, leaves, swaps, goods, onShift, stale: onShift.filter(a => todayIL(new Date(a.clock_in)) < todayIL()),
    late: jobs.filter(jobLate).length, nocour: jobs.filter(j => j.status === 'ready' && !j.courier_id).length };
}
async function managerSummary(view) {
  const [tasks, reps, map, P, ships] = await Promise.all([
    fetchTasks(todayIL()).catch(() => []),
    sb.from('reports').select('*').eq('status', 'open').neq('kind', 'shortage').order('created_at', { ascending: false }).limit(20).then(r => r.data || []),
    names(), managerPending(),
    sb.from('shipments').select('id', { count: 'exact', head: true }).eq('held', false).in('status', ['pending', 'preparing']).then(r => r.count || 0),
    branches(),
  ]);
  // מי עוד לא הגיש אילוצים לשבוע הבא (רק ביום שני)
  let noAvail = 0;
  if (dowOf(todayIL()) === 1) {
    const nextWk = addDays(weekStartOf(todayIL()), 7);
    const { data: subs } = await sb.from('availability_weeks').select('user_id').eq('week_start', nextWk);
    const got = new Set((subs || []).map(x => x.user_id));
    noAvail = Object.values(map).filter(p => p.active && p.role !== 'manager' && !got.has(p.id)).length;
  }
  const done = tasks.filter(t => t.status === 'done').length;
  const pct = tasks.length ? Math.round(done / tasks.length * 100) : 0;
  const urls = await photoUrls(reps.map(r => r.photo_path));
  const late = tasks.filter(isLate).length;
  const row = (t, sub, act, btn) => `<div class="item todo" style="cursor:default"><span class="who"><b>${t}</b>${sub ? `<span>${sub}</span>` : ''}</span><button class="ghost" ${act}>${btn}</button></div>`;
  const rows = [
    ...P.gaps.map(g => row(`חסרים ${g.n} בסידור`, `${g.week === weekStartOf(todayIL()) ? 'השבוע' : 'שבוע הבא'}: ${g.days.map(dayLabel).join(', ')}`, `data-gap="${g.week}"`, 'לשבץ')),
    ...P.leaves.map(l => leaveRow(l, map)),
    P.swaps && row(`${P.swaps} בקשות החלפה`, 'מחכות לאישור', 'data-to="schedule"', 'לראות'),
    ...P.stale.map(a => row(`משמרת לא נסגרה: ${esc(nameOf(map, a.user_id))}`, `מ-${fmtTime(a.clock_in)}`, `data-stale="${a.id}"`, 'לסגור')),
    P.late && row(`${P.late} משלוחים באיחור`, 'עבר יום האספקה', 'data-dl="late"', 'לראות'),
    P.nocour && row(`${P.nocour} משלוחים בלי שליח`, 'מוכנים במחסן', 'data-dl="nocour"', 'לשייך'),
    P.shortLate && row(`${P.shortLate} מוצרים היו צפויים ולא הגיעו`, 'לקוחות מחכים להם', 'data-to="short"', 'לטפל'),
    P.retExc && row(`${P.retExc} חריגים בהחזרות`, 'לא נאסף או לא התקבל כמו שצריך', 'data-ret="exception"', 'לטפל'),
    P.retCredit && row(`${P.retCredit} החזרות מחכות לזיכוי`, 'צריך אישור שלך', 'data-ret="credit_pending"', 'לאשר'),
    late && row(`${late} משימות באיחור`, '', 'data-to="tasks"', 'לראות'),
    reps.length && row(`${reps.length} דיווחים פתוחים`, '', 'data-scroll="openrepsbox"', 'לראות'),
    P.goods && row(`${P.goods} רשימות סחורה`, 'מחכות לליקוט', 'data-to="goods"', 'לליקוט'),
    noAvail && row(`${noAvail} לא הגישו אילוצים`, 'אפשר עד מחר בחצות', 'data-av="1"', 'לתזכר'),
  ].filter(Boolean);
  view.insertAdjacentHTML('afterbegin', `
    <section class="kpis strip3">
      <button class="kpi" data-scroll="shiftcard"><b>${P.onShift.length}</b><span>במשמרת</span></button>
      <button class="kpi" data-to="ship"><b>${ships}</b><span>משלוחים להכנה</span></button>
      <button class="kpi" data-to="tasks"><b>${pct}%</b><span>משימות ${done}/${tasks.length}</span></button>
    </section>
    <section class="card" id="todo"><h2>מחכה לך${rows.length ? ` (${rows.length})` : ''}</h2><div class="list">${rows.length ? rows.join('') : '<p class="att ok">✓ הכול בסדר, אין מה לטפל עכשיו</p>'}</div></section>
    <details class="card fold" id="openrepsbox"><summary><h2>דיווחים פתוחים (${reps.length})</h2></summary><div class="list" id="openreps">${reps.length ? reps.map(r => reportRow(r, map, urls, true)).join('') : '<p class="muted">אין דיווחים פתוחים</p>'}</div></details>`);
  const on = (k, f) => view.querySelectorAll(`[data-${k}]`).forEach(b => b.onclick = () => f(b.dataset[k]));
  on('to', r => { if (r === 'schedule') schedTab = 'plan'; goTo(r); });
  on('gap', w => { schedWeek = w; schedTab = 'plan'; goTo('schedule'); });
  on('av', () => { schedWeek = addDays(weekStartOf(todayIL()), 7); schedTab = 'avail'; goTo('schedule'); });
  on('dl', k => { dfil.k = k; goTo('deliv'); });
  on('ret', k => { retTab = k; goTo('returns'); });
  on('stale', id => attDialog(P.stale.find(a => a.id == id), map, renderView));
  on('scroll', id => { const el = document.getElementById(id); if (!el) return; if (el.tagName === 'DETAILS') el.open = true; el.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  bindLeaves(view, renderView);
  document.getElementById('openreps').onclick = async e => {
    const b = e.target.closest('[data-handle]');
    if (!b) return;
    b.disabled = true;
    const { error } = await sb.from('reports').update({ status: 'handled' }).eq('id', b.dataset.handle);
    if (error) { b.disabled = false; return toast('הפעולה נכשלה'); }
    toast('הדיווח סומן כמטופל');
    renderShell();
  };
}

function reportRow(r, map, urls, manage) {
  const [icon, label] = KINDS[r.kind];
  return `<div class="item" style="cursor:default">
    <span class="avatar" aria-hidden="true">${icon}</span>
    <span class="who"><b>${esc(r.title)}${r.quantity ? ' · ' + esc(r.quantity) : ''}</b>
      <span>${label} · ${esc(nameOf(map, r.created_by))} · ${fmtTime(r.created_at)}${r.details ? ' · ' + esc(r.details) : ''}</span></span>
    ${urls[r.photo_path] ? `<a href="${esc(urls[r.photo_path])}" target="_blank" rel="noopener"><img class="thumb" src="${esc(urls[r.photo_path])}" alt="תמונה מהדיווח"></a>` : ''}
    ${manage ? `<button class="ghost" data-handle="${r.id}">טופל</button>` : `<span class="chip ${r.status === 'handled' ? 'ok' : 'brand'}">${r.status === 'handled' ? 'טופל' : 'פתוח'}</span>`}
  </div>`;
}

// ---------- דיווח – עובד ----------
async function viewReport(view) {
  view.innerHTML = `<form class="card" id="rf">
      <h2>דיווח חדש</h2>
      <fieldset class="kinds"><legend class="sr">סוג הדיווח</legend>
        ${Object.entries(KINDS).map(([k, [i, l]], n) => `<label class="kind" for="rk-${k}"><input type="radio" name="rk" id="rk-${k}" value="${k}" ${n ? '' : 'checked'}><span>${i}</span>${l}</label>`).join('')}
      </fieldset>
      <div id="shortbox" hidden></div>
      <div id="genbox" style="display:grid;gap:12px">
      <label for="rtitle">מה קרה / איזה מוצר?<input id="rtitle" required placeholder="למשל: הפילטר באקווריום 3 לא עובד"></label>
      <label for="rqty">כמות (לא חובה)<input id="rqty" placeholder="למשל: 3 שקים"></label></div>
      <label for="rdet">פירוט (לא חובה)<textarea id="rdet" rows="2"></textarea></label>
      ${photoField('rphoto', 'תמונה (לא חובה)')}
      <p class="err" id="rerr"></p>
      <button class="btn sun block" id="rsave">שליחת הדיווח</button>
    </form>
    <section class="card"><h2>הדיווחים האחרונים שלי</h2><div class="list" id="myreps"><div class="skel"></div><div class="skel short"></div></div></section>`;
  bindPreview(view, 'rphoto');
  const picker = await productPicker(document.getElementById('shortbox'), 'report');
  const syncKind = () => {
    const short = view.querySelector('input[name=rk]:checked').value === 'shortage';
    document.getElementById('shortbox').hidden = !short; document.getElementById('genbox').hidden = short;
    document.getElementById('rtitle').required = !short;
  };
  view.querySelectorAll('input[name=rk]').forEach(r => r.onchange = syncKind); syncKind();
  document.getElementById('rf').onsubmit = async e => {
    e.preventDefault();
    const q = id => document.getElementById(id), btn = q('rsave');
    btn.disabled = true; q('rerr').textContent = '';
    try {
      const file = q('rphoto').files[0];
      if (view.querySelector('input[name=rk]:checked').value === 'shortage') {
        const rows = await picker.toReports();
        if (!rows.length) throw new Error('הוסיפו לפחות פריט אחד לרשימה');
        const photo_path = file ? await uploadPhoto(file) : null;
        const { error } = await sb.from('reports').insert(rows.map((r, i) => ({ ...r, details: q('rdet').value.trim() || null, photo_path: i ? null : photo_path, created_by: me.id })));
        if (error) throw new Error('השליחה נכשלה. נסו שוב.');
        picker.clearDraft(); toast('החוסרים נשלחו למנהל'); return viewReport(view);
      }
      const photo_path = file ? await uploadPhoto(file) : null;
      const { error } = await sb.from('reports').insert({
        kind: view.querySelector('input[name=rk]:checked').value, title: q('rtitle').value.trim(),
        quantity: q('rqty').value.trim() || null, details: q('rdet').value.trim() || null, photo_path, created_by: me.id,
      });
      if (error) throw new Error('השליחה נכשלה. נסו שוב.');
      toast('הדיווח נשלח למנהל');
      viewReport(view);
    } catch (err) { q('rerr').textContent = err.message; btn.disabled = false; }
  };
  const [{ data }, map] = await Promise.all([
    sb.from('reports').select('*').eq('created_by', me.id).order('created_at', { ascending: false }).limit(10), names()]);
  const box = document.getElementById('myreps');
  if (box) box.innerHTML = data?.length ? data.map(r => reportRow(r, map, {}, false)).join('') : '<p class="muted">עדיין לא שלחת דיווחים</p>';
}

// ================= שלב 3: נוכחות, זמן אמת והודעות =================
let clockTimer = null;
const fmtDur = mins => { mins = Math.max(0, Math.round(mins)); const h = Math.floor(mins / 60), m = mins % 60; return h ? `${h}:${String(m).padStart(2, '0')} שע׳` : `${m} דק׳`; };
const minsSince = d => (Date.now() - new Date(d)) / 60000;

// ---------- כניסה ויציאה ממשמרת ----------
async function renderClock(box) {
  if (!box) return;
  const start = new Date(todayIL() + 'T00:00:00');
  const { data } = await sb.from('attendance').select('*').eq('user_id', me.id)
    .or(`clock_out.is.null,clock_in.gte."${start.toISOString()}"`).order('clock_in', { ascending: false });
  const open = data?.find(a => !a.clock_out);
  const todayMins = (data || []).filter(a => new Date(a.clock_in) >= start)
    .reduce((t, a) => t + ((a.clock_out ? new Date(a.clock_out) : new Date()) - new Date(a.clock_in)) / 60000, 0);
  const paint = () => {
    box.innerHTML = open
      ? `<div class="row"><div><h2>את/ה במשמרת 🟢</h2><span class="muted">מ-${hm(open.clock_in)} · ${fmtDur(minsSince(open.clock_in))}</span></div>
          <button class="btn" id="clockbtn">יציאה ממשמרת</button></div>`
      : `<div class="row"><div><h2>לא במשמרת</h2><span class="muted">${todayMins ? 'היום: ' + fmtDur(todayMins) : 'עוד לא נכנסת היום'}</span></div>
          <button class="btn sun" id="clockbtn">כניסה למשמרת</button></div>`;
    if (!open && hint) box.insertAdjacentHTML('beforeend', `<p class="chip ok" style="justify-self:start;margin:0">📍 את/ה בסניף ${esc(hint)}</p>`);
    box.querySelector('#clockbtn').onclick = async e => {
      e.target.disabled = true;
      let pos = null;
      if (!open) {
        const where = await whereAmI(true);
        if (where.err && where.needed) { e.target.disabled = false; return toast(where.err); }
        if (where.far) { e.target.disabled = false;
          return toast(`כניסה למשמרת אפשרית רק מתוך החנות. את/ה במרחק ${where.far.dist} מ׳ מסניף ${where.far.name}.`); }
        pos = where.pos;
      } else if (open.branch_id) {  // האחרון שיוצא מהסניף – סגירת יום עם תמונות
        await branches();
        const { data: others, error: oe } = await sb.rpc('others_on_shift', { p_branch: open.branch_id });
        if (!oe && others === 0 && !(await closingDialog(open.branch_id))) { e.target.disabled = false; return; }
      }
      const { error } = open
        ? await sb.from('attendance').update({ clock_out: new Date().toISOString() }).eq('id', open.id)
        : await sb.from('attendance').insert({ user_id: me.id, lat: pos?.lat ?? null, lng: pos?.lng ?? null });
      if (error) { e.target.disabled = false; return toast(error.message.includes('מתוך החנות') ? 'כניסה למשמרת אפשרית רק מתוך החנות' : 'הפעולה נכשלה. נסו שוב.'); }
      toast(open ? `יציאה נרשמה. משמרת של ${fmtDur(minsSince(open.clock_in))}` : 'כניסה למשמרת נרשמה. משמרת טובה! 🐾');
      renderClock(box);
    };
  };
  let hint = null;
  paint();
  if (!open) whereAmI(false).then(w => { if (w.branch && document.body.contains(box)) { hint = w.branch.name; paint(); } });
  clearInterval(clockTimer);
  if (open) clockTimer = setInterval(() => document.body.contains(box) ? paint() : clearInterval(clockTimer), 60000);
}

// ---------- נעילה: בלי כניסה למשמרת, או בלי ספירת קופה מ-14:00, אי אפשר להשתמש באפליקציה ----------
// רק למי שמסומן "חובת כניסה וספירת קופה" בעריכת עובד. ההחלטה בשרת (my_gate); בלי רשת לא נועלים.
let gateTimer = null, gateKind = null;
function ungate() { clearTimeout(gateTimer); gateKind = null; document.getElementById('gate')?.remove(); $app.inert = false; document.body.classList.remove('gated'); }
async function gateCheck() {
  clearTimeout(gateTimer); if (!me) return;
  const uid = me.id, { data, error } = await sb.rpc('my_gate');
  if (me?.id !== uid) return;
  clearTimeout(gateTimer); gateTimer = setTimeout(gateCheck, gateKind || data?.lock ? 5000 : 60000);
  if (error || !data) return;
  if (!data.lock) { if (gateKind) { ungate(); gateTimer = setTimeout(gateCheck, 60000); renderView(); } return; }
  if (gateKind === data.lock) return;
  gateKind = data.lock; document.getElementById('gate')?.remove(); $app.inert = true; document.body.classList.add('gated'); document.activeElement?.blur();
  const g = document.createElement('div'); g.id = 'gate'; g.setAttribute('role', 'alertdialog'); g.setAttribute('aria-labelledby', 'gtitle');
  const out = '<button class="ghost" id="gout">יציאה מהחשבון</button>';
  if (data.lock === 'clock') {
    g.innerHTML = `<div class="card"><h1 id="gtitle">קודם נכנסים למשמרת</h1><p>המשמרת שלך (${esc(data.shift)}) התחילה ב-${esc(data.start)}. האפליקציה תיפתח אחרי הכניסה.</p>
      <section class="gclock"></section><p class="muted">הכניסה עובדת רק מתוך החנות, עם מיקום פעיל. יש תקלה? המנהל יכול להוסיף לך כניסה ידנית.</p>${out}</div>`;
    document.body.append(g); const box = g.querySelector('.gclock'); renderClock(box);
    new MutationObserver(() => { if (box.textContent.includes('יציאה ממשמרת')) gateCheck(); }).observe(box, { childList: true });
  } else {
    g.innerHTML = `<form class="card" id="gform"><h1 id="gtitle">סופרים קופה</h1><p>השעה אחרי 14:00 והקופה${data.branch ? ' ב' + esc(data.branch) : ''} עוד לא נספרה היום. האפליקציה תיפתח אחרי הספירה.</p>
      <label for="gsum">כמה מזומן יש בקופה? (₪)<input id="gsum" type="number" inputmode="decimal" min="0" step="0.01" required></label>
      <label for="gnote">הערה (לא חובה)<input id="gnote" placeholder="למשל: חסר עודף"></label><p class="err" id="gerr"></p>
      <button class="btn block" id="gsave">שמירת הספירה</button>${out}</form>`;
    document.body.append(g);
    g.querySelector('#gform').onsubmit = async e => {
      e.preventDefault(); const b = g.querySelector('#gsave'), v = g.querySelector('#gsum').valueAsNumber;
      if (!(v >= 0)) return (g.querySelector('#gerr').textContent = 'צריך לרשום סכום');
      b.disabled = true; const { error } = await sb.rpc('count_cash', { p_amount: v, p_note: g.querySelector('#gnote').value });
      if (error) { b.disabled = false; return (g.querySelector('#gerr').textContent = 'השמירה נכשלה. בדקו את החיבור ונסו שוב.'); }
      toast('הקופה נספרה. תודה!'); gateCheck();
    };
  }
  g.querySelector('#gout').onclick = () => sb.auth.signOut();
}
// מנהל: ספירות הקופה האחרונות. מחיקה = העובדים יתבקשו לספור שוב (אם זו ספירה של היום)
async function cashCard(anchor) {
  const [{ data }, map] = await Promise.all([sb.from('cash_counts').select('*').order('counted_at', { ascending: false }).limit(10), names(), branches()]);
  if (!data?.length || !document.body.contains(anchor) || document.getElementById('cashcard')) return;
  anchor.insertAdjacentHTML('afterend', `<details class="card fold" id="cashcard"><summary><h2>ספירות קופה</h2></summary><div class="list">${data.map(c => `<div class="item" style="cursor:default">
    <span class="who"><b>₪${(+c.amount).toLocaleString('he-IL')} · ${esc(branchName(c.branch_id) || 'בלי סניף')}</b><span>${esc(nameOf(map, c.counted_by))} · ${fmtTime(c.counted_at)}${c.note ? ' · ' + esc(c.note) : ''}</span></span>
    <button class="ghost danger" data-cdel="${c.id}">מחיקה</button></div>`).join('')}</div></details>`);
  document.querySelectorAll('[data-cdel]').forEach(b => b.onclick = async () => {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'ללחוץ שוב'; return; }
    b.disabled = true; const { error } = await sb.from('cash_counts').delete().eq('id', b.dataset.cdel);
    if (error) { b.disabled = false; return toast('המחיקה נכשלה'); } toast('הספירה נמחקה'); b.closest('.item').remove();
  });
}

// ---------- סגירת יום: 3–5 תמונות של החנות ----------
const CLOSE_MIN = 3, CLOSE_MAX = 5;
function closingDialog(branchId) {
  return new Promise(res => {
    const files = [];
    let done = false;
    const bname = branchName(branchId) || 'הסניף';
    const d = openDialog(`<div class="card closing">
      <h2>🌙 סגירת יום · ${esc(bname)}</h2>
      <p class="muted" style="margin:0">את/ה אחרון/ה בסניף. צלמו ${CLOSE_MIN} עד ${CLOSE_MAX} תמונות שמראות איך החנות נראית. רק המנהל רואה אותן, והן נמחקות אחרי 3 ימים.</p>
      <div class="shots" id="cl-shots"></div>
      <input type="file" id="cl-file" accept="image/*" capture="environment" hidden>
      <label for="cl-note">הערה (לא חובה)<input id="cl-note" placeholder="למשל: המזגן נשאר דלוק במחסן"></label>
      <p class="err" id="cl-err"></p>
      <button class="btn sun block" id="cl-save" disabled>✓ סגירת היום ויציאה</button>
      <button type="button" class="ghost" data-close>ביטול</button></div>`);
    d.addEventListener('close', () => res(done));
    const $ = id => d.querySelector('#' + id), urls = [];
    const paint = () => {
      urls.forEach(u => URL.revokeObjectURL(u)); urls.length = 0;
      $('cl-shots').innerHTML = files.map((f, i) => { const u = URL.createObjectURL(f); urls.push(u);
        return `<div class="shot"><img src="${u}" alt="תמונה ${i + 1}"><button type="button" data-rm="${i}" aria-label="הסרת תמונה">✕</button></div>`; }).join('')
        + (files.length < CLOSE_MAX ? `<button type="button" class="shot add" id="cl-add">📷<span>צילום</span></button>` : '')
        + `<span class="shotn ${files.length >= CLOSE_MIN ? 'ok' : ''}">${files.length}/${CLOSE_MAX}${files.length >= CLOSE_MIN ? ' ✓' : ` · עוד ${CLOSE_MIN - files.length}`}</span>`;
      $('cl-save').disabled = files.length < CLOSE_MIN;
    };
    $('cl-shots').onclick = e => {
      if (e.target.closest('#cl-add')) return $('cl-file').click();
      const b = e.target.closest('[data-rm]'); if (b) { files.splice(+b.dataset.rm, 1); paint(); }
    };
    $('cl-file').onchange = () => { const f = $('cl-file').files[0]; if (f && files.length < CLOSE_MAX) files.push(f); $('cl-file').value = ''; paint(); };
    $('cl-save').onclick = async () => {
      const btn = $('cl-save'); btn.disabled = true; $('cl-err').textContent = '';
      try {
        const photos = [];
        for (const [i, f] of files.entries()) { btn.textContent = `מעלה תמונה ${i + 1}/${files.length}…`; photos.push(await uploadPhoto(f, 'closing')); }
        const { error } = await sb.from('day_closings').insert({ branch_id: branchId, closed_by: me.id, photos, note: $('cl-note').value.trim() || null });
        if (error) throw new Error('שמירת הסגירה נכשלה. נסו שוב.');
        done = true; d.close();
      } catch (err) { $('cl-err').textContent = err.message; btn.textContent = '✓ סגירת היום ויציאה'; btn.disabled = false; }
    };
    paint();
  });
}
// למנהל: הסגירות האחרונות עם התמונות
async function renderClosings(anchor) {
  const { data } = await sb.from('day_closings').select('*').order('closed_at', { ascending: false }).limit(6);
  if (!data?.length || !document.body.contains(anchor)) return;
  const [map, urls] = await Promise.all([names(), photoUrls(data.flatMap(c => c.photos))]);
  anchor.insertAdjacentHTML('afterend', `<details class="card fold"><summary><h2>🌙 סגירות אחרונות</h2></summary><div class="list">${data.map(c => `<div class="closingrow">
    <div class="row"><b>${esc(branchName(c.branch_id) || 'סניף')}</b><span class="muted">${esc(nameOf(map, c.closed_by))} · ${fmtTime(c.closed_at)}</span></div>
    ${c.note ? `<p style="margin:0">💬 ${esc(c.note)}</p>` : ''}
    ${c.photos_deleted_at ? '<p class="muted" style="margin:0;font-size:.85rem">התמונות נמחקו אוטומטית אחרי 3 ימים</p>' : ''}
    <div class="shots view">${c.photos.map(p => urls[p] ? `<a href="${urls[p]}" target="_blank" rel="noopener" class="shot"><img src="${urls[p]}" alt="" loading="lazy"></a>` : '').join('')}</div></div>`).join('')}</div></details>`);
}

// ---------- לוח בקרה: מי במשמרת, פעולות מהירות והודעות ----------
async function managerLive(view) {
  const [{ data: onShift }, { data: msgs }, map] = await Promise.all([
    sb.from('attendance').select('id, user_id, clock_in, clock_out, branch_id').is('clock_out', null).order('clock_in'),
    sb.from('messages').select('*').order('created_at', { ascending: false }).limit(5),
    names(),
  ]);
  await branches();
  const anchor = document.getElementById('openrepsbox');
  if (!anchor) return;
  anchor.insertAdjacentHTML('afterend', `
    <section class="card" id="shiftcard"><h2>במשמרת עכשיו (${onShift?.length || 0})</h2>
      <div class="list">${onShift?.length ? onShift.map(a => `<div class="item" style="cursor:default">
        <span class="avatar">${esc(initials(nameOf(map, a.user_id)))}</span>
        <span class="who"><b>${esc(nameOf(map, a.user_id))}</b><span>${a.branch_id ? esc(branchName(a.branch_id)) + ' · ' : ''}מ-${hm(a.clock_in)} · ${fmtDur(minsSince(a.clock_in))}</span></span>
        <button class="ghost" data-attout="${a.id}">הוצאה</button></div>`).join('') : '<p class="muted">אף אחד לא במשמרת כרגע</p>'}</div></section>
    <details class="card fold"><summary><h2>✉️ הודעות אחרונות שנשלחו</h2></summary><div class="list">${msgs?.length ? msgs.map(m => msgRow(m, map)).join('') : '<p class="muted">עדיין לא נשלחו הודעות</p>'}</div></details>`);
  const shiftCard = document.getElementById('shiftcard');
  if (shiftCard) { renderClosings(shiftCard); cashCard(shiftCard); }
  shiftCard?.querySelectorAll('[data-attout]').forEach(b => b.onclick = () => attDialog(onShift.find(a => a.id == b.dataset.attout), map, renderView));
}

const msgRow = (m, map) => `<div class="item msg" style="cursor:default">
  <span class="who"><b style="white-space:pre-line;font-weight:600">${esc(m.body)}</b>
  <span>${esc(nameOf(map, m.sender_id))} → ${m.recipient_id ? esc(nameOf(map, m.recipient_id)) : 'כל העובדים'} · ${fmtTime(m.created_at)}</span></span></div>`;

function messageDialog(map) {
  const emps = Object.values(map).filter(p => p.active && p.id !== me.id);
  const d = openDialog(`<form class="card" id="mf">
    <div class="row"><h2>הודעה לעובדים</h2><button type="button" class="ghost" data-close>סגירה</button></div>
    <label for="mto">למי<select id="mto"><option value="">כל העובדים</option>${emps.map(p => `<option value="${p.id}">${esc(p.full_name)}</option>`).join('')}</select></label>
    <label for="mbody">ההודעה<textarea id="mbody" rows="4" required placeholder="למשל: משלוח מגיע ב-10:30, נא לקלוט ולדווח"></textarea></label>
    <p class="err" id="merr"></p>
    <button class="btn block" id="msend">שליחה</button></form>`);
  d.querySelector('#mf').onsubmit = async e => {
    e.preventDefault();
    const btn = d.querySelector('#msend'); btn.disabled = true;
    const { error } = await sb.from('messages').insert({ sender_id: me.id, recipient_id: d.querySelector('#mto').value || null, body: d.querySelector('#mbody').value.trim() });
    if (error) { d.querySelector('#merr').textContent = 'השליחה נכשלה. נסו שוב.'; btn.disabled = false; return; }
    d.close(); toast('ההודעה נשלחה'); renderView();
  };
}

// ---------- הודעות – עובד ----------
const seenKey = () => 'feedback-seen-' + me.id;
const getSeen = () => { try { return localStorage.getItem(seenKey()) || ''; } catch { return ''; } };
async function updateBadge() {
  if (me.role === 'manager') return;
  const { count } = await sb.from('messages').select('id', { count: 'exact', head: true }).gt('created_at', getSeen() || '1970-01-01');
  unreadCount = count || 0;
  document.querySelectorAll('.nav a[href="#more"], [data-tile="messages"]').forEach(a => {
    a.querySelector('.badge')?.remove();
    if (unreadCount && currentRoute() !== 'messages') a.insertAdjacentHTML('beforeend', `<b class="badge">${unreadCount}</b>`);
  });
}
async function viewMessages(view) {
  view.innerHTML = '<section class="card"><h2>הודעות מהמנהל</h2><div class="list" id="msgs"><div class="skel"></div><div class="skel short"></div></div></section>';
  const [{ data }, map] = await Promise.all([sb.from('messages').select('*').order('created_at', { ascending: false }).limit(50), names()]);
  const seen = getSeen();
  const box = document.getElementById('msgs');
  if (!box) return;
  box.innerHTML = data?.length ? data.map(m => msgRow(m, map).replace('item msg', 'item msg' + (m.created_at > seen ? ' new' : ''))).join('') : '<p class="muted">אין הודעות עדיין</p>';
  if (data?.[0]) try { localStorage.setItem(seenKey(), data[0].created_at); } catch {}
  updateBadge();
}

// ---------- עדכונים בזמן אמת ----------
let liveTimer = null;
function startLive() {
  sb.removeAllChannels();
  const ch = sb.channel('live');
  ['tasks', 'reports', 'attendance', 'messages', 'activity_log', 'assignments', 'swap_requests', 'availability_weeks', 'goods_requests', 'goods_request_items', 'leave_requests', 'shipments', 'shipment_tasks', 'shipment_items', 'shipment_shortages', 'chat_messages', 'chat_members', 'delivery_jobs', 'courier_location', 'cash_counts', 'returns'].forEach(table =>
    ch.on('postgres_changes', { event: '*', schema: 'public', table }, p => onLive(table, p)));
  ch.subscribe();
  // נוכחות בזמן אמת: מי פתח את האפליקציה עכשיו
  const pr = sb.channel('online', { config: { presence: { key: me.id } } });
  pr.on('presence', { event: 'sync' }, () => { onlineIds = new Set(Object.keys(pr.presenceState())); paintOnline(); });
  pr.subscribe(st => { if (st === 'SUBSCRIBED') pr.track({ at: Date.now() }); });
  touchSeen(true);
}
let onlineIds = new Set(), seenAt = 0;
const touchSeen = force => { if (force || Date.now() - seenAt > 60000) { seenAt = Date.now(); sb.rpc('touch_seen').then(() => {}, () => {}); } };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && me) touchSeen(); });
const agoText = ts => { if (!ts) return 'עוד לא נכנס/ה'; const m = Math.round((Date.now() - new Date(ts)) / 60000);
  return m < 2 ? 'ממש עכשיו' : m < 60 ? `לפני ${m} דק׳` : m < 1440 ? `לפני ${Math.round(m / 60)} שע׳` : `לפני ${Math.round(m / 1440)} ימים`; };
let onlinePeople = [];
function paintOnline() {
  const cnt = document.getElementById('onlinecount'); if (cnt) cnt.textContent = onlinePeople.filter(p => onlineIds.has(p.id)).length;
  const box = document.getElementById('onlinecard'); if (!box) return;
  const on = onlinePeople.filter(p => onlineIds.has(p.id)), off = onlinePeople.filter(p => !onlineIds.has(p.id))
    .sort((a, b) => (b.last_seen || '').localeCompare(a.last_seen || ''));
  box.innerHTML = `<div class="row"><h2>🟢 מחוברים עכשיו</h2><span class="chip ok">${on.length}</span></div>
    <div class="online">${on.length ? on.map(p => `<span class="who-on"><i></i>${esc(p.full_name)}</span>`).join('') : '<span class="muted">אף אחד לא באפליקציה כרגע</span>'}</div>
    ${off.length ? `<details><summary class="muted">לא מחוברים (${off.length})</summary><div class="list">${off.map(p => `<div class="item" style="cursor:default;padding:8px 0">
      <span class="who"><b>${esc(p.full_name)}</b><span>נראה/תה לאחרונה ${agoText(p.last_seen)}</span></span></div>`).join('')}</div></details>` : ''}`;
}
async function onlineCard(view) {
  const { data } = await sb.from('profiles').select('id, full_name, last_seen').eq('active', true).eq('hidden', false).neq('id', me.id);
  onlinePeople = data || [];
  const anchor = document.getElementById('shiftcard') || view.querySelector('.kpis');
  if (!anchor || document.getElementById('onlinecard')) return;
  anchor.insertAdjacentHTML('afterend', '<section class="card" id="onlinecard"></section>');
  paintOnline();
}
function onLive(table, { eventType, new: row }) {
  if (table.startsWith('chat_')) return onChatLive(table, eventType, row);
  if (['attendance', 'assignments', 'cash_counts'].includes(table) && me.must_clock) gateCheck();
  if (eventType === 'INSERT') {
    if (me.role !== 'manager' && table === 'messages') toast('💬 הודעה חדשה מהמנהל');
    if (me.role !== 'manager' && table === 'tasks' && !row.template_id) toast('✅ משימה חדשה: ' + row.title);
    if (me.role === 'manager' && table === 'activity_log' && row.actor_id !== me.id) {
      names().then(map => toast(actorLine({ ...row, actor: map[row.actor_id] }).replace(/<[^>]+>/g, '')));
    }
  }
  if (table === 'delivery_jobs' && eventType === 'INSERT' && row.courier_id === me.id) toast('🛵 משלוח חדש מוכן: ' + (row.customer_name || '#' + row.shipment_id));
  if (table === 'messages') updateBadge();
  // רענון המסך הפתוח (לא באמצע מילוי טופס)
  clearTimeout(liveTimer);
  liveTimer = setTimeout(() => {
    if (document.querySelector('dialog[open]') || document.activeElement?.matches('input, textarea, select')) return;
    if (['home', 'tasks', 'messages', 'schedule', 'shifts', 'goods', 'ship', 'shipview', 'deliv', 'djob', 'hist', 'returns', 'short'].includes(currentRoute()) && !(table === 'courier_location' && currentRoute() !== 'deliv')) { const y = scrollY; renderView(); requestAnimationFrame(() => scrollTo(0, y)); }
  }, 700);
}

// ================= שלב 4: סידור עבודה =================
const addDays = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const weekStartOf = d => addDays(d, -new Date(d + 'T12:00:00Z').getUTCDay());
const dowOf = d => new Date(d + 'T12:00:00Z').getUTCDay();
const dayLabel = d => `${WEEKDAYS[dowOf(d)]} ${d.slice(8, 10)}.${d.slice(5, 7)}`;
const tMin = t => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const shiftHrs = st => (tMin(st.end_time) - tMin(st.start_time)) / 60;
const overlaps = (a, b) => tMin(a.start_time) < tMin(b.end_time) && tMin(b.start_time) < tMin(a.end_time);
const fmtH = h => (Math.round(h * 10) / 10).toString();
const shiftLabel = st => `${st.name} \u2066${st.start_time.slice(0, 5)}–${st.end_time.slice(0, 5)}\u2069`;

// האם העובד יכול לעבוד במשמרת לפי האילוצים שהגיש
const LEAVE = { vacation: ['🏖️', 'חופש'], sick: ['🤒', 'מחלה'], personal: ['🙋', 'יום אישי'], reserve: ['🪖', 'מילואים'], other: ['📅', 'היעדרות'] };
const leaveDates = l => l.end_date > l.start_date ? `${dayLabel(l.start_date)} – ${dayLabel(l.end_date)}` : dayLabel(l.start_date);
function availOf(av, st) {
  if (av?.leave) return { ok: false, label: LEAVE[av.leave][0] + ' ' + LEAVE[av.leave][1], cls: 'bad' };
  if (!av) return { ok: true, label: 'לא הגיש', cls: 'brand', unknown: true };
  if (av.status === 'cant') return { ok: false, label: 'לא יכול/ה', cls: 'bad' };
  if (av.status === 'partial') return av.allowed.includes(st.id)
    ? { ok: true, label: 'יכול/ה', cls: 'ok' } : { ok: false, label: 'רק במשמרת אחרת', cls: 'bad' };
  return { ok: true, label: 'יכול/ה', cls: 'ok' };
}
const availText = (av, shifts) => av?.leave ? LEAVE[av.leave][0] : !av ? '?' : av.status === 'cant' ? '✕' : av.status === 'all' ? '✓'
  : av.allowed.map(id => shifts.find(s => s.id === id)?.name || '').join('/');

// שעות בפועל מתוך דיווחי הנוכחות
function actualHours(rows, from) {
  const out = {};
  for (const a of rows) if (new Date(a.clock_in) >= from)
    out[a.user_id] = (out[a.user_id] || 0) + ((a.clock_out ? new Date(a.clock_out) : new Date()) - new Date(a.clock_in)) / 3600000;
  return out;
}

async function loadWeek(week) {
  const end = addDays(week, 6);
  const monthStart = new Date(todayIL().slice(0, 8) + '01T00:00:00');
  const weekStartDt = new Date(weekStartOf(todayIL()) + 'T00:00:00');
  const from = new Date(Math.min(monthStart, weekStartDt));
  const [shifts, map, staffing, asg, avail, subs, wk, att] = await Promise.all([
    shiftTypes(), names(),
    sb.from('staffing').select('*').then(r => r.data || []),
    sb.from('assignments').select('*').gte('day', week).lte('day', end).then(r => r.data || []),
    sb.from('availability').select('*').gte('day', week).lte('day', end).then(r => r.data || []),
    sb.from('availability_weeks').select('*').eq('week_start', week).then(r => r.data || []),
    sb.from('schedule_weeks').select('*').eq('week_start', week).maybeSingle().then(r => r.data),
    sb.from('attendance').select('user_id, clock_in, clock_out').gte('clock_in', from.toISOString()).then(r => r.data || []),
  ]);
  // חופש/מחלה שאושרו גוברים על האילוצים
  const { data: leaves } = await sb.from('leave_requests').select('*').eq('status', 'approved').lte('start_date', end).gte('end_date', week);
  for (const l of leaves || []) for (let d = l.start_date > week ? l.start_date : week; d <= l.end_date && d <= end; d = addDays(d, 1)) {
    const i = avail.findIndex(v => v.user_id === l.user_id && v.day === d), row = { user_id: l.user_id, day: d, status: 'cant', allowed: [], leave: l.kind };
    if (i >= 0) avail[i] = row; else avail.push(row);
  }
  // הגשות לשבועות אחרים (מי שהגיש אחרי שלישי נרשם לשבוע שאחרי) – כדי שהמנהל לא יחשוב שלא הוגש
  const { data: otherSubs } = await sb.from('availability_weeks').select('user_id, week_start').gte('week_start', weekStartOf(todayIL())).neq('week_start', week).order('week_start');
  return { week, end, shifts, map, staffing, asg, avail, subs, otherSubs: otherSubs || [], wk, att, monthStart, weekStartDt,
    days: [...Array(7)].map((_, i) => addDays(week, i)) };
}

// התנגשויות: אילוצים, שיבוץ כפול חופף, משמרת לא מאוישת
// שעות בפועל של שיבוץ: שעות מותאמות אם הוגדרו, אחרת שעות המשמרת
const effSt = (a, st) => st && a?.start_time ? { ...st, start_time: a.start_time, end_time: a.end_time } : st;
const hrsLabel = st => `\u2066${st.start_time.slice(0, 5)}–${st.end_time.slice(0, 5)}\u2069`;

function findIssues(W) {
  const issues = [], bad = new Set();
  const stById = Object.fromEntries(W.shifts.map(s => [s.id, s]));
  for (const a of W.asg) {
    const st = stById[a.shift_type_id]; if (!st) continue;
    const av = availOf(W.avail.find(v => v.user_id === a.user_id && v.day === a.day), st);
    if (!av.ok) { bad.add(a.id); issues.push(`${nameOf(W.map, a.user_id)} – ${dayLabel(a.day)} ${st.name}: ${av.label}`); }
    const clash = W.asg.find(b => b.id < a.id && b.user_id === a.user_id && b.day === a.day && overlaps(effSt(a, st), effSt(b, stById[b.shift_type_id])));
    if (clash) { bad.add(a.id); bad.add(clash.id); issues.push(`${nameOf(W.map, a.user_id)} משובץ/ת פעמיים בחפיפה ב-${dayLabel(a.day)}`); }
  }
  for (const d of W.days) for (const st of W.shifts) {
    const need = W.staffing.find(x => x.weekday === dowOf(d) && x.shift_type_id === st.id)?.needed || 0;
    const have = W.asg.filter(a => a.day === d && a.shift_type_id === st.id).length;
    if (have < need) issues.push(`חסר ${need - have} ב-${dayLabel(d)} ${st.name}`);
  }
  return { issues, bad };
}

function plannedHours(W) {
  const out = {};
  for (const a of W.asg) { const st = W.shifts.find(s => s.id === a.shift_type_id); if (st) out[a.user_id] = (out[a.user_id] || 0) + shiftHrs(effSt(a, st)); }
  return out;
}

let schedWeek = null, schedTab = 'plan';
// כמה חסרים בכל יום (לפי "כמה עובדים צריך")
const missingOn = (W, d) => W.shifts.reduce((t, st) => t + Math.max(0, (W.staffing.find(x => x.weekday === dowOf(d) && x.shift_type_id === st.id)?.needed || 0) - W.asg.filter(a => a.day === d && a.shift_type_id === st.id).length), 0);
let staffPhones = {};
async function viewSchedule(view) {
  schedWeek ||= addDays(weekStartOf(todayIL()), 7);
  if (!view.querySelector('.schedpage')) view.innerHTML = '<section class="card"><div class="skel"></div><div class="skel short"></div></section>';
  const wk0 = schedWeek, W = await loadWeek(wk0); if (wk0 !== schedWeek) return;
  const [{ data: leavesP }, { data: swaps }] = await Promise.all([
    sb.from('leave_requests').select('*').eq('status', 'pending').order('start_date'),
    sb.from('swap_requests').select('*, a:assignments(day, shift_type_id)').eq('status', 'pending').order('created_at')]);
  staffPhones = Object.fromEntries(((await sb.from('profiles').select('id, phone')).data || []).map(p => [p.id, p.phone]));
  if (currentRoute() !== 'schedule' || wk0 !== schedWeek) return;
  paintSchedule(view, W, leavesP, swaps);
}
const leaveRow = (l, map) => `<div class="item" style="cursor:default;flex-wrap:wrap"><span class="who"><b>${esc(nameOf(map, l.user_id))} · ${LEAVE[l.kind][1]}</b>
    <span>${leaveDates(l)}${l.note ? ' · ' + esc(l.note) : ''}${l.photo_path ? ' · אישור מצורף' : ''}</span></span>
    <button class="ghost" data-leave="${l.id}" data-ok="1">אישור</button><button class="ghost danger" data-leave="${l.id}" data-ok="0">דחייה</button></div>`;
const bindLeaves = (view, done) => view.querySelectorAll('[data-leave]').forEach(b => b.onclick = async () => {
  b.disabled = true;
  const ok = b.dataset.ok === '1';
  const { error } = await sb.from('leave_requests').update({ status: ok ? 'approved' : 'rejected' }).eq('id', b.dataset.leave);
  if (error) { b.disabled = false; return toast('הפעולה נכשלה'); }
  toast(ok ? 'אושר. הימים מסומנים בסידור כ"לא זמין"' : 'הבקשה נדחתה'); done();
});
function paintSchedule(view, W, leavesP, swaps) {
  const { issues, bad } = findIssues(W);
  const planned = plannedHours(W);
  const people = Object.values(W.map).filter(p => p.active);
  const emps = people.filter(p => p.role !== 'manager');
  const published = W.wk?.status === 'published';
  const need = (d, st) => W.staffing.find(x => x.weekday === dowOf(d) && x.shift_type_id === st.id)?.needed || 0;

  const conflicts = issues.filter(i => !i.startsWith('חסר ')), miss = Object.fromEntries(W.days.map(d => [d, missingOn(W, d)]));
  const missAll = Object.values(miss).reduce((a, b) => a + b, 0), open = todayIL() <= addDays(W.week, -5);
  const TABS = { plan: 'סידור', avail: 'אילוצים', hours: 'שעות', set: 'הגדרות' };
  const longDay = d => new Date(d + 'T12:00:00Z').toLocaleDateString('he-IL', { weekday: 'long', timeZone: 'UTC' }).replace('יום ', '') + ' ' + dayLabel(d).split(' ')[1];
  const notSub = emps.filter(p => !W.subs.some(x => x.user_id === p.id)), pend = (leavesP?.length || 0) + (swaps?.length || 0);

  const plan = () => `
  <div class="wkstrip">${W.days.map(d => { const has = W.asg.some(a => a.day === d);
    return `<button data-jump="${d}" class="${miss[d] ? 'x' : has ? 'o' : ''}" aria-label="${longDay(d)}: ${miss[d] ? 'חסרים ' + miss[d] : has ? 'מלא' : 'אין משמרות'}">${WEEKDAYS[dowOf(d)]}<b>${miss[d] || (has ? '✓' : '–')}</b></button>`; }).join('')}</div>
  ${leavesP?.length ? `<section class="card"><h2>בקשות חופש ומחלה (${leavesP.length})</h2><div class="list">${leavesP.map(l => leaveRow(l, W.map)).join('')}</div></section>` : ''}
  ${swaps?.length ? `<section class="card"><h2>בקשות החלפה</h2><div class="list">${swaps.map(r => {
      const st = W.shifts.find(s => s.id === r.a?.shift_type_id);
      return `<div class="item" style="cursor:default"><span class="who"><b>${esc(nameOf(W.map, r.requester_id))} ← ${esc(nameOf(W.map, r.target_id))}</b>
        <span>${r.a ? dayLabel(r.a.day) : ''} ${esc(st?.name || '')}${r.note ? ' · ' + esc(r.note) : ''}</span></span>
        <button class="ghost" data-swap="${r.id}" data-ok="1">אישור</button><button class="ghost danger" data-swap="${r.id}" data-ok="0">דחייה</button></div>`; }).join('')}</div></section>` : ''}
  <p class="att ${missAll ? 'bad' : 'ok'}">${missAll ? `חסרים ${missAll} עובדים השבוע` : W.asg.length ? '✓ כל המשמרות מאוישות' : 'אין עדיין שיבוצים'}</p>
  ${conflicts.length ? `<section class="card issues"><h2>⚠️ ${conflicts.length} התנגשויות</h2><ul>${conflicts.map(i => `<li>${esc(i)}</li>`).join('')}</ul></section>` : ''}
  <div class="sched">${W.days.map(d => { const extra = [];
    const rows = W.shifts.map(st => {
      const here = W.asg.filter(a => a.day === d && a.shift_type_id === st.id), n = need(d, st);
      if (!n && !here.length) { extra.push(st); return ''; }
      return `<div class="srow"><span class="sname"><b>${esc(st.name)}</b><small>${hrsLabel(st)}</small></span>
        <span class="slots">${here.map(a => `<button class="slot ${bad.has(a.id) ? 'x' : ''}" data-edit="${a.id}" title="עריכה">${esc(nameOf(W.map, a.user_id))}${a.start_time ? ' <small>' + hrsLabel(effSt(a, st)) + '</small>' : ''}${bad.has(a.id) ? ' ⚠' : ''}</button>`).join('')}${here.length < n
          ? `<button class="add need1" data-day="${d}" data-st="${st.id}">+ לשבץ${n - here.length > 1 ? ' ' + (n - here.length) : ''}</button>` : `<button class="add" data-day="${d}" data-st="${st.id}" aria-label="הוספת עובד ל${esc(st.name)}">+</button>`}</span></div>`; }).join('');
    return `<section class="card sday" id="day-${d}"><h3>${longDay(d)}<span class="chip ${miss[d] ? 'bad' : rows ? 'ok' : 'brand'}">${miss[d] ? 'חסר ' + miss[d] : rows ? 'מלא' : 'סגור'}</span></h3>${rows}
      ${extra.length ? `<div class="srow extra"><small class="muted">להוסיף:</small>${extra.map(st => `<button class="add wide" data-day="${d}" data-st="${st.id}">+ ${esc(st.name)}</button>`).join('')}</div>` : ''}</section>`; }).join('')}</div>
  ${W.asg.length ? `<details class="card fold"><summary><h2>שליחת הסידור בוואטסאפ</h2></summary><div class="list"><button class="btn sun" id="waall">כל הסידור לקבוצה</button>
    ${published ? '' : '<p class="muted" style="margin:0">הסידור עוד לא פורסם, והעובדים לא רואים אותו באפליקציה.</p>'}
    ${people.filter(p => W.asg.some(a => a.user_id === p.id)).map(p => {
      const n = W.asg.filter(a => a.user_id === p.id).length, ph = staffPhones[p.id];
      return `<div class="item" style="cursor:default"><span class="avatar">${esc(initials(p.full_name))}</span>
        <span class="who"><b>${esc(p.full_name)}</b><span>${n} משמרות${ph ? '' : ' · אין טלפון שמור'}</span></span>
        <button class="btn sun" data-wa="${p.id}">שליחה</button></div>`; }).join('')}</div></details>` : ''}
  <div class="schedbar"><button class="btn sun" id="auto">שיבוץ אוטומטי</button><button class="btn" id="pub">${published ? 'פרסום מחדש' : 'פרסום לעובדים'}</button></div>`;

  const cells = p => { const sub = W.subs.find(x => x.user_id === p.id);
    return `<div class="avdays">${W.days.map(d => { const v = W.avail.find(x => x.user_id === p.id && x.day === d), k = !v ? (sub ? 'ok' : 'na') : v.leave || v.status === 'cant' ? 'bad' : v.status === 'partial' ? 'part' : 'ok';
      const t = v?.leave ? LEAVE[v.leave][1] : k === 'part' ? availText(v, W.shifts) : k === 'bad' ? 'לא' : k === 'ok' ? '✓' : '?';
      return `<span class="${k}"><b>${WEEKDAYS[dowOf(d)]}</b>${esc(t)}</span>`; }).join('')}</div>`; };
  const avail = () => `
  ${notSub.length ? `<section class="card"><h2>לא הגישו (${notSub.length})</h2>${open ? '' : `<p class="muted" style="margin:0">ההגשה לשבוע הזה נסגרה ב-${dayLabel(addDays(W.week, -5))}. אפשר עדיין לשבץ ידנית.</p>`}
    <div class="list">${notSub.map(p => { const o = W.otherSubs.find(x => x.user_id === p.id && x.week_start > W.week), lv = W.avail.some(v => v.user_id === p.id && v.leave);
      return `<div class="item" style="cursor:default;flex-wrap:wrap"><span class="who"><b>${esc(p.full_name)}</b>${o ? `<button type="button" class="weekjump" data-week="${o.week_start}">הוגש לשבוע ${dayLabel(o.week_start)} ←</button>` : '<span>לא הגיש/ה</span>'}</span>
        ${open ? `<button class="ghost" data-remind="${p.id}">תזכורת</button>` : ''}${lv ? cells(p) : ''}</div>`; }).join('')}</div></section>` : ''}
  ${emps.filter(p => !notSub.includes(p)).map(p => { const sub = W.subs.find(x => x.user_id === p.id);
    return `<section class="card avcard"><div class="row"><h2>${esc(p.full_name)}</h2><span class="chip ok">הוגש</span></div>${cells(p)}${sub.note ? `<p class="muted" style="margin:0">הערה: ${esc(sub.note)}</p>` : ''}</section>`; }).join('')}
  <div class="avlegend"><span class="chip ok">✓ יכול</span><span class="chip warnc">חלק מהיום</span><span class="chip bad">לא יכול</span></div>`;

  const hours = () => `<section class="card"><h2>שעות עבודה</h2><div class="tablewrap"><table class="grid7 whours">
    <thead><tr><th>עובד</th><th>מתוכנן בשבוע הזה</th><th>בפועל השבוע</th><th>בפועל החודש</th></tr></thead>
    <tbody>${(() => { const wkA = actualHours(W.att, W.weekStartDt), moA = actualHours(W.att, W.monthStart);
      return people.map(p => `<tr><td>${esc(p.full_name)}</td><td>${fmtH(planned[p.id] || 0)}</td><td>${fmtH(wkA[p.id] || 0)}</td><td>${fmtH(moA[p.id] || 0)}</td></tr>`).join(''); })()}</tbody></table></div>
    <p class="muted" style="margin:0;font-size:.85rem">"מתוכנן" הוא לשבוע שמוצג למעלה. "בפועל" מחושב מהכניסות והיציאות של השבוע והחודש הנוכחיים.</p>
    <a class="btn ghost block" href="#attendance">תיקון כניסות ויציאות</a></section>`;

  const settings = () => `
  <section class="card" id="needbox"><h2>כמה עובדים צריך בכל משמרת</h2>
    <div class="tablewrap"><table class="grid7 needs"><thead><tr>${WEEKDAYS.map(w => `<th>${w}</th>`).join('')}</tr></thead>
    <tbody>${W.shifts.map(st => `<tr class="nname"><td colspan="7">${esc(shiftLabel(st))}</td></tr><tr>${WEEKDAYS.map((_, i) => `<td><input class="need" aria-label="${esc(st.name)} יום ${WEEKDAYS[i]}" type="number" min="0" max="9" inputmode="numeric"
      id="need-${i}-${st.id}" data-wd="${i}" data-st="${st.id}" value="${W.staffing.find(x => x.weekday === i && x.shift_type_id === st.id)?.needed || 0}"></td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <button class="btn" id="saveneed">שמירה</button></section>
  <section class="card" id="stypes"><h2>סוגי משמרות ושעות</h2>
    <div class="list">${W.shifts.map(st => `<div class="strow" data-id="${st.id}">
      <input id="stn-${st.id}" value="${esc(st.name)}" aria-label="שם המשמרת">
      <input id="sts-${st.id}" type="time" value="${st.start_time.slice(0, 5)}" aria-label="התחלה">
      <input id="ste-${st.id}" type="time" value="${st.end_time.slice(0, 5)}" aria-label="סיום">
      <button type="button" class="ghost danger" data-hide="${st.id}" title="הסרה">הסרה</button></div>`).join('')}
      <div class="strow" data-id="new"><input id="stn-new" placeholder="משמרת חדשה, למשל: צהריים" aria-label="שם משמרת חדשה">
        <input id="sts-new" type="time" aria-label="התחלה"><input id="ste-new" type="time" aria-label="סיום"><span></span></div></div>
    <button class="btn" id="savest">שמירת המשמרות</button></section>`;

  view.innerHTML = `<div class="schedpage"><section class="schedhead">
    <div class="row"><button class="ghost" id="wprev" aria-label="שבוע קודם">→</button>
      <div style="text-align:center"><h2>${dayLabel(W.week).split(' ')[1]} – ${dayLabel(W.end).split(' ')[1]}</h2>
        ${schedTab === 'avail' ? `<span class="chip ${notSub.length ? 'warnc' : 'ok'}">הגישו ${emps.length - notSub.length} מתוך ${emps.length}</span>` : `<span class="chip ${published ? 'ok' : 'warnc'}">${published ? 'פורסם ' + fmtTime(W.wk.published_at) : 'טיוטה, לא פורסם'}</span>`}</div>
      <button class="ghost" id="wnext" aria-label="שבוע הבא">←</button></div>
    <div class="stabs" role="tablist">${Object.entries(TABS).map(([k, t]) => `<button role="tab" data-stab="${k}" aria-selected="${k === schedTab}">${t}${k === 'plan' && pend ? `<b class="tabn">${pend}</b>` : ''}</button>`).join('')}</div></section>
    ${{ plan, avail, hours, set: settings }[schedTab]()}</div>`;

  view.querySelectorAll('[data-stab]').forEach(b => b.onclick = () => { schedTab = b.dataset.stab; paintSchedule(view, W, leavesP, swaps); view.querySelector('.schedhead').getBoundingClientRect().top <= 1 && scrollTo(0, view.offsetTop); });
  view.querySelectorAll('[data-jump]').forEach(b => b.onclick = () => document.getElementById('day-' + b.dataset.jump)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  view.querySelectorAll('[data-remind]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    const { error } = await sb.rpc('remind_avail', { p_user: b.dataset.remind, p_week: W.week });
    if (error) { b.disabled = false; return toast(error.message); }
    b.textContent = 'נשלחה ✓';
  });

  const $ = id => document.getElementById(id);
  view.querySelectorAll('[data-week]').forEach(b => b.onclick = () => { schedWeek = b.dataset.week; viewSchedule(view); });
  $('wprev').onclick = () => { schedWeek = addDays(schedWeek, -7); viewSchedule(view); };
  // וואטסאפ: לכל עובד המשמרות שלו, או כל הסידור לקבוצה
  const stOfW = a => effSt(a, W.shifts.find(x => x.id === a.shift_type_id));
  const line = a => { const st = stOfW(a); return `• ${dayLabel(a.day)} – ${st.name} ${st.start_time.slice(0, 5)}-${st.end_time.slice(0, 5)}`; };
  const link = 'https://tal792.github.io/-/staff/#shifts';
  view.querySelectorAll('[data-wa]').forEach(b => b.onclick = () => {
    const uid = b.dataset.wa, mine = W.asg.filter(a => a.user_id === uid).sort((x, y) => x.day.localeCompare(y.day) || stOfW(x).start_time.localeCompare(stOfW(y).start_time));
    const text = `היי ${nameOf(W.map, uid).split(' ')[0]} 🐾 המשמרות שלך בשבוע ${dayLabel(W.week)} – ${dayLabel(W.end)}:\n${mine.map(line).join('\n')}\nהסידור באפליקציה: ${link}`;
    const d = (staffPhones[uid] || '').replace(/\D/g, ''), intl = d.startsWith('0') ? '972' + d.slice(1) : d;
    location.href = `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
  });
  const waAll = $('waall');
  if (waAll) waAll.onclick = async () => {
    const text = `🗓️ סידור עבודה ${dayLabel(W.week)} – ${dayLabel(W.end)}\n\n` + W.days.map(d => {
      const rows = W.asg.filter(a => a.day === d).sort((x, y) => stOfW(x).start_time.localeCompare(stOfW(y).start_time));
      return rows.length ? `*${dayLabel(d)}*\n` + rows.map(a => { const st = stOfW(a); return `• ${nameOf(W.map, a.user_id)} ${st.start_time.slice(0, 5)}-${st.end_time.slice(0, 5)}`; }).join('\n') : '';
    }).filter(Boolean).join('\n\n') + `\n\n${link}`;
    try { if (navigator.share) return await navigator.share({ text }); } catch (e) { if (e?.name === 'AbortError') return; }
    location.href = 'https://wa.me/?text=' + encodeURIComponent(text);
  };
  $('wnext').onclick = () => { schedWeek = addDays(schedWeek, 7); viewSchedule(view); };
  if ($('pub')) $('pub').onclick = async e => {
    e.target.disabled = true;
    const { error } = await sb.rpc('publish_week', { p_week: W.week });
    if (error) { e.target.disabled = false; return toast('הפרסום נכשל'); }
    toast('הסידור פורסם ונשלחה הודעה לכל העובדים'); viewSchedule(view);
  };
  if ($('auto')) $('auto').onclick = async e => {
    const b = e.target;
    if (W.asg.length && !b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'ללחוץ שוב: השיבוץ הנוכחי יוחלף'; return; }
    b.disabled = true;
    const rows = autoSchedule(W, emps);
    if (W.asg.length) await sb.from('assignments').delete().gte('day', W.week).lte('day', W.end);
    const { error } = rows.length ? await sb.from('assignments').insert(rows) : {};
    toast(error ? 'השיבוץ נכשל' : `הוצעו ${rows.length} שיבוצים. אפשר לערוך לפני הפרסום.`);
    viewSchedule(view);
  };
  if (view.querySelector('.sched')) view.querySelector('.sched').onclick = async e => {
    const ed = e.target.closest('[data-edit]'), add = e.target.closest('.add');
    if (ed) return slotDialog(W, W.asg.find(a => a.id == ed.dataset.edit), () => viewSchedule(view));
    if (add) assignDialog(W, add.dataset.day, W.shifts.find(s => s.id == add.dataset.st), people, planned, () => viewSchedule(view));
  };
  bindLeaves(view, () => viewSchedule(view));
  view.querySelectorAll('[data-swap]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    const { error } = await sb.rpc('decide_swap', { p_id: +b.dataset.swap, p_approve: b.dataset.ok === '1' });
    toast(error ? 'הפעולה נכשלה' : b.dataset.ok === '1' ? 'ההחלפה אושרה והסידור עודכן' : 'הבקשה נדחתה');
    viewSchedule(view);
  });
  if ($('savest')) $('savest').onclick = async e => {
    e.target.disabled = true;
    const v = id => document.getElementById(id)?.value.trim();
    for (const st of W.shifts) {
      const row = { name: v('stn-' + st.id) || st.name, start_time: v('sts-' + st.id) || st.start_time, end_time: v('ste-' + st.id) || st.end_time };
      if (row.end_time <= row.start_time) { e.target.disabled = false; return toast(`בשורה "${row.name}" שעת הסיום חייבת להיות אחרי ההתחלה`); }
      if (row.name !== st.name || row.start_time !== st.start_time.slice(0, 5) || row.end_time !== st.end_time.slice(0, 5))
        await sb.from('shift_types').update(row).eq('id', st.id);
    }
    if (v('stn-new') && v('sts-new') && v('ste-new')) {
      if (v('ste-new') <= v('sts-new')) { e.target.disabled = false; return toast('במשמרת החדשה שעת הסיום חייבת להיות אחרי ההתחלה'); }
      await sb.from('shift_types').insert({ name: v('stn-new'), start_time: v('sts-new'), end_time: v('ste-new'), sort: W.shifts.length + 1 });
    }
    shiftsCache = null; toast('המשמרות נשמרו'); viewSchedule(view);
  };
  view.querySelectorAll('[data-hide]').forEach(b => b.onclick = async () => {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'ללחוץ שוב לאישור'; return; }
    await sb.from('shift_types').update({ active: false }).eq('id', b.dataset.hide);
    shiftsCache = null; toast('המשמרת הוסרה. שיבוצים קיימים נשמרים.'); viewSchedule(view);
  });
  if ($('saveneed')) $('saveneed').onclick = async e => {
    e.target.disabled = true;
    const rows = [...view.querySelectorAll('.need')].map(i => ({ weekday: +i.dataset.wd, shift_type_id: +i.dataset.st, needed: Math.max(0, Math.min(9, +i.value || 0)) }));
    const { error } = await sb.from('staffing').upsert(rows);
    toast(error ? 'השמירה נכשלה' : 'נשמר'); viewSchedule(view);
  };
}

// הצעת שיבוץ: ממלאים כל משמרת לפי הצורך, רק עם מי שיכול, לא בחפיפה, ומעדיפים את מי שיש לו פחות שעות
function autoSchedule(W, emps) {
  const hrs = {}, taken = [], rows = [];
  const shifts = [...W.shifts].sort((a, b) => shiftHrs(b) - shiftHrs(a));
  for (const d of W.days) for (const st of shifts) {
    const n = W.staffing.find(x => x.weekday === dowOf(d) && x.shift_type_id === st.id)?.needed || 0;
    if (!n) continue;
    const cands = emps.map(p => ({ p, av: availOf(W.avail.find(v => v.user_id === p.id && v.day === d), st) }))
      .filter(c => c.av.ok && !taken.some(t => t.user_id === c.p.id && t.day === d && overlaps(t.st, st)))
      .sort((a, b) => (a.av.unknown - b.av.unknown) || ((hrs[a.p.id] || 0) - (hrs[b.p.id] || 0)) || (Math.random() - .5));
    for (const c of cands.slice(0, n)) {
      rows.push({ day: d, shift_type_id: st.id, user_id: c.p.id });
      taken.push({ user_id: c.p.id, day: d, st });
      hrs[c.p.id] = (hrs[c.p.id] || 0) + shiftHrs(st);
    }
  }
  return rows;
}

// מה כבר משובץ לעובד באותו יום (לחסימת חפיפה)
const dayBusy = (W, uid, day, exceptId) => W.asg.filter(a => a.user_id === uid && a.day === day && a.id !== exceptId)
  .map(a => effSt(a, W.shifts.find(s => s.id === a.shift_type_id))).filter(Boolean);
const hoursFields = (st, a) => `<div class="hours"><label for="hs">מ־<input id="hs" type="time" value="${(a?.start_time || st.start_time).slice(0, 5)}"></label>
  <label for="he">עד<input id="he" type="time" value="${(a?.end_time || st.end_time).slice(0, 5)}"></label></div>`;
const readHours = (d, st) => { const hs = d.querySelector('#hs').value, he = d.querySelector('#he').value;
  if (!hs || !he || he <= hs) return null;
  const custom = hs !== st.start_time.slice(0, 5) || he !== st.end_time.slice(0, 5);
  return { start_time: custom ? hs : null, end_time: custom ? he : null, eff: { ...st, start_time: hs + ':00', end_time: he + ':00' } }; };

function assignDialog(W, day, st, people, planned, done) {
  const n = W.staffing.find(x => x.weekday === dowOf(day) && x.shift_type_id === st.id)?.needed || 0, left = n - W.asg.filter(a => a.day === day && a.shift_type_id === st.id).length;
  const d = openDialog(`<div class="card sheetcard"><span class="grab"></span>
    <div class="row"><h2>${dayLabel(day)} · ${esc(st.name)}</h2><button type="button" class="ghost" data-close>סגירה</button></div>
    <div class="row"><span class="muted">${hrsLabel(st)}</span>${left > 0 ? `<span class="chip bad">חסר ${left}</span>` : ''}</div>
    <details><summary class="muted">שעות אחרות למשמרת הזו</summary>${hoursFields(st)}</details>
    <div class="list" id="alist"></div></div>`);
  d.classList.add('sheet');
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  const paint = () => {
    const h = readHours(d, st), box = d.querySelector('#alist');
    if (!h) return (box.innerHTML = '<p class="err">שעת הסיום חייבת להיות אחרי ההתחלה</p>');
    const G = { free: [], unk: [], cant: [] };
    for (const p of people) {
      const v = W.avail.find(x => x.user_id === p.id && x.day === day), sub = W.subs.some(x => x.user_id === p.id), av = availOf(v || (sub ? { status: 'all' } : null), st);
      const clash = dayBusy(W, p.id, day).find(b => overlaps(b, h.eff));
      G[clash || !av.ok ? 'cant' : av.unknown ? 'unk' : 'free'].push({ p, clash, why: clash ? `כבר משובץ/ת ${hrsLabel(clash)}` : av.ok ? (v?.status === 'partial' ? 'רק ' + availText(v, W.shifts) : av.unknown ? '' : 'פנוי/ה כל היום') : av.label });
    }
    const row = (k, { p, clash, why }) => `<div class="item ${k === 'cant' ? 'offp' : ''}" style="cursor:default"><span class="avatar">${esc(initials(p.full_name))}</span>
      <span class="who"><b>${esc(p.full_name)}</b><span>${why ? why + ' · ' : ''}${fmtH(planned[p.id] || 0)} שעות השבוע</span></span>
      ${clash ? '' : `<button class="${k === 'free' ? 'btn' : 'ghost'}" data-uid="${p.id}">${k === 'cant' ? 'בכל זאת' : 'שיבוץ'}</button>`}</div>`;
    box.innerHTML = [['free', 'פנויים'], ['unk', 'לא הגישו אילוצים'], ['cant', 'לא יכולים']].map(([k, t]) => G[k].length ? `<h3 class="grp">${t}</h3>${G[k].sort((a, b) => (planned[a.p.id] || 0) - (planned[b.p.id] || 0)).map(x => row(k, x)).join('')}` : '').join('');
  };
  paint();
  d.querySelectorAll('#hs,#he').forEach(i => i.onchange = paint);
  d.querySelector('#alist').onclick = async e => {
    const b = e.target.closest('[data-uid]'); if (!b || b.disabled) return;
    const h = readHours(d, st); if (!h) return;
    b.disabled = true;
    const { error } = await sb.from('assignments').insert({ day, shift_type_id: st.id, user_id: b.dataset.uid, start_time: h.start_time, end_time: h.end_time });
    if (error) { b.disabled = false; return toast(error.message.includes('כבר משובץ') ? error.message : 'השיבוץ נכשל'); }
    d.close(); toast('שובץ'); done();
  };
}

// לחיצה על עובד משובץ: שינוי שעות או הסרה
function slotDialog(W, a, done) {
  const st = W.shifts.find(s => s.id === a.shift_type_id);
  const d = openDialog(`<div class="card">
    <div class="row"><h2>${esc(nameOf(W.map, a.user_id))} · ${dayLabel(a.day)}</h2><button type="button" class="ghost" data-close>סגירה</button></div>
    <p class="muted" style="margin:0">${esc(st.name)} · שעות המשמרת ${hrsLabel(st)}</p>
    ${hoursFields(st, a)}<p class="err" id="serr"></p>
    <button class="btn block" id="ssave">שמירת שעות</button>
    <button class="ghost danger" id="sdel">הסרה מהמשמרת</button></div>`);
  d.querySelector('#ssave').onclick = async () => {
    const h = readHours(d, st);
    if (!h) return (d.querySelector('#serr').textContent = 'שעת הסיום חייבת להיות אחרי ההתחלה');
    const clash = dayBusy(W, a.user_id, a.day, a.id).find(b => overlaps(b, h.eff));
    if (clash) return (d.querySelector('#serr').textContent = `${nameOf(W.map, a.user_id)} כבר משובץ/ת ${clash.start_time.slice(0, 5)}–${clash.end_time.slice(0, 5)}`);
    const { error } = await sb.from('assignments').update({ start_time: h.start_time, end_time: h.end_time }).eq('id', a.id);
    if (error) return (d.querySelector('#serr').textContent = error.message.includes('כבר משובץ') ? error.message : 'השמירה נכשלה');
    d.close(); toast('השעות עודכנו'); done();
  };
  d.querySelector('#sdel').onclick = async () => { await sb.from('assignments').delete().eq('id', a.id); d.close(); toast('הוסר מהמשמרת'); done(); };
}

// ---------- משמרות – עובד ----------
async function viewShifts(view) {
  view.innerHTML = '<section class="card"><div class="skel"></div><div class="skel short"></div></section>';
  // אילוצים לשבוע הבא פתוחים עד יום שלישי (כולל); אחרי זה – לשבוע שאחריו
  const today = todayIL(), nextWk = addDays(weekStartOf(today), 7);
  const next = today <= addDays(nextWk, -5) ? nextWk : addDays(nextWk, 7), deadline = addDays(next, -5);
  const [shifts, map, { data: mine }, { data: myAvail }, { data: mySub }, { data: swaps }, { data: att }] = await Promise.all([
    shiftTypes(), names(),
    sb.from('assignments').select('*').eq('user_id', me.id).gte('day', today).order('day').limit(21),
    sb.from('availability').select('*').eq('user_id', me.id).gte('day', next).lte('day', addDays(next, 6)),
    sb.from('availability_weeks').select('*').eq('user_id', me.id).eq('week_start', next).maybeSingle(),
    sb.from('swap_requests').select('*, a:assignments(day, shift_type_id)').or(`requester_id.eq.${me.id},target_id.eq.${me.id}`).order('created_at', { ascending: false }).limit(10),
    sb.from('attendance').select('user_id, clock_in, clock_out').eq('user_id', me.id)
      .gte('clock_in', new Date(Math.min(new Date(today.slice(0, 8) + '01T00:00:00'), new Date(weekStartOf(today) + 'T00:00:00'))).toISOString()),
  ]);
  const { data: myLeaves } = await sb.from('leave_requests').select('*').eq('user_id', me.id).gte('end_date', addDays(today, -30)).order('start_date', { ascending: false });
  if (currentRoute() !== 'shifts') return;
  const days = [...new Set((mine || []).map(a => a.day))];
  const { data: mates } = days.length ? await sb.from('assignments').select('*').in('day', days) : { data: [] };
  const stOf = id => shifts.find(s => s.id === id);
  const wkH = actualHours(att || [], new Date(weekStartOf(today) + 'T00:00:00'))[me.id] || 0;
  const moH = actualHours(att || [], new Date(today.slice(0, 8) + '01T00:00:00'))[me.id] || 0;
  const plannedWk = (mine || []).filter(a => weekStartOf(a.day) === weekStartOf(today)).reduce((t, a) => t + shiftHrs(effSt(a, stOf(a.shift_type_id))), 0);
  const pendingFor = id => (swaps || []).find(r => r.assignment_id === id && r.status === 'pending');
  const partial = shifts.filter(s => shiftHrs(s) < Math.max(...shifts.map(shiftHrs)));
  const SW = { pending: ['brand', 'ממתינה לאישור'], approved: ['ok', 'אושרה'], rejected: ['bad', 'נדחתה'] };

  view.innerHTML = `
  <section class="kpis"><div class="kpi"><b>${fmtH(plannedWk)}</b><span>שעות מתוכננות השבוע</span></div>
    <div class="kpi"><b>${fmtH(wkH)}</b><span>שעות בפועל השבוע</span></div><div class="kpi"><b>${fmtH(moH)}</b><span>שעות בפועל החודש</span></div></section>
  <section class="card"><h2>המשמרות הקרובות שלי</h2><div class="list" id="myshifts">${(mine || []).length ? mine.map(a => {
    const st = effSt(a, stOf(a.shift_type_id)), others = (mates || []).filter(m => m.day === a.day && m.user_id !== me.id && overlaps(effSt(m, stOf(m.shift_type_id)), st));
    const pend = pendingFor(a.id);
    return `<div class="item" style="cursor:default"><span class="avatar">${WEEKDAYS[dowOf(a.day)]}</span>
      <span class="who"><b>${dayLabel(a.day)} · ${esc(shiftLabel(st))}</b><span>${others.length ? 'עם ' + others.map(m => esc(nameOf(map, m.user_id))).join(', ') : 'לבד במשמרת'}</span></span>
      ${pend ? '<span class="chip brand">בקשת החלפה נשלחה</span>' : `<button class="ghost" data-swapfor="${a.id}">בקשת החלפה</button>`}</div>`; }).join('')
    : '<p class="muted">אין משמרות שפורסמו עדיין</p>'}</div></section>
  ${(swaps || []).length ? `<section class="card"><h2>בקשות החלפה</h2><div class="list">${swaps.map(r => `<div class="item" style="cursor:default">
      <span class="who"><b>${r.a ? dayLabel(r.a.day) + ' ' + esc(stOf(r.a.shift_type_id)?.name || '') : 'משמרת'}</b>
      <span>${r.requester_id === me.id ? 'ביקשת ש' + esc(nameOf(map, r.target_id)) + ' יחליף/תחליף אותך' : esc(nameOf(map, r.requester_id)) + ' ביקש/ה שתחליף/י אותו/ה'}</span></span>
      <span class="chip ${SW[r.status][0]}">${SW[r.status][1]}</span>
      ${r.status === 'pending' && r.requester_id === me.id ? `<button class="ghost danger" data-cancel="${r.id}">ביטול</button>` : ''}</div>`).join('')}</div></section>` : ''}
  <form class="card" id="availf"><div class="row"><h2>אילוצים לשבוע ${dayLabel(next)} – ${dayLabel(addDays(next, 6))}</h2>
      <span class="chip ${mySub ? 'ok' : 'bad'}">${mySub ? 'הוגש ' + fmtTime(mySub.submitted_at) : 'טרם הוגש'}</span></div>
    <p class="muted" style="margin:0">⏰ אפשר להגיש ולשנות עד <b>${dayLabel(deadline)} בחצות</b>. אחרי זה האילוצים ננעלים.${next !== nextWk ? `<br>ההגשה לשבוע ${dayLabel(nextWk)} כבר נסגרה – לשינויים פנו למנהל.` : ''}</p>
    ${[...Array(7)].map((_, i) => { const d = addDays(next, i), v = (myAvail || []).find(x => x.day === d);
      const cur = !v ? 'all' : v.status === 'partial' ? 'p' + v.allowed[0] : v.status;
      return `<label class="arow" for="av-${i}"><span>${dayLabel(d)}</span><select id="av-${i}" data-day="${d}">
        <option value="all" ${cur === 'all' ? 'selected' : ''}>יכול/ה כל היום</option>
        ${partial.map(s => `<option value="p${s.id}" ${cur === 'p' + s.id ? 'selected' : ''}>רק ${esc(shiftLabel(s))}</option>`).join('')}
        <option value="cant" ${cur === 'cant' ? 'selected' : ''}>לא יכול/ה</option></select></label>`; }).join('')}
    <label for="avnote">הערה למנהל (לא חובה)<textarea id="avnote" rows="2">${esc(mySub?.note)}</textarea></label>
    <button class="btn sun block" id="avsave">${mySub ? 'עדכון האילוצים' : 'הגשת אילוצים'}</button></form>
  <form class="card" id="leavef"><h2>🏖️ בקשת חופש / מחלה</h2>
    <div class="kinds">${Object.entries(LEAVE).map(([k, [i, l]], n) => `<label class="kind" for="lk-${k}"><input type="radio" name="lk" id="lk-${k}" value="${k}" ${n ? '' : 'checked'}><span>${i}</span>${l}</label>`).join('')}</div>
    <div class="grid2"><label for="lfrom">מתאריך<input id="lfrom" type="date" required value="${today}"></label>
      <label for="lto">עד תאריך<input id="lto" type="date" required value="${today}"></label></div>
    <label for="lnote">הערה (לא חובה)<textarea id="lnote" rows="2"></textarea></label>
    ${photoField('lphoto', 'אישור מחלה / מסמך (לא חובה)')}
    <button class="btn block" id="lsend">שליחה לאישור המנהל</button>
    ${(myLeaves || []).length ? `<div class="list">${myLeaves.map(l => `<div class="item" style="cursor:default"><span class="avatar">${LEAVE[l.kind][0]}</span>
      <span class="who"><b>${LEAVE[l.kind][1]} · ${leaveDates(l)}</b><span>${l.note ? esc(l.note) : ''}</span></span>
      <span class="chip ${SW[l.status][0]}">${SW[l.status][1]}</span>
      ${l.status === 'pending' ? `<button type="button" class="ghost danger" data-lcancel="${l.id}">ביטול</button>` : ''}</div>`).join('')}</div>` : ''}</form>`;

  view.querySelector('#availf').onsubmit = async e => {
    e.preventDefault();
    const btn = view.querySelector('#avsave'); btn.disabled = true;
    const rows = [...view.querySelectorAll('#availf select')].map(sel => {
      const v = sel.value;
      return { user_id: me.id, day: sel.dataset.day, status: v.startsWith('p') ? 'partial' : v, allowed: v.startsWith('p') ? [+v.slice(1)] : [] };
    });
    const r1 = await sb.from('availability').upsert(rows);
    const r2 = await sb.from('availability_weeks').upsert({ user_id: me.id, week_start: next, note: view.querySelector('#avnote').value.trim() || null, submitted_at: new Date().toISOString() });
    const err = r1.error || r2.error;
    if (err) { btn.disabled = false; return toast(err.message.includes('נסגרה') ? 'הגשת האילוצים לשבוע הזה נסגרה ביום שלישי' : 'השליחה נכשלה. נסו שוב.'); }
    toast('האילוצים נשלחו למנהל'); viewShifts(view);
  };
  bindPreview(view, 'lphoto');
  if (pendingScroll) { const el = view.querySelector('#' + pendingScroll); pendingScroll = null; if (el) setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100); }
  view.querySelector('#lfrom').onchange = e => { const t = view.querySelector('#lto'); if (t.value < e.target.value) t.value = e.target.value; };
  view.querySelector('#leavef').onsubmit = async e => {
    e.preventDefault();
    const q = id => view.querySelector('#' + id), btn = q('lsend');
    if (q('lto').value < q('lfrom').value) return toast('תאריך הסיום לפני תאריך ההתחלה');
    btn.disabled = true;
    try {
      const f = q('lphoto').files[0], photo_path = f ? await uploadPhoto(f) : null;
      const { error } = await sb.from('leave_requests').insert({ user_id: me.id, kind: view.querySelector('input[name=lk]:checked').value,
        start_date: q('lfrom').value, end_date: q('lto').value, note: q('lnote').value.trim() || null, photo_path });
      if (error) throw error;
      toast('הבקשה נשלחה למנהל'); viewShifts(view);
    } catch { btn.disabled = false; toast('השליחה נכשלה. נסו שוב.'); }
  };
  view.querySelectorAll('[data-lcancel]').forEach(b => b.onclick = async () => {
    b.disabled = true; await sb.from('leave_requests').delete().eq('id', b.dataset.lcancel); toast('הבקשה בוטלה'); viewShifts(view);
  });
  view.querySelectorAll('[data-cancel]').forEach(b => b.onclick = async () => {
    b.disabled = true; await sb.from('swap_requests').delete().eq('id', b.dataset.cancel); toast('הבקשה בוטלה'); viewShifts(view);
  });
  view.querySelectorAll('[data-swapfor]').forEach(b => b.onclick = () => {
    const a = mine.find(x => x.id == b.dataset.swapfor);
    const others = Object.values(map).filter(p => p.active && p.id !== me.id && p.role !== 'manager');
    const d = openDialog(`<form class="card" id="swf"><div class="row"><h2>בקשת החלפה</h2><button type="button" class="ghost" data-close>סגירה</button></div>
      <p style="margin:0">${dayLabel(a.day)} · ${esc(shiftLabel(effSt(a, stOf(a.shift_type_id))))}</p>
      <label for="swto">מי יחליף אותך?<select id="swto" required><option value="">בחירת עובד/ת</option>${others.map(p => `<option value="${p.id}">${esc(p.full_name)}</option>`).join('')}</select></label>
      <label for="swnote">הערה (לא חובה)<textarea id="swnote" rows="2" placeholder="למשל: סיכמנו בינינו"></textarea></label>
      <p class="err" id="swerr"></p><button class="btn block" id="swsend">שליחה לאישור המנהל</button></form>`);
    d.querySelector('#swf').onsubmit = async e => {
      e.preventDefault();
      const btn = d.querySelector('#swsend'); btn.disabled = true;
      const { error } = await sb.from('swap_requests').insert({ assignment_id: a.id, requester_id: me.id, target_id: d.querySelector('#swto').value, note: d.querySelector('#swnote').value.trim() || null });
      if (error) { d.querySelector('#swerr').textContent = 'השליחה נכשלה. נסו שוב.'; btn.disabled = false; return; }
      d.close(); toast('הבקשה נשלחה למנהל'); viewShifts(view);
    };
  });
}

// ================= סניפים, מיקום והתראות =================
let branchCache = null;
async function branches(force) {
  if (!branchCache || force) branchCache = (await sb.from('branches').select('*').eq('active', true).order('id')).data || [];
  return branchCache;
}
const branchName = id => branchCache?.find(b => b.id === id)?.name;
const distM = (a, b) => { const R = 6371000, r = x => x * Math.PI / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h))); };
const getPos = () => new Promise((res, rej) => navigator.geolocation
  ? navigator.geolocation.getCurrentPosition(p => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }), rej,
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 })
  : rej(new Error('no geolocation')));

// איפה אני? ask=true מבקש הרשאת מיקום; אחרת בודק רק אם כבר אושרה
async function whereAmI(ask) {
  const list = (await branches()).filter(b => b.lat != null);
  if (!list.length) return { needed: false };
  if (!ask) {
    try { if ((await navigator.permissions.query({ name: 'geolocation' })).state !== 'granted') return {}; } catch { return {}; }
  }
  let pos;
  try { pos = await getPos(); }
  catch { return { needed: true, err: 'כדי להיכנס למשמרת צריך לאשר גישה למיקום בהגדרות הדפדפן' }; }
  const near = list.map(b => ({ ...b, dist: distM(pos, b) })).sort((a, b) => a.dist - b.dist)[0];
  return near.dist <= near.radius_m ? { pos, branch: near, needed: true } : { pos, far: near, needed: true };
}

async function branchesCard(view) {
  const list = await branches(true);
  view.insertAdjacentHTML('beforeend', `<section class="card" id="branches"><h2>סניפים</h2>
    <p class="muted" style="margin:0">עמדו בתוך הסניף ולחצו "שמירת המיקום". מרגע שנשמר מיקום, עובדים יכולים להיכנס למשמרת רק מתוך החנות.</p>
    <div class="list">${list.map(b => `<div class="item" style="cursor:default;flex-wrap:wrap">
      <span class="who"><b>${esc(b.name)}</b><span>${b.lat != null ? '✓ מיקום נשמר' : 'עוד לא נשמר מיקום'}</span></span>
      <label for="rad-${b.id}" class="check" style="font-weight:400">טווח <input id="rad-${b.id}" type="number" min="30" max="2000" step="10" value="${b.radius_m}" style="width:80px"> מ׳</label>
      <button class="btn sun" data-here="${b.id}">📍 אני בסניף – שמירת המיקום</button></div>`).join('')}</div></section>`);
  const box = view.querySelector('#branches');
  box.querySelectorAll('input[type=number]').forEach(i => i.onchange = async () => {
    const v = Math.max(30, Math.min(2000, +i.value || 150));
    const { error } = await sb.from('branches').update({ radius_m: v }).eq('id', i.id.slice(4));
    toast(error ? 'השמירה נכשלה' : 'הטווח נשמר'); branches(true);
  });
  box.querySelectorAll('[data-here]').forEach(b => b.onclick = async () => {
    b.disabled = true; b.textContent = 'מאתר מיקום…';
    try {
      const p = await getPos();
      const { error } = await sb.from('branches').update({ lat: p.lat, lng: p.lng }).eq('id', b.dataset.here);
      if (error) throw error;
      toast(`המיקום נשמר (דיוק ${Math.round(p.acc)} מ׳)`);
    } catch { toast('לא הצלחנו לאתר מיקום. אשרו גישה למיקום ונסו שוב.'); }
    box.remove(); branchesCard(view);
  });
}

// ---------- התראות פוש ----------
const b64ToBytes = s => { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(b, c => c.charCodeAt(0)); };
async function subscribePush() {
  const reg = await navigator.serviceWorker.ready;
  const { data: key } = await sb.rpc('vapid_public_key');
  if (!key) throw new Error('no key');
  const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
  const j = sub.toJSON();
  const { error } = await sb.from('push_subscriptions').upsert({ endpoint: j.endpoint, user_id: me.id, p256dh: j.keys.p256dh, auth: j.keys.auth });
  if (error) throw error;
}
function pushCard(after) {
  if (!after) return;
  after.insertAdjacentHTML('afterend', `<section class="card" id="pushcard"><div class="row"><div><h2>🔔 תזכורות משמרת</h2>
    <span class="muted" id="pushstate">בודק…</span></div><button class="btn sun" id="pushon" hidden>הפעלה</button></div></section>`);
  const state = document.getElementById('pushstate'), btn = document.getElementById('pushon');
  const set = (text, showBtn, label = 'הפעלה') => { state.textContent = text; btn.hidden = !showBtn; btn.textContent = label; btn.disabled = false; };
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (!supported) return set(isIOS() && !isStandalone()
    ? 'באייפון צריך קודם להתקין את האפליקציה למסך הבית (שיתוף ⬆️ ← הוסף למסך הבית), ולפתוח אותה משם.'
    : 'הדפדפן הזה לא תומך בהתראות. נסו בכרום או ב-Safari מעודכן.', false);
  const enable = async () => {
    btn.disabled = true; state.textContent = 'מפעיל…';
    try {
      if (Notification.permission !== 'granted' && await Notification.requestPermission() !== 'granted')
        return set('ההתראות חסומות. אפשרו התראות לאתר בהגדרות הדפדפן או הטלפון, ואז לחצו שוב.', true, 'ניסיון נוסף');
      await subscribePush();
      set('✓ פעיל במכשיר הזה. תקבלו התראה כשהמשמרת מתחילה וכשהיא נגמרת.', false);
    } catch (e) { set('ההפעלה נכשלה: ' + (e?.message || 'שגיאה') + '. נסו שוב.', true, 'ניסיון נוסף'); }
  };
  btn.onclick = enable;
  if (Notification.permission === 'granted') enable();
  else if (Notification.permission === 'denied') set('ההתראות חסומות. אפשרו התראות לאתר בהגדרות הדפדפן או הטלפון, ואז לחצו כאן.', true, 'ניסיון נוסף');
  else set('קבלו התראה כשהמשמרת מתחילה וכשהיא נגמרת', true);
}

// בכניסה: אם ההתראות עוד לא הופעלו במכשיר, מבקשים מהעובד להפעיל (נדרשת לחיצה אחת שלו)
function pushOnboarding() {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  try { if (sessionStorage.getItem('push-asked')) return; sessionStorage.setItem('push-asked', '1'); } catch {}
  if (supported && Notification.permission === 'granted') return subscribePush().catch(() => {});
  if (supported && Notification.permission === 'denied') return;
  const needInstall = !supported && isIOS() && !isStandalone();
  if (!supported && !needInstall) return;
  const d = openDialog(`<div class="card" style="text-align:center">
    <div style="font-size:2.6rem">🔔</div>
    <h2>תזכורות משמרת</h2>
    <p style="margin:0">${needInstall
      ? 'כדי לקבל תזכורת כשהמשמרת מתחילה וכשהיא נגמרת, צריך להתקין את האפליקציה: לחצו על שיתוף ⬆️ ובחרו "הוסף למסך הבית", ופתחו אותה משם.'
      : 'קבלו התראה כשהמשמרת שלכם מתחילה וכשהיא נגמרת, וגם הודעות מהמנהל.'}</p>
    <p class="err" id="perr"></p>
    ${needInstall ? '<button class="btn block" data-close>הבנתי</button>' : '<button class="btn sun block" id="pyes">הפעלת תזכורות</button><button class="ghost" data-close>לא עכשיו</button>'}
  </div>`);
  const yes = d.querySelector('#pyes');
  if (yes) yes.onclick = async () => {
    yes.disabled = true;
    try {
      if (await Notification.requestPermission() !== 'granted') throw new Error('ההתראות לא אושרו. אפשר להפעיל אחר כך דרך 🔔 למעלה.');
      await subscribePush();
      d.close(); toast('התזכורות הופעלו 🔔');
      document.getElementById('pushcard')?.remove();
    } catch (e) { d.querySelector('#perr').textContent = e.message || 'ההפעלה נכשלה'; yes.disabled = false; }
  };
}

// ================= שלב 5: דוחות =================
let rep = { mode: 'week', anchor: null, tab: 'staff' };
const monthStartOf = d => d.slice(0, 8) + '01';
const addMonths = (d, n) => { const x = new Date(d.slice(0, 8) + '01T12:00:00Z'); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); };
const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const isLateTask = t => t.due_at && (t.status === 'done' ? new Date(t.done_at) > new Date(t.due_at) : new Date(t.due_at) < new Date());
const ilMidnight = d => new Date(new Date(d + 'T00:00:00Z').getTime() - 3 * 3600e3); // בערך חצות בישראל, מספיק לסינון

function periodOf() {
  if (rep.mode === 'week') { const from = rep.anchor; return { from, to: addDays(from, 6), label: `${dayLabel(from)} – ${dayLabel(addDays(from, 6))}` }; }
  const from = rep.anchor, to = addDays(addMonths(from, 1), -1);
  return { from, to, label: `${MONTHS[+from.slice(5, 7) - 1]} ${from.slice(0, 4)}` };
}

const repHead = (P, extra) => `<section class="card">
    <div class="seg"><button class="${rep.tab === 'staff' ? 'on' : ''}" data-rtab="staff">צוות ומשימות</button><button class="${rep.tab === 'ship' ? 'on' : ''}" data-rtab="ship">משלוחים</button></div>
    <div class="seg"><button class="${rep.mode === 'week' ? 'on' : ''}" data-mode="week">שבועי</button><button class="${rep.mode === 'month' ? 'on' : ''}" data-mode="month">חודשי</button></div>
    <div class="row"><button class="ghost" id="rprev" aria-label="תקופה קודמת">→</button><h2>${P.label}</h2><button class="ghost" id="rnext" aria-label="תקופה הבאה">←</button></div>
    ${extra}</section>`;
function bindRepHead(view) {
  view.querySelectorAll('[data-rtab]').forEach(b => b.onclick = () => { rep.tab = b.dataset.rtab; viewReports(view); });
  view.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => {
    rep.mode = b.dataset.mode; rep.anchor = rep.mode === 'week' ? weekStartOf(todayIL()) : monthStartOf(todayIL()); viewReports(view);
  });
  const step = n => { rep.anchor = rep.mode === 'week' ? addDays(rep.anchor, 7 * n) : addMonths(rep.anchor, n); viewReports(view); };
  view.querySelector('#rprev').onclick = () => step(-1);
  view.querySelector('#rnext').onclick = () => step(1);
}
async function viewReports(view) {
  rep.anchor ||= weekStartOf(todayIL());
  const P = periodOf();
  if (rep.tab === 'ship') return viewShipReport(view, P);
  view.innerHTML = '<section class="card"><p class="muted">מכין דוח…</p></section>';
  const fromTs = ilMidnight(P.from).toISOString(), toTs = ilMidnight(addDays(P.to, 1)).toISOString();
  const [map, { data: tasks }, { data: att }, { data: reps }] = await Promise.all([
    names(),
    sb.from('tasks').select('id, title, task_date, status, due_at, done_at, done_by, assignee_id').gte('task_date', P.from).lte('task_date', P.to),
    sb.from('attendance').select('user_id, clock_in, clock_out, branch_id').gte('clock_in', fromTs).lt('clock_in', toTs),
    sb.from('reports').select('kind, created_by, status').gte('created_at', fromTs).lt('created_at', toTs),
  ]);
  if (currentRoute() !== 'reports' || rep.tab !== 'staff') return;
  const T = tasks || [], A = att || [], R = reps || [];
  const done = T.filter(t => t.status === 'done'), late = T.filter(isLateTask);
  const pct = T.length ? Math.round(done.length / T.length * 100) : 0;
  const hours = A.reduce((t, a) => t + ((a.clock_out ? new Date(a.clock_out) : new Date()) - new Date(a.clock_in)) / 3600e3, 0);
  const days = []; for (let d = P.from; d <= P.to; d = addDays(d, 1)) days.push(d);
  const byDay = days.map(d => { const ts = T.filter(t => t.task_date === d); return { d, n: ts.length, done: ts.filter(t => t.status === 'done').length }; });
  const people = Object.values(map).filter(p => p.active || A.some(a => a.user_id === p.id) || done.some(t => t.done_by === p.id));
  const rows = people.map(p => {
    const mine = A.filter(a => a.user_id === p.id), dn = done.filter(t => t.done_by === p.id);
    return { p, hrs: mine.reduce((t, a) => t + ((a.clock_out ? new Date(a.clock_out) : new Date()) - new Date(a.clock_in)) / 3600e3, 0),
      shifts: mine.length, done: dn.length, late: dn.filter(isLateTask).length, reps: R.filter(r => r.created_by === p.id).length };
  }).sort((a, b) => b.hrs - a.hrs);
  const kinds = Object.entries(KINDS).map(([k, [i, l]]) => ({ i, l, n: R.filter(r => r.kind === k).length }));
  const maxDay = Math.max(1, ...byDay.map(x => x.n));

  view.innerHTML = `
  ${repHead(P, `<button class="btn sun" id="csv">⬇️ ייצוא שעות לאקסל</button>
    <button class="btn ghost" id="attprint">🖨️ דף נוכחות להדפסה / PDF</button>`)}
  <section class="kpis kpis4">
    <div class="kpi"><b>${pct}%</b><span>ביצוע משימות (${done.length}/${T.length})</span></div>
    <div class="kpi"><b class="${late.length ? 't-bad' : ''}">${late.length}</b><span>משימות באיחור</span></div>
    <div class="kpi"><b>${fmtH(hours)}</b><span>שעות עבודה (${A.length} משמרות)</span></div>
    <div class="kpi"><b>${R.length}</b><span>דיווחים מהחנות</span></div>
  </section>
  <section class="card"><h2>ביצוע משימות לפי יום</h2>
    <div class="bars" style="--cols:${days.length}">${byDay.map(x => `<div class="bar-col" title="${dayLabel(x.d)}: ${x.done}/${x.n}">
      <div class="bar-track"><i class="b-all" style="height:${x.n / maxDay * 100}%"></i><i class="b-done" style="height:${x.done / maxDay * 100}%"></i></div>
      <small>${rep.mode === 'week' ? WEEKDAYS[dowOf(x.d)] : (+x.d.slice(8) % 5 === 1 ? +x.d.slice(8) : '')}</small></div>`).join('')}</div>
    <div class="legend"><span><i class="b-done"></i>בוצעו</span><span><i class="b-all"></i>סה״כ משימות</span></div></section>
  <section class="card"><h2>לפי עובד</h2><div class="tablewrap"><table class="grid7">
    <thead><tr><th>עובד</th><th>שעות</th><th>משמרות</th><th>משימות שביצע</th><th>מהן באיחור</th><th>דיווחים</th></tr></thead>
    <tbody>${rows.map(r => `<tr><td><button class="linkbtn" data-hist="${r.p.id}">${esc(r.p.full_name)}</button></td><td>${fmtH(r.hrs)}</td><td>${r.shifts}</td>
      <td>${r.done}</td><td class="${r.late ? 't-bad' : ''}">${r.late}</td><td>${r.reps}</td></tr>`).join('')}</tbody></table></div>
    <p class="muted" style="margin:0;font-size:.85rem">לחצו על שם עובד כדי לראות היסטוריית ביצועים.</p></section>
  <section class="card"><h2>דיווחים מהחנות</h2><div class="kinds">${kinds.map(k => `<div class="kind" style="cursor:default"><span>${k.i}</span>${k.l}<b style="margin-inline-start:auto">${k.n}</b></div>`).join('')}</div></section>
  ${late.length ? `<section class="card"><h2>משימות באיחור</h2><div class="list">${late.slice(0, 10).map(t => `<div class="item" style="cursor:default">
      <span class="who"><b>${esc(t.title)}</b><span>${dayLabel(t.task_date)} · יעד ${hm(t.due_at)} · ${t.status === 'done' ? 'בוצע ' + hm(t.done_at) + ' ע״י ' + esc(nameOf(map, t.done_by)) : 'לא בוצע'}</span></span></div>`).join('')}</div>${late.length > 10 ? `<p class="muted" style="margin:0">ועוד ${late.length - 10}…</p>` : ''}</section>` : ''}
  <section class="card" id="bkcard"><h2>💾 גיבויים</h2><p class="muted" style="margin:0">טוען…</p></section>`;
  renderBackups(view.querySelector('#bkcard'));

  bindRepHead(view);
  view.querySelector('#csv').onclick = () => exportHours(P, A, map, rows);
  view.querySelector('#attprint').onclick = () => attendancePick(P, A, map, rows);
  view.querySelectorAll('[data-hist]').forEach(b => b.onclick = () => historyDialog(map[b.dataset.hist]));
}

// ---------- דוח משלוחים ----------
// מביא את כל השורות גם מעל 1,000 (מגבלת השרת לבקשה)
async function allRows(make) {
  const out = [];
  for (let i = 0; ; i += 1000) { const { data, error } = await make().order('id').range(i, i + 999); if (error) throw error; out.push(...data); if (data.length < 1000) return out; }
}
async function viewShipReport(view, P) {
  view.innerHTML = repHead(P, '') + '<section class="card"><div class="skel"></div><div class="skel short"></div></section>'; bindRepHead(view);
  // חלון רחב ביום לכל צד, והסינון המדויק לפי התאריך בישראל
  const a = addDays(P.from, -1) + 'T00:00:00Z', b = addDays(P.to, 2) + 'T00:00:00Z', key = P.from + P.to, rng = c => `and(${c}.gte.${a},${c}.lt.${b})`;
  const inP = ts => { if (!ts) return false; const d = todayIL(new Date(ts)); return d >= P.from && d <= P.to; };
  let raw, jobs, ev, openS, tasks, map, br;
  try {
    [raw, jobs, ev, openS, tasks, map, br] = await Promise.all([
      allRows(() => sb.from('shipments').select('id,branch_id,created_by,created_at,claimed_by,claimed_at,done_by,done_at,status,external,customer_name,city,packages,delivery_date,invoice_no,cash_due,correction_of').or(`${rng('created_at')},${rng('done_at')}`)),
      allRows(() => sb.from('delivery_jobs').select('id,shipment_id,courier_id,status,customer_name,city,packages,ready_at,delivered_at,delivery_date,cash_collected').or(`${rng('ready_at')},${rng('delivered_at')},and(delivery_date.gte.${P.from},delivery_date.lte.${P.to})`)),
      allRows(() => sb.from('delivery_events').select('id,job_id,reason,note,server_at,actor').eq('event_type', 'failed').gte('server_at', a).lt('server_at', b)),
      allRows(() => sb.from('shipments').select('id,created_at,status,customer_name,branch_id').eq('held', false).in('status', ['pending', 'preparing'])),
      allRows(() => sb.from('shipment_tasks').select('id,shipment_id,body').is('done_at', null)),
      names(), branches()]);
  } catch (e) { if (view.isConnected) view.querySelector('.skel').parentElement.innerHTML = '<p class="err">לא הצלחנו לטעון את הדוח. נסו שוב.</p>'; return; }
  if (currentRoute() !== 'reports' || rep.tab !== 'ship' || !view.isConnected || key !== periodOf().from + periodOf().to) return;

  const mins = (x, y) => (new Date(y) - new Date(x)) / 60000, avg = L => L.length ? L.reduce((t, x) => t + x, 0) / L.length : null;
  const med = L => { if (!L.length) return null; const z = [...L].sort((x, y) => x - y), m = z.length >> 1; return z.length % 2 ? z[m] : (z[m - 1] + z[m]) / 2; };
  const dur = v => v == null ? '–' : v >= 2880 ? fmtH(v / 1440) + ' ימים' : fmtDur(v), group = (L, k) => { const o = new Map(); for (const x of L) { const g = k(x); o.has(g) ? o.get(g).push(x) : o.set(g, [x]); } return [...o].sort((x, y) => y[1].length - x[1].length); };
  const SH = raw.filter(s => !s.correction_of), sent = SH.filter(s => inP(s.created_at)), prep = SH.filter(s => s.status === 'ready' && inP(s.done_at));
  const deliv = jobs.filter(j => j.status === 'delivered' && inP(j.delivered_at)), jobById = Object.fromEntries(jobs.map(j => [j.id, j]));
  const fails = ev.filter(e => inP(e.server_at)).sort((x, y) => y.server_at.localeCompare(x.server_at));
  const missing = [...new Set(fails.map(f => f.job_id))].filter(id => !jobById[id]);
  if (missing.length) for (const j of (await sb.from('delivery_jobs').select('id,shipment_id,courier_id,status,customer_name,city').in('id', missing)).data || []) jobById[j.id] = j;
  if (currentRoute() !== 'reports' || rep.tab !== 'ship' || !view.isConnected) return;
  const lateJ = jobs.filter(j => j.delivery_date >= P.from && j.delivery_date <= P.to && (jobLate(j) || (j.status === 'delivered' && todayIL(new Date(j.delivered_at)) > j.delivery_date)));
  const total = prep.map(s => mins(s.created_at, s.done_at)), toCust = deliv.filter(j => j.ready_at).map(j => mins(j.ready_at, j.delivered_at)), pk = L => L.reduce((t, x) => t + (x.packages || 0), 0);
  const waiting = openS.filter(s => mins(s.created_at, new Date()) > 120).sort((x, y) => x.created_at.localeCompare(y.created_at));
  const taskOf = group(tasks, t => t.shipment_id), ext = sent.filter(s => s.external).length;
  const bn = id => br.find(x => x.id === id)?.name || 'בלי סניף', nm = id => id ? nameOf(map, id) : '–', cust = s => esc(s?.customer_name || 'משלוח בלי שם');
  const table = (heads, rows) => `<div class="tablewrap"><table class="grid7 whours"><thead><tr>${heads.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const none = t => `<p class="muted" style="margin:0">${t}</p>`;
  const bars = (vals, labels, title) => { const mx = Math.max(1, ...vals); return `<div class="bars nbars" style="--cols:${vals.length}" role="img" aria-label="${title}: ${vals.map((v, i) => labels[i] + ' ' + v).join(', ')}">${vals.map((v, i) => `<div class="bar-col"><div class="bar-track">${v ? `<b style="bottom:${v / mx * 82}%">${v}</b><i class="b-done" style="height:${v / mx * 82}%"></i>` : ''}</div><small>${labels[i]}</small></div>`).join('')}</div>`; };
  const hourOf = ts => +new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', timeZone: 'Asia/Jerusalem' }).slice(0, 2), hrs = sent.map(s => hourOf(s.created_at));
  const h0 = Math.min(8, ...hrs), h1 = Math.max(19, ...hrs), H = [...Array(h1 - h0 + 1)].map((_, i) => h0 + i);
  const cour = [...new Set([...deliv.map(j => j.courier_id), ...fails.map(f => jobById[f.job_id]?.courier_id)])].filter(Boolean).map(id => {
    const d = deliv.filter(j => j.courier_id === id), okIds = new Set(d.map(j => j.id)), f = new Set(fails.filter(x => jobById[x.job_id]?.courier_id === id && !okIds.has(x.job_id)).map(x => x.job_id)).size;
    return { id, d, f, t: avg(d.filter(j => j.ready_at).map(j => mins(j.ready_at, j.delivered_at))) }; }).sort((x, y) => y.d.length - x.d.length);
  const reasons = group(fails, f => f.reason || 'בלי סיבה');
  const item = (t, sub, act, id) => `<button class="item" ${act}="${id}"><span class="who"><b>${t}</b><span>${sub}</span></span><span aria-hidden="true">←</span></button>`;
  const more = (L, n) => L.length > n ? `<p class="muted" style="margin:0">ועוד ${L.length - n}…</p>` : '';

  view.innerHTML = `${repHead(P, '<button class="btn sun" id="shcsv">ייצוא משלוחים לאקסל</button>')}
  <section class="kpis">
    <div class="kpi"><b>${sent.length}</b><span>נשלחו למחסן</span></div><div class="kpi"><b>${prep.length}</b><span>הוכנו${pk(prep) ? ` · ${pk(prep)} חבילות` : ''}</span></div><div class="kpi"><b>${deliv.length}</b><span>נמסרו${pk(deliv) ? ` · ${pk(deliv)} חבילות` : ''}</span></div></section>
  <section class="kpis kpis4">
    <div class="kpi"><b class="kt">${dur(avg(total))}</b><span>ממוצע משליחה עד "הוכן"${total.length ? ` · אמצעי: ${dur(med(total))}` : ''}</span></div>
    <div class="kpi"><b class="kt">${dur(avg(toCust))}</b><span>ממוצע מ"הוכן" עד "נמסר"</span></div>
    <div class="kpi"><b class="${lateJ.length ? 't-bad' : ''}">${lateJ.length}</b><span>באיחור (לפי יום האספקה)</span></div>
    <div class="kpi"><b class="${fails.length ? 't-bad' : ''}">${fails.length}</b><span>דיווחי "לא נמסר"</span></div></section>
  <p class="muted" style="margin:0;font-size:.85rem">הזמנים כוללים לילות וימים סגורים. "אמצעי" = חצי מהמשלוחים היו מהירים ממנו, ולכן הוא פחות מושפע ממשלוח חריג. רשומות תיקון לא נספרות.</p>
  <section class="card"><h2>דורש טיפול עכשיו</h2><div class="list">
    ${waiting.slice(0, 8).map(s => item(cust(s), `${s.status === 'pending' ? 'ממתין להכנה' : 'בהכנה'} כבר ${dur(mins(s.created_at, new Date()))} · ${esc(bn(s.branch_id))}`, 'data-rs', s.id)).join('')}${more(waiting, 8)}
    ${taskOf.slice(0, 8).map(([id, L]) => item(L.length === 1 ? 'הערה שלא סומנה' : `${L.length} הערות שלא סומנו`, esc(L.map(t => t.body).join(' · ')), 'data-rs', id)).join('')}${more(taskOf, 8)}
    ${waiting.length || taskOf.length ? '' : '<p class="att ok">✓ אין משלוחים שממתינים מעל שעתיים ואין הערות פתוחות</p>'}</div></section>
  <section class="card"><h2>מתי נשלחים משלוחים</h2>${sent.length ? `<h3 class="grp">לפי יום</h3>${bars(WEEKDAYS.map((_, i) => sent.filter(s => dowOf(todayIL(new Date(s.created_at))) === i).length), WEEKDAYS, 'לפי יום')}
    <h3 class="grp">לפי שעה</h3>${bars(H.map(h => hrs.filter(x => x === h).length), H, 'לפי שעה')}` : none('לא נשלחו משלוחים בתקופה הזו')}</section>
  <section class="card"><h2>לפי סניף</h2>${sent.length ? table(['סניף', 'נשלחו', 'רגילים', 'חיצוניים'], group(sent, s => s.branch_id).map(([id, L]) => [esc(bn(id)), L.length, L.filter(s => !s.external).length, L.filter(s => s.external).length])) + `<p class="muted" style="margin:0">סה״כ: ${sent.length - ext} רגילים · ${ext} חיצוניים</p>` : none('אין נתונים')}</section>
  <section class="card"><h2>מי שלח</h2>${sent.length ? table(['עובד', 'משלוחים'], group(sent, s => s.created_by).map(([id, L]) => [esc(nm(id)), L.length])) : none('אין נתונים')}</section>
  <section class="card"><h2>מי הכין במחסן</h2>${prep.length ? table(['עובד', 'הוכנו', 'זמן הכנה ממוצע'], group(prep, s => s.done_by).map(([id, L]) => [esc(nm(id)), L.length, dur(avg(L.filter(s => s.claimed_at).map(s => mins(s.claimed_at, s.done_at))))])) + none('זמן הכנה = מ"אני מכין" ועד "הוכן". אם לוחצים על שניהם יחד בסוף, הוא יוצא קצר מדי.') : none('אין נתונים')}</section>
  <section class="card"><h2>שליחים</h2>${cour.length ? table(['שליח', 'נמסרו', 'חבילות', 'זמן ממוצע', 'הצלחה'], cour.map(c => [esc(nm(c.id)), c.d.length, pk(c.d), dur(c.t), Math.round(c.d.length / (c.d.length + c.f) * 100) + '%'])) + none('לפי תאריך המסירה בפועל, בסיס להתחשבנות עם השליח.') : none('השליחים לא סימנו מסירות בתקופה הזו')}</section>
  <section class="card"><h2>לא נמסרו</h2>${fails.length ? `<p style="margin:0">${reasons.map(([r, L]) => `${esc(r)}: <b>${L.length}</b>`).join(' · ')}</p><div class="list">${fails.slice(0, 10).map(f => { const j = jobById[f.job_id]; return item(cust(j), `${esc(f.reason || 'בלי סיבה')}${f.note ? ' – ' + esc(f.note) : ''} · ${esc(nm(j?.courier_id))} · ${fmtTime(f.server_at)}${j?.status === 'delivered' ? ' · נמסר אחר כך' : ''}`, 'data-rj', f.job_id); }).join('')}</div>${more(fails, 10)}` : none('אין דיווחי "לא נמסר" בתקופה הזו')}</section>
  ${lateJ.length ? `<section class="card"><h2>באיחור</h2><div class="list">${lateJ.slice(0, 10).map(j => item(cust(j), `אספקה ${dayLabel(j.delivery_date)} · ${j.status === 'delivered' ? 'נמסר ' + fmtTime(j.delivered_at) : 'עוד לא נמסר'} · ${esc(nm(j.courier_id))}`, 'data-rj', j.id)).join('')}</div>${more(lateJ, 10)}</section>` : ''}`;
  bindRepHead(view);
  view.querySelectorAll('[data-rs]').forEach(x => x.onclick = () => openShip(+x.dataset.rs));
  view.querySelectorAll('[data-rj]').forEach(x => x.onclick = () => openJob(+x.dataset.rj));
  view.querySelector('#shcsv').onclick = () => {
    const jobOf = Object.fromEntries(jobs.map(j => [j.shipment_id, j])), JS = { ready: 'מוכן, לא נמסר', delivered: 'נמסר', failed: 'לא נמסר', cancelled: 'בוטל' }, L = SH.filter(s => inP(s.created_at) || inP(s.done_at)).sort((x, y) => x.created_at.localeCompare(y.created_at));
    // = + - @ בתחילת תא: אקסל היה מריץ אותם כנוסחה
    const q = v => { v = String(v ?? ''); return `"${(/^[=+\-@]/.test(v) ? "'" + v : v).replace(/"/g, '""')}"`; }, t = x => x ? new Date(x).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '') : '';
    if (!L.length) return toast('אין משלוחים בתקופה הזו');
    saveCsv([['לקוח', 'יישוב', 'חשבונית', 'סניף', 'סוג', 'סטטוס הכנה', 'נשלח', 'מי שלח', 'הוכן', 'מי הכין', 'חבילות', 'יום אספקה', 'שליח', 'מסירה', 'נמסר בתאריך', 'לגבות', 'נגבה'], ...L.map(s => { const j = jobOf[s.id];
      return [s.customer_name, s.city, s.invoice_no, bn(s.branch_id), s.external ? 'חיצוני' : 'רגיל', { pending: 'ממתין', preparing: 'בהכנה', ready: 'הוכן' }[s.status], t(s.created_at), nm(s.created_by), t(s.done_at), s.done_by ? nm(s.done_by) : '', s.packages, s.delivery_date, j?.courier_id ? nm(j.courier_id) : '', s.external ? '' : j ? JS[j.status] || 'בדרך' : '', t(j?.delivered_at), s.cash_due, j?.cash_collected]; })].map(r => r.map(q).join(',')), `משלוחים ${P.label}`);
  };
}

// גיבוי אוטומטי כל שבת בלילה (8 אחרונים נשמרים). מנהל יכול להוריד או לגבות עכשיו.
async function renderBackups(card) {
  const { data: files } = await sb.storage.from('backups').list('', { sortBy: { column: 'name', order: 'desc' }, limit: 8 });
  if (!document.body.contains(card)) return;
  const list = (files || []).filter(f => f.name.startsWith('backup-'));
  const when = f => fmtTime(f.created_at || f.updated_at);
  card.innerHTML = `<h2>💾 גיבויים</h2>
    <p class="muted" style="margin:0">כל הנתונים נשמרים אוטומטית כל שבת בלילה. נשמרים 8 הגיבויים האחרונים.</p>
    <div class="list">${list.length ? list.map(f => `<div class="item" style="cursor:default"><span class="who"><b>${when(f)}</b>
      <span>${Math.round((f.metadata?.size || 0) / 1024)} KB</span></span><button type="button" class="ghost" data-bk="${esc(f.name)}">⬇️ הורדה</button></div>`).join('')
      : '<p class="muted">עוד אין גיבויים</p>'}</div>
    <button type="button" class="btn" id="bknow">גיבוי עכשיו</button>`;
  card.onclick = async e => {
    const b = e.target.closest('[data-bk]');
    if (b) { const { data } = await sb.storage.from('backups').createSignedUrl(b.dataset.bk, 300, { download: true });
      if (data?.signedUrl) location.href = data.signedUrl; else toast('ההורדה נכשלה'); }
    if (e.target.id === 'bknow') { e.target.disabled = true; e.target.textContent = 'מגבה…';
      const { data, error } = await sb.functions.invoke('backup', { body: {} });
      toast(error || !data?.ok ? 'הגיבוי נכשל' : 'הגיבוי נשמר ✓'); renderBackups(card); }
  };
}

// היסטוריית ביצועים: 8 השבועות האחרונים
async function historyDialog(p) {
  const weeks = [...Array(8)].map((_, i) => addDays(weekStartOf(todayIL()), -7 * (7 - i)));
  const from = weeks[0], fromTs = ilMidnight(from).toISOString();
  const d = openDialog(`<div class="card"><div class="row"><h2>${esc(p.full_name)}</h2><button type="button" class="ghost" data-close>סגירה</button></div><div class="skel"></div><div class="skel short"></div></div>`);
  const [{ data: att }, { data: done }, { data: reps }] = await Promise.all([
    sb.from('attendance').select('clock_in, clock_out').eq('user_id', p.id).gte('clock_in', fromTs),
    sb.from('tasks').select('task_date, due_at, done_at, status').eq('done_by', p.id).gte('task_date', from),
    sb.from('reports').select('created_at').eq('created_by', p.id).gte('created_at', fromTs),
  ]);
  const W = weeks.map(w => {
    const end = addDays(w, 7), inW = ts => { const x = todayIL(new Date(ts)); return x >= w && x < end; };
    const a = (att || []).filter(x => inW(x.clock_in)), t = (done || []).filter(x => x.task_date >= w && x.task_date < end);
    return { w, hrs: a.reduce((s, x) => s + ((x.clock_out ? new Date(x.clock_out) : new Date()) - new Date(x.clock_in)) / 3600e3, 0),
      done: t.length, late: t.filter(isLateTask).length, reps: (reps || []).filter(x => inW(x.created_at)).length };
  });
  const maxH = Math.max(1, ...W.map(x => x.hrs)), maxT = Math.max(1, ...W.map(x => x.done));
  const card = d.querySelector('.card');
  card.innerHTML = `<div class="row"><h2>${esc(p.full_name)}</h2><button type="button" class="ghost" data-close>סגירה</button></div>
    <p class="muted" style="margin:0">8 השבועות האחרונים</p>
    <div class="tablewrap"><table class="grid7 hist"><thead><tr><th>שבוע</th><th>שעות</th><th>משימות</th><th>באיחור</th><th>דיווחים</th></tr></thead>
    <tbody>${W.slice().reverse().map(x => `<tr><td>${dayLabel(x.w)}</td>
      <td><span class="hbar"><i style="width:${x.hrs / maxH * 100}%"></i></span>${fmtH(x.hrs)}</td>
      <td><span class="hbar"><i style="width:${x.done / maxT * 100}%"></i></span>${x.done}</td>
      <td class="${x.late ? 't-bad' : ''}">${x.late}</td><td>${x.reps}</td></tr>`).join('')}</tbody></table></div>`;
  card.querySelector('[data-close]').onclick = () => d.close();
}

// ---------- דף נוכחות להדפסה (עמוד לכל עובד) ----------
function attendancePick(P, A, map, rows) {
  const ppl = rows.filter(r => r.shifts).map(r => r.p);
  if (!ppl.length) return toast('אין משמרות בתקופה הזו');
  const d = openDialog(`<div class="card"><div class="row"><h2>🖨️ דף נוכחות</h2><button type="button" class="ghost" data-close>סגירה</button></div>
    <p class="muted" style="margin:0">${P.label} · עמוד לכל עובד</p>
    <button type="button" class="btn sun block" data-ap="all">כל העובדים (${ppl.length})</button>
    ${ppl.map(p => `<button type="button" class="btn ghost block" data-ap="${p.id}">${esc(p.full_name)}</button>`).join('')}</div>`);
  d.querySelectorAll('[data-ap]').forEach(b => b.onclick = async () => {
    const who = b.dataset.ap === 'all' ? ppl : ppl.filter(p => p.id === b.dataset.ap);
    d.close(); printAttendance(P, A, who, branchCache || []);
  });
}
function printAttendance(P, A, ppl, br) {
  const days = []; for (let x = P.from; x <= P.to; x = addDays(x, 1)) days.push(x);
  const dlabel = x => `${+x.slice(8)}.${+x.slice(5, 7)}`;
  const hrs = a => a.clock_out ? (new Date(a.clock_out) - new Date(a.clock_in)) / 3600e3 : 0;
  const page = p => {
    const mine = A.filter(a => a.user_id === p.id).sort((a, b) => a.clock_in.localeCompare(b.clock_in));
    const cnt = {}; mine.forEach(a => cnt[a.branch_id] = (cnt[a.branch_id] || 0) + 1);
    const bnames = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]).map(id => br.find(b => b.id === +id)?.name).filter(Boolean);
    const total = mine.reduce((t, a) => t + hrs(a), 0);
    const body = days.map(x => {
      const s = mine.filter(a => todayIL(new Date(a.clock_in)) === x), t = s.reduce((n, a) => n + hrs(a), 0);
      const io = i => s[i] ? `<td>${hm(s[i].clock_in)}</td><td>${s[i].clock_out ? hm(s[i].clock_out) : '—'}</td>` : '<td></td><td></td>';
      const extra = s.slice(2).map(a => a.clock_out ? `משמרת נוספת ${hm(a.clock_in)}–${hm(a.clock_out)}` : `כניסה ${hm(a.clock_in)}`).join(', ');
      const note = [extra, s.some(a => !a.clock_out) ? 'לא נרשמה יציאה' : ''].filter(Boolean).join(' · ');
      return `<tr class="${s.length ? '' : 'off'}"><td>${dlabel(x)}</td><td>${WEEKDAYS[dowOf(x)]}</td>${io(0)}${io(1)}<td class="num">${t ? t.toFixed(2) : ''}</td><td>${esc(note)}</td></tr>`;
    }).join('');
    return `<section class="sheet"><h1>דוח נוכחות – ${P.label}</h1>
      <div class="fields"><span>חברה: <b>פידבק – ממלכת החיות</b></span><span>סניף: <b>${esc(bnames.join(', ') || '—')}</b></span>
        <span>שם עובד: <b>${esc(p.full_name)}</b></span><span>ת.ז.: ________________</span></div>
      <table class="att"><thead><tr><th>תאריך</th><th>יום</th><th>כניסה</th><th>יציאה</th><th>כניסה</th><th>יציאה</th><th>סה״כ שעות</th><th>הערה</th></tr></thead>
      <tbody>${body}</tbody><tfoot><tr><td colspan="6">סה״כ: ${mine.length} משמרות</td><td class="num">${total.toFixed(2)}</td><td></td></tr></tfoot></table>
      <div class="sign"><span>חתימת העובד: __________</span><span>תאריך הגשה: __________</span></div>
      <div class="sign"><span>אישור מנהל: __________</span><span>תאריך אישור: __________</span></div></section>`;
  };
  printHtml(ppl.map(page).join(''), `נוכחות ${P.label}`);
}

// ---------- ייצוא שעות לאקסל (CSV עם עברית) ----------
async function exportHours(P, A, map, rows) {
  const br = await branches();
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const dt = ts => new Date(ts).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' });
  const lines = [['עובד', 'תאריך', 'כניסה', 'יציאה', 'סניף', 'שעות'].map(q).join(',')];
  [...A].sort((a, b) => nameOf(map, a.user_id).localeCompare(nameOf(map, b.user_id), 'he') || a.clock_in.localeCompare(b.clock_in)).forEach(a => {
    const h = ((a.clock_out ? new Date(a.clock_out) : new Date()) - new Date(a.clock_in)) / 3600e3;
    lines.push([nameOf(map, a.user_id), dt(a.clock_in), hm(a.clock_in), a.clock_out ? hm(a.clock_out) : 'עדיין במשמרת',
      br.find(b => b.id === a.branch_id)?.name || '', h.toFixed(2)].map(q).join(','));
  });
  lines.push('', ['סיכום', '', '', '', 'משמרות', 'סה"כ שעות'].map(q).join(','));
  rows.filter(r => r.shifts).forEach(r => lines.push([r.p.full_name, '', '', '', r.shifts, r.hrs.toFixed(2)].map(q).join(',')));
  return saveCsv(lines, `שעות ${P.label}`);
}
async function saveCsv(lines, title) {
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const name = `${title.replace(/[\\/:*?"<>|]/g, '-')}.csv`;
  try {
    const file = new File([blob], name, { type: 'text/csv' });
    if (navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file], title: name });
  } catch (e) { if (e?.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('הקובץ ירד. אפשר לפתוח אותו באקסל.');
}

// ================= מוצרים, גדלים והזמנות מספקים =================
const UNITS = { kg: 'ק״ג', g: 'גרם', l: 'ליטר', size: 'מידה', variant: 'סוג/טעם', unit: 'יחידות' };
const SIZE_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'];
const sizeKey = s => { const n = parseFloat(String(s).replace(',', '.')); if (!isNaN(n)) return n;
  const i = SIZE_ORDER.indexOf(String(s).toUpperCase()); return i < 0 ? -1 : 1e5 + i; };
// תמיד מהגדול לקטן: השקים הכבדים ראשונים
const sortSizes = arr => [...arr].sort((a, b) => sizeKey(b) - sizeKey(a) || String(a).localeCompare(String(b)));
// משקל/נפח מהשם, למוצרים שהגודל כתוב רק בשם: "חול 18 ליטר", "מזון 15 ק\"ג", "שימור 400 גרם"
const nameWeight = name => { const m = String(name || '').match(/(\d+(?:[.,]\d+)?)\s*(ק["״׳']?ג|קילו|ליטר|ל['׳]|גרם|גר['׳]?|מ["״]ל)/);
  if (!m) return 0; const n = parseFloat(m[1].replace(',', '.')); return /גר|מ["״]ל/.test(m[2]) ? n / 1000 : n; };
const weightKg = (size, unit, name) => { const n = parseFloat(String(size ?? '').replace(',', '.'));
  const w = isNaN(n) ? 0 : unit === 'g' ? n / 1000 : unit === 'kg' || unit === 'l' ? n : 0;
  return w || nameWeight(name); };
const byHeavy = (a, b) => weightKg(b.size, b.unit, b.name) - weightKg(a.size, a.unit, a.name) || String(a.name).localeCompare(String(b.name), 'he');
const sizeLabel = (size, unit) => !size ? '' : unit === 'variant' ? String(size) : unit === 'size' ? String(size).toUpperCase() : unit === 'unit' ? `${size} יח׳` : `${size} ${UNITS[unit] || ''}`;
let productsCache = null;
async function products(force) {
  if (!productsCache || force) productsCache = (await sb.from('products').select('*').eq('active', true).order('name')).data || [];
  return productsCache;
}

// חיפוש סלחני: בלי אמות קריאה (א/ו/י/ה/ע), אותיות סופיות, תעתיק מאנגלית, ושגיאת אות אחת
const LAT = [['sh', 'ש'], ['ch', 'כ'], ['tz', 'צ'], ['ts', 'צ'], ['ph', 'פ'], ['th', 'ת'], ['ck', 'ק'], ['x', 'קס'],
  ...'bבcקdדfפgגhהjגkקlלmמnנpפqקrרsסtטvוwוzזyי'.match(/../g).map(x => [x[0], x[1]])];
const HCLS = { 'ך': 'ק', 'כ': 'ק', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ', 'ת': 'ט', 'ש': 'ס', 'ח': 'ק' };
const normTxt = t => String(t).toLowerCase().replace(/[׳'"״\-–,.()/+]/g, ' ').replace(/\s+/g, ' ').trim();
const skel = w => { let s = String(w).toLowerCase(); for (const [a, b] of LAT) s = s.split(a).join(b);
  return s.replace(/[a-z0-9]/g, c => /\d/.test(c) ? c : '').replace(/./g, c => HCLS[c] ?? c).replace(/[אויהע]/g, '').replace(/(.)\1+/g, '$1'); };
const lev1 = (a, b) => {  // האם המרחק בין המחרוזות לכל היותר 1
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, d = 0;
  while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++d > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } }
  return d + (a.length - i) + (b.length - j) <= 1;
};
const searchIndex = list => list.map(p => { const n = normTxt(p.name), sk = n.split(' ').map(skel).filter(Boolean); return { p, n, sk, all: sk.join('') }; });
function searchProducts(idx, q, max = 8) {
  const words = normTxt(q).split(' ').filter(Boolean);
  if (!words.length) return [];
  const qs = words.map(w => [w, skel(w)]);
  const out = [];
  for (const x of idx) {
    let score = 0, tier = 3;
    for (const [w, s] of qs) {
      let t = 0;
      if (x.n.includes(w)) t = 3;
      else if (s && x.sk.some(k => k === s || (s.length >= 3 && k.startsWith(s))) || (s.length >= 4 && x.all.includes(s))) t = 2;
      else if (s.length >= 4 && x.sk.some(k => lev1(k, s))) t = 1;
      if (!t) { tier = 0; break; }
      score += t; tier = Math.min(tier, t);
    }
    if (tier) out.push({ x, score, tier });
  }
  const q0 = normTxt(q);
  return out.sort((a, b) => b.tier - a.tier || b.score - a.score || (b.x.n.startsWith(q0) - a.x.n.startsWith(q0)) || a.x.n.length - b.x.n.length)
    .slice(0, max).map(o => o.x.p);
}

// בורר מוצרים: לחיצה על גודל מוסיפה לרשימה, כמויות ברשימה, סיכום משקל, טיוטה נשמרת במכשיר
async function productPicker(box, draftKey) {
  const list = await products(true);
  const idx = searchIndex(list);
  const DK = draftKey ? 'pp-draft-' + draftKey : null;
  let cart = [];
  box.innerHTML = `<div class="picker">
    <p class="draftnote" id="pp-draft" hidden>📝 שוחזרה רשימה שלא נשלחה <button type="button" class="ghost" id="pp-clear">ניקוי</button></p>
    <div class="ac"><label for="pp-name">מוצר<input id="pp-name" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"
      role="combobox" aria-autocomplete="list" aria-controls="pp-sug" aria-expanded="false" placeholder="התחילו להקליד, למשל: רויאל קנין"></label>
      <div class="ac-list" id="pp-sug" role="listbox" hidden></div></div>
    <div id="pp-unitw" hidden><span class="muted" style="font-size:.85rem">מוצר חדש – באיזו יחידה נמדד?</span>
      <div class="unitrow">${Object.entries(UNITS).map(([k, l], i) => `<button type="button" class="unit ${i ? '' : 'on'}" data-unit="${k}">${l}</button>`).join('')}</div></div>
    <div id="pp-sizew" hidden><b style="font-size:.9rem" id="pp-sizet">גודל אריזה</b> <span class="muted" style="font-size:.8rem" id="pp-hint">לחיצה מוסיפה לרשימה</span>
      <div class="sizes" id="pp-sizes"></div></div>
    <button type="button" class="btn" id="pp-add" hidden>+ הוספה לרשימה</button>
    <div class="list" id="pp-cart"></div>
    <p class="pp-total" id="pp-total" hidden></p></div>`;
  const $ = id => box.querySelector('#' + id);
  const sug = $('pp-sug'), inp = $('pp-name');
  let unit = 'kg';
  const prod = () => list.find(p => p.name === inp.value.trim());
  const curUnit = () => prod()?.unit || unit;
  const inCart = (name, size) => cart.find(c => c.name === name && (c.size || null) === (size || null));

  const saveDraft = () => { if (!DK) return;
    if (cart.length || inp.value.trim()) ls.set(DK, JSON.stringify({ at: Date.now(), name: inp.value, cart: cart.map(({ name, unit, size, qty }) => ({ name, unit, size, qty })) }));
    else ls.del(DK); };
  const addItem = (size, n = 1) => {
    const name = inp.value.trim();
    if (!name) return toast('בחרו או הקלידו מוצר');
    const same = inCart(name, size);
    if (same) same.qty = Math.min(999, same.qty + n); else cart.push({ name, product: prod(), unit: curUnit(), size: size || null, qty: n });
    navigator.vibrate?.(10);
    paintSizes(); paintCart();
  };

  const paintSizes = () => {
    const name = inp.value.trim(), p = prod(), u = curUnit(), opts = sortSizes(p?.sizes || []);
    $('pp-unitw').hidden = !!p || !name;
    $('pp-sizew').hidden = !name;
    $('pp-sizet').textContent = u === 'variant' ? 'סוג / טעם' : u === 'size' ? 'מידה' : 'גודל אריזה';
    $('pp-hint').hidden = !opts.length;
    const other = $('pp-other')?.value || '';
    $('pp-sizes').innerHTML = opts.map(s => { const c = inCart(name, s);
      return `<button type="button" class="sz ${c ? 'on' : ''}" data-size="${esc(s)}">${esc(sizeLabel(s, u))}${c ? ` <span class="szn" dir="ltr">×${c.qty}</span>` : ''}</button>`; }).join('')
      + `<input id="pp-other" class="sz-other" placeholder="${u === 'size' ? 'מידה אחרת' : 'גודל אחר'}" value="${esc(other)}" inputmode="${u === 'size' ? 'text' : 'decimal'}" enterkeyhint="done">`;
    paintAdd();
  };
  const paintAdd = () => {
    const name = inp.value.trim(), other = $('pp-other')?.value.trim(), hasSizes = !!prod()?.sizes?.length;
    $('pp-add').hidden = !name || (hasSizes && !other);
    $('pp-add').textContent = other ? `+ הוספת ${sizeLabel(other, curUnit())}` : '+ הוספה לרשימה';
  };
  const kgOf = c => c.unit !== 'l' ? weightKg(c.size, c.unit, c.unit === 'unit' ? c.name : '') * c.qty : 0;
  const paintCart = () => {
    if (!cart.manual) cart.sort(byHeavy);
    $('pp-cart').innerHTML = cart.map((c, i) => `<div class="item pp-line">${i ? `<button type="button" class="ghost up" data-up="${i}" aria-label="להעלות">▲</button>` : '<span class="up"></span>'}<span class="who"><b>${esc(c.name)}${c.size ? ' · ' + esc(sizeLabel(c.size, c.unit)) : ''}</b></span>
      <div class="stepper sm"><button type="button" data-dq="-1" data-i="${i}" aria-label="פחות">−</button><b>${c.qty}</b><button type="button" data-dq="1" data-i="${i}" aria-label="יותר">+</button></div>
      <button type="button" class="ghost danger" data-rm="${i}" aria-label="הסרה">✕</button></div>`).join('');
    const n = cart.reduce((t, c) => t + c.qty, 0), kg = cart.reduce((t, c) => t + kgOf(c), 0);
    $('pp-total').hidden = !cart.length;
    $('pp-total').innerHTML = `סה״כ <b>${n}</b> ${n === 1 ? 'פריט' : 'פריטים'}${kg ? ` · <b>${+kg.toFixed(1)}</b> ק״ג` : ''}`;
    saveDraft();
  };

  // הצעות
  let sugIdx = -1, blurT;
  const closeSug = () => { sug.hidden = true; sugIdx = -1; inp.setAttribute('aria-expanded', 'false'); };
  const paintSug = () => {
    if (!inp.value.trim() || prod()) return closeSug();
    const hits = searchProducts(idx, inp.value);
    sugIdx = -1;
    sug.innerHTML = hits.length ? hits.map((p, i) => `<button type="button" role="option" data-i="${i}" data-name="${esc(p.name)}">${esc(p.name)}${p.sizes?.length ? `<small>${p.sizes.length === 1 ? 'גודל אחד' : p.sizes.length + ' גדלים'}</small>` : ''}</button>`).join('')
      : '<div class="ac-none">אין מוצר כזה – יתווסף כמוצר חדש</div>';
    sug.hidden = false; inp.setAttribute('aria-expanded', 'true');
  };
  const pick = name => { inp.value = name; closeSug(); if ($('pp-other')) $('pp-other').value = ''; paintSizes(); saveDraft(); inp.blur(); };
  sug.onpointerdown = sug.onmousedown = e => e.preventDefault();  // שהמקלדת לא תיסגר לפני הבחירה
  sug.onclick = e => { const b = e.target.closest('[data-name]'); if (b) pick(b.dataset.name); };
  inp.oninput = () => { clearTimeout(blurT); if ($('pp-other')) $('pp-other').value = ''; paintSizes(); paintSug(); saveDraft(); };
  inp.onfocus = () => { clearTimeout(blurT); if (prod()) inp.select(); paintSug(); };  // מוצר שנבחר מסומן – הקלדה מחליפה אותו
  inp.onblur = () => { blurT = setTimeout(closeSug, 150); };
  inp.onkeydown = e => {
    const opts = [...sug.querySelectorAll('[data-name]')];
    if (sug.hidden || !opts.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sugIdx = (sugIdx + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length; opts.forEach((o, i) => o.classList.toggle('on', i === sugIdx)); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(opts[Math.max(0, sugIdx)].dataset.name); }
    else if (e.key === 'Escape') closeSug();
  };

  box.querySelectorAll('[data-unit]').forEach(b => b.onclick = () => { unit = b.dataset.unit; box.querySelectorAll('[data-unit]').forEach(x => x.classList.toggle('on', x === b)); paintSizes(); });
  $('pp-sizes').onclick = e => { const b = e.target.closest('[data-size]'); if (b) addItem(b.dataset.size); };
  $('pp-sizes').oninput = e => { if (e.target.id === 'pp-other') paintAdd(); };
  $('pp-sizes').onkeydown = e => { if (e.target.id === 'pp-other' && e.key === 'Enter') { e.preventDefault(); $('pp-add').click(); } };
  $('pp-add').onclick = () => { const o = $('pp-other')?.value.trim() || null; addItem(o); if ($('pp-other')) $('pp-other').value = ''; paintSizes(); };
  $('pp-cart').onclick = e => {
    const r = e.target.closest('[data-rm]'), q = e.target.closest('[data-dq]'), u = e.target.closest('[data-up]');
    if (u) { const i = +u.dataset.up; [cart[i - 1], cart[i]] = [cart[i], cart[i - 1]]; cart.manual = true; }
    else if (r) cart.splice(+r.dataset.rm, 1);
    else if (q) { const c = cart[+q.dataset.i]; c.qty = Math.max(1, Math.min(999, c.qty + +q.dataset.dq)); }
    else return;
    paintCart(); paintSizes();
  };
  $('pp-clear').onclick = () => { cart = []; inp.value = ''; $('pp-draft').hidden = true; paintCart(); paintSizes(); };

  // שחזור טיוטה (עד שבוע)
  try { const d = DK && JSON.parse(ls.get(DK) || 'null');
    if (d && Date.now() - d.at < 7 * 864e5 && (d.cart?.length || d.name)) {
      cart = (d.cart || []).map(c => ({ ...c, product: list.find(p => p.name === c.name) }));
      inp.value = d.name || ''; $('pp-draft').hidden = false;
    } } catch {}
  paintSizes(); paintCart();

  // מוצר שהוקלד ולא נוסף (למשל מוצר חדש בלי גודל)
  const flushTyped = () => { if (inp.value.trim() && !cart.some(c => c.name === inp.value.trim())) $('pp-add').click(); };
  const api = {
    clearDraft() { if (DK) ls.del(DK); },
    async toItems() {
      flushTyped();
      const out = [];
      for (const c of cart) {
        let p = c.product || (await products()).find(x => x.name === c.name);
        if (!p) {
          const { data } = await sb.from('products').insert({ name: c.name, unit: c.unit, sizes: c.size ? [c.size] : [], created_by: me.id }).select().single();
          p = data || { id: null, unit: c.unit };
        }
        out.push({ product_id: p.id, name: c.name, unit: c.unit, size: c.size, qty: c.qty, sort: out.length });
      }
      productsCache = null;
      return out;
    },
    async toReports() {
      flushTyped();
      const out = [];
      for (const c of cart) {
        let p = c.product || (await products()).find(x => x.name === c.name);
        if (!p) {  // מוצר חדש נכנס לקטלוג
          const { data } = await sb.from('products').insert({ name: c.name, unit: c.unit, sizes: c.size ? [c.size] : [], created_by: me.id }).select().single();
          p = data || { id: null, unit: c.unit };
        }
        out.push({ kind: 'shortage', title: c.name, product_id: p.id, size: c.size, qty: c.qty,
          quantity: [sizeLabel(c.size, c.unit), '× ' + c.qty].filter(Boolean).join(' ') });
      }
      productsCache = null;
      return out;
    },
  };
  return api;
}

// קיבוץ חוסרים: מוצר ← גודל (מהגדול לקטן), עם סכום כמויות
function groupShortages(rows, prods) {
  const groups = {};
  for (const r of rows) {
    const p = prods.find(x => x.id === r.product_id);
    const key = p ? 'p' + p.id : 't' + r.title;
    const g = groups[key] ||= { name: p?.name || r.title, unit: p?.unit, supplier_id: p?.supplier_id || null, lines: {} };
    const sk = r.size || (r.product_id ? '' : r.quantity || '');
    const l = g.lines[sk] ||= { size: r.size, legacy: !r.product_id ? r.quantity : null, qty: 0, ids: [], who: new Set() };
    l.qty += r.qty || 0; l.ids.push(r.id); l.who.add(r.created_by);
  }
  const heavy = g => Math.max(0, ...Object.values(g.lines).map(l => weightKg(l.size, g.unit)));
  return Object.values(groups).sort((a, b) => heavy(b) - heavy(a) || a.name.localeCompare(b.name, 'he')).map(g => ({ ...g,
    lines: Object.values(g.lines).sort((a, b) => sizeKey(b.size ?? '') - sizeKey(a.size ?? '')) }));
}
const lineText = (g, l) => [l.size ? sizeLabel(l.size, g.unit) : l.legacy, l.qty ? '× ' + l.qty : ''].filter(Boolean).join(' ') || '—';

async function viewOrders(view) {
  view.innerHTML = '<section class="card"><div class="skel"></div><div class="skel short"></div></section>';
  const [map, prods, sups, sbr, { data }] = await Promise.all([names(), products(true),
    sb.from('suppliers').select('*').eq('active', true).order('name').then(r => r.data || []),
    sb.from('supplier_brands').select('*').then(r => r.data || []),
    sb.from('reports').select('*').eq('kind', 'shortage').or('status.eq.open,handled_at.gte."' + new Date(Date.now() - 14 * 864e5).toISOString() + '"')
      .order('created_at', { ascending: false })]);
  if (currentRoute() !== 'orders') return;
  const all = data || [];
  const toOrder = groupShortages(all.filter(r => r.status === 'open' && !r.ordered_at), prods);
  const ordered = groupShortages(all.filter(r => r.status === 'open' && r.ordered_at), prods);
  const done = groupShortages(all.filter(r => r.status === 'handled'), prods);
  const nItems = gs => gs.reduce((t, g) => t + g.lines.length, 0);
  const supMap = {}; toOrder.forEach(g => (supMap[g.supplier_id || ''] ||= []).push(g));
  const bySup = Object.entries(supMap).sort(([a], [b]) => (a === '') - (b === '') || (sups.find(x => x.id == a)?.name || '').localeCompare(sups.find(x => x.id == b)?.name || '', 'he'));
  const brands = Object.entries(prods.reduce((m, p) => (p.brand && (m[p.brand] = (m[p.brand] || 0) + 1), m), {})).sort((a, b) => a[0].localeCompare(b[0], 'he'));
  const supOpts = sel => `<option value="">ללא ספק</option>` + sups.map(x => `<option value="${x.id}" ${sel == x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  const groupCard = (g, btns) => `<div class="pgroup"><div class="row"><b>${esc(g.name)}</b>${g.lines.length > 1 ? `<span class="chip ok">${g.lines.length} ${g.unit === 'size' ? 'מידות' : 'גדלים'}</span>` : ''}</div>
    ${g.lines.map(l => `<div class="wrow"><span class="w">${esc(lineText(g, l))}</span>
      <span class="muted" style="font-size:.8rem">${[...l.who].map(id => esc(nameOf(map, id))).join(', ')}</span>${btns(l.ids.join(','))}</div>`).join('')}</div>`;
  view.innerHTML = goodsTabs('orders') + `
  <section class="card"><h2>🛒 להזמין (${nItems(toOrder)})</h2>
    ${toOrder.length ? bySup.map(([sid, gs]) => { const sp = sups.find(x => x.id == sid);
      return `<div class="supblock"><div class="row"><div><b>🏷️ ${sp ? esc(sp.name) : 'ללא ספק'}</b>${sp?.phone ? `<br><small class="muted" dir="ltr">${esc(sp.phone)}</small>` : ''}</div>
        <button class="btn sun" data-share="${sid}">📤 שליחה${sp ? ' ל' + esc(sp.name) : ''}</button></div>
        ${gs.map(g => groupCard(g, ids => `<button class="ghost" data-ord="${ids}">הוזמן ✓</button>`)).join('')}</div>`; }).join('')
      : '<p class="muted">אין חוסרים פתוחים 🎉</p>'}</section>
  ${ordered.length ? `<section class="card"><h2>הוזמן – ממתין להגעה (${nItems(ordered)})</h2>${ordered.map(g => groupCard(g,
      ids => `<span class="btns"><button class="ghost" data-got="${ids}">התקבל</button><button class="ghost danger" data-undo="${ids}" aria-label="ביטול הזמנה">↺</button></span>`)).join('')}</section>` : ''}
  <form class="card" id="of"><h2>הוספה לרשימה</h2><div id="opick"></div><button class="btn block">שמירה ברשימת ההזמנה</button></form>
  ${done.length ? `<details class="card"><summary><h2 style="display:inline">התקבל ב-14 הימים האחרונים (${nItems(done)})</h2></summary>
      ${done.map(g => groupCard(g, () => '<span class="chip ok">התקבל</span>')).join('')}</details>` : ''}
  <details class="card" id="suppliers"><summary><h2 style="display:inline">🏷️ ספקים (${sups.length})</h2></summary>
    ${sups.map(x => `<div class="suprow"><input id="sn-${x.id}" value="${esc(x.name)}" aria-label="שם ספק"><input id="sp-${x.id}" value="${esc(x.phone)}" type="tel" dir="ltr" placeholder="טלפון" aria-label="טלפון">
      <button type="button" class="ghost danger" data-supdel="${x.id}">הסרה</button></div>`).join('')}
    <div class="suprow"><input id="sn-new" placeholder="ספק חדש" aria-label="שם ספק חדש"><input id="sp-new" type="tel" dir="ltr" placeholder="050-0000000" aria-label="טלפון"><span></span></div>
    <button type="button" class="btn" id="savesup">שמירת ספקים</button>
    ${sups.length ? `<h3 style="margin-top:8px">שיוך ספק לפי מותג</h3><p class="muted" style="margin:0">בחירת ספק למותג משייכת אליו את כל מוצרי המותג, וגם מוצרים חדשים שיגיעו מהאתר.</p>
    <div class="tablewrap"><table class="grid7"><thead><tr><th>מותג</th><th>מוצרים</th><th>ספק</th></tr></thead><tbody>
      ${brands.map(([b, n]) => `<tr><td>${esc(b)}</td><td>${n}</td><td><select data-brand="${esc(b)}" aria-label="ספק עבור ${esc(b)}">${supOpts(sbr.find(x => x.brand === b)?.supplier_id)}</select></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="muted" style="margin:0">הוסיפו ספק כדי לשייך אליו מותגים.</p>'}
  </details>
  <details class="card" id="catalog"><summary><h2 style="display:inline">קטלוג מוצרים וגדלים (${prods.length})</h2></summary>
    <div class="row"><input id="catq" placeholder="🔍 חיפוש מוצר לעריכה" style="flex:1"><button type="button" class="ghost" id="sync">🔄 עדכון מהאתר</button></div>
    <p class="muted" style="margin:0">הגדלים מופרדים בפסיק, למשל: 1, 3, 15, 20 או S, M, L. "עדכון מהאתר" מושך את כל המוצרים והגדלים מאתר החנות.</p>
    <div id="catrows"></div>
    <div class="catrow"><input id="pn-new" placeholder="מוצר חדש" aria-label="שם מוצר חדש">
      <select id="pu-new" aria-label="יחידה">${Object.entries(UNITS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
      <input id="ps-new" placeholder="1, 3, 15" aria-label="גדלים" dir="ltr"><span></span></div>
    <button class="btn" id="savecat" type="button">שמירת הקטלוג</button></details>`;

  const upd = async (ids, patch, msg) => {
    const { error } = await sb.from('reports').update(patch).in('id', ids.split(',').map(Number));
    toast(error ? 'הפעולה נכשלה' : msg); viewOrders(view);
  };
  view.querySelectorAll('[data-ord]').forEach(b => b.onclick = () => { b.disabled = true; upd(b.dataset.ord, { ordered_at: new Date().toISOString(), ordered_by: me.id }, 'סומן כהוזמן'); });
  view.querySelectorAll('[data-got]').forEach(b => b.onclick = () => { b.disabled = true; upd(b.dataset.got, { status: 'handled' }, 'סומן שהתקבל'); });
  view.querySelectorAll('[data-undo]').forEach(b => b.onclick = () => { b.disabled = true; upd(b.dataset.undo, { ordered_at: null, ordered_by: null }, 'הוחזר לרשימת ההזמנה'); });
  const picker = await productPicker(view.querySelector('#opick'), 'orders');
  view.querySelector('#of').onsubmit = async e => {
    e.preventDefault();
    const rows = await picker.toReports();
    if (!rows.length) return toast('הוסיפו לפחות פריט אחד');
    const { error } = await sb.from('reports').insert(rows.map(r => ({ ...r, created_by: me.id })));
    if (!error) picker.clearDraft(); toast(error ? 'השמירה נכשלה' : 'נוסף לרשימת ההזמנה'); viewOrders(view);
  };
  const splitSizes = v => sortSizes([...new Set(v.split(/[,،]/).map(x => x.trim()).filter(Boolean))]);
  const catRow = p => `<div class="catrow" data-pid="${p.id}"><input id="pn-${p.id}" value="${esc(p.name)}" aria-label="שם מוצר">
      <select id="pu-${p.id}" aria-label="יחידה">${Object.entries(UNITS).map(([k, l]) => `<option value="${k}" ${p.unit === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <input id="ps-${p.id}" value="${esc(sortSizes(p.sizes).join(', '))}" aria-label="גדלים" dir="ltr">
      <button type="button" class="ghost danger" data-del="${p.id}">הסרה</button>
      <select id="psup-${p.id}" class="catsup" aria-label="ספק">${supOpts(p.supplier_id)}</select>${p.brand ? `<small class="muted catsup">מותג: ${esc(p.brand)}</small>` : ''}</div>`;
  let shown = [];
  const paintCat = () => {
    const q = view.querySelector('#catq').value.trim();
    shown = (q ? prods.filter(p => p.name.includes(q) || (p.category || '').includes(q)) : prods.filter(p => !p.shop_id)).slice(0, 30);
    view.querySelector('#catrows').innerHTML = shown.map(catRow).join('') || `<p class="muted">${q ? 'לא נמצאו מוצרים' : 'הקלידו שם מוצר כדי לערוך אותו'}</p>`;
    view.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'לאשר?'; return; }
      await sb.from('products').update({ active: false }).eq('id', b.dataset.del); toast('המוצר הוסר מהקטלוג'); viewOrders(view);
    });
  };
  view.querySelector('#catq').oninput = paintCat; paintCat();
  view.querySelector('#sync').onclick = async e => {
    e.target.disabled = true; e.target.textContent = 'מעדכן…';
    const { data, error } = await sb.functions.invoke('sync-products', { body: {} });
    toast(error ? 'העדכון נכשל. נסו שוב.' : `עודכנו ${data.synced} מוצרים מהאתר`); viewOrders(view);
  };
  view.querySelector('#savecat').onclick = async e => {
    e.target.disabled = true;
    const v = id => view.querySelector('#' + id)?.value.trim() || '';
    for (const p of shown) {
      const row = { name: v('pn-' + p.id) || p.name, unit: v('pu-' + p.id), sizes: splitSizes(v('ps-' + p.id)), supplier_id: +v('psup-' + p.id) || null };
      if (row.name !== p.name || row.unit !== p.unit || row.sizes.join() !== sortSizes(p.sizes).join() || row.supplier_id !== (p.supplier_id || null))
        await sb.from('products').update(row).eq('id', p.id);
    }
    if (v('pn-new')) await sb.from('products').insert({ name: v('pn-new'), unit: v('pu-new'), sizes: splitSizes(v('ps-new')), created_by: me.id });
    toast('הקטלוג נשמר'); viewOrders(view);
  };
  view.querySelectorAll('[data-share]').forEach(b => b.onclick = async () => {
    const sid = b.dataset.share, sp = sups.find(x => x.id == sid), gs = supMap[sid] || [];
    const text = `שלום${sp ? ' ' + sp.name : ''}, אשמח להזמין:\n\n` + gs.map(g => `*${g.name}*\n` + g.lines.map(l => `• ${lineText(g, l)}`).join('\n')).join('\n\n')
      + '\n\nתודה, פידבק – ממלכת החיות';
    const digits = (sp?.phone || '').replace(/\D/g, ''), intl = digits.startsWith('0') ? '972' + digits.slice(1) : digits;
    if (intl) { location.href = `https://wa.me/${intl}?text=${encodeURIComponent(text)}`; return; }
    try { if (navigator.share) return await navigator.share({ text }); } catch (e) { if (e?.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(text); toast('הרשימה הועתקה. אפשר להדביק בוואטסאפ לספק.'); }
    catch { location.href = 'https://wa.me/?text=' + encodeURIComponent(text); }
  });
  view.querySelector('#savesup').onclick = async e => {
    e.target.disabled = true;
    const v = id => view.querySelector('#' + id)?.value.trim() || '';
    for (const x of sups) if (v('sn-' + x.id) !== x.name || v('sp-' + x.id) !== (x.phone || ''))
      await sb.from('suppliers').update({ name: v('sn-' + x.id) || x.name, phone: v('sp-' + x.id) || null }).eq('id', x.id);
    if (v('sn-new')) await sb.from('suppliers').insert({ name: v('sn-new'), phone: v('sp-new') || null });
    toast('הספקים נשמרו'); viewOrders(view);
  };
  view.querySelectorAll('[data-supdel]').forEach(b => b.onclick = async () => {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'לאשר?'; return; }
    await sb.from('suppliers').update({ active: false }).eq('id', b.dataset.supdel);
    await sb.from('products').update({ supplier_id: null }).eq('supplier_id', b.dataset.supdel);
    await sb.from('supplier_brands').delete().eq('supplier_id', b.dataset.supdel);
    toast('הספק הוסר'); viewOrders(view);
  });
  view.querySelectorAll('[data-brand]').forEach(sel => sel.onchange = async () => {
    const brand = sel.dataset.brand, sid = +sel.value || null;
    const r1 = sid ? await sb.from('supplier_brands').upsert({ brand, supplier_id: sid }) : await sb.from('supplier_brands').delete().eq('brand', brand);
    const r2 = await sb.from('products').update({ supplier_id: sid }).eq('brand', brand);
    productsCache = null;
    toast(r1.error || r2.error ? 'השמירה נכשלה' : sid ? `כל מוצרי ${brand} שויכו לספק` : `השיוך של ${brand} הוסר`);
  });
}

// ================= רשימות סחורה מהמחסן =================
const goodsTabs = cur => me.role !== 'manager' ? '' : `<div class="seg card" style="padding:4px"><a href="#goods" class="${cur === 'goods' ? 'on' : ''}">📋 סחורה מהמחסן</a><a href="#orders" class="${cur === 'orders' ? 'on' : ''}">🛒 הזמנה מספקים</a></div>`;
const GS = { open: ['bad', 'ממתינה לליקוט'], picking: ['brand', 'בליקוט'], sent: ['ok', 'נשלחה – ממתינה לאישור קבלה'], received: ['ok', 'התקבלה'] };

async function viewGoods(view) {
  view.innerHTML = goodsTabs('goods') + '<section class="card"><div class="skel"></div><div class="skel short"></div></section>';
  const since = new Date(Date.now() - 14 * 864e5).toISOString();
  const [map, br, { data: reqs }, { data: openShift }] = await Promise.all([names(), branches(true),
    sb.from('goods_requests').select('*, goods_request_items(id, qty, picked, missing)').or(`status.neq.received,received_at.gte."${since}"`).order('created_at', { ascending: false }),
    sb.from('attendance').select('branch_id').eq('user_id', me.id).is('clock_out', null).maybeSingle()]);
  if (currentRoute() !== 'goods') return;
  const R = reqs || [];
  const active = R.filter(r => r.status === 'open' || r.status === 'picking'), sent = R.filter(r => r.status === 'sent'), got = R.filter(r => r.status === 'received');
  const card = r => { const it = r.goods_request_items || [], done = it.filter(i => i.picked || i.missing).length;
    return `<button class="item" data-req="${r.id}"><span class="avatar">📋</span>
      <span class="who"><b>${esc(br.find(b => b.id === r.branch_id)?.name || 'סניף')} · ${it.length} פריטים</b>
      <span>${esc(nameOf(map, r.created_by))} · ${fmtTime(r.created_at)}${r.status === 'picking' ? ` · לוקטו ${done}/${it.length}` : ''}${r.note ? ' · 💬' : ''}</span></span>
      <span class="chip ${GS[r.status][0]}">${GS[r.status][1]}</span></button>`; };
  view.innerHTML = goodsTabs('goods') + `
  <details class="card" id="newgoods" ${active.length || sent.length ? '' : 'open'}><summary><h2 style="display:inline">+ רשימת סחורה חדשה</h2></summary>
    <form id="gf" style="display:grid;gap:12px">
      <label for="gbranch">לאיזה סניף?<select id="gbranch">${br.map(b => `<option value="${b.id}" ${openShift?.branch_id === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></label>
      <div id="gpick"></div>
      <label for="gnote">הערה למחסן (לא חובה)<textarea id="gnote" rows="2"></textarea></label>
      <button class="btn sun block" id="gsend">שליחת הרשימה למחסן</button></form></details>
  <section class="card"><h2>לליקוט (${active.length})</h2><div class="list">${active.length ? active.map(card).join('') : '<p class="muted">אין רשימות שמחכות לליקוט</p>'}</div></section>
  ${sent.length ? `<section class="card"><h2>בדרך לסניף (${sent.length})</h2><div class="list">${sent.map(card).join('')}</div></section>` : ''}
  ${got.length ? `<details class="card"><summary><h2 style="display:inline">התקבלו ב-14 הימים האחרונים (${got.length})</h2></summary><div class="list">${got.map(card).join('')}</div></details>` : ''}`;
  const picker = await productPicker(view.querySelector('#gpick'), 'goods');
  view.querySelector('#gf').onsubmit = async e => {
    e.preventDefault();
    const btn = view.querySelector('#gsend'); btn.disabled = true;
    try {
      const items = await picker.toItems();
      if (!items.length) throw new Error('הוסיפו לפחות פריט אחד');
      const { data: req, error } = await sb.from('goods_requests').insert({ branch_id: +view.querySelector('#gbranch').value || null,
        note: view.querySelector('#gnote').value.trim() || null, created_by: me.id }).select().single();
      if (error) throw new Error('השליחה נכשלה');
      const { error: e2 } = await sb.from('goods_request_items').insert(items.map(i => ({ ...i, request_id: req.id })));
      if (e2) { await sb.from('goods_requests').delete().eq('id', req.id); throw new Error('השליחה נכשלה'); }
      picker.clearDraft(); toast('הרשימה נשלחה למחסן 📋'); viewGoods(view);
    } catch (err) { toast(err.message); btn.disabled = false; }
  };
  view.querySelectorAll('[data-req]').forEach(b => b.onclick = () => openPick(+b.dataset.req));
}

// הדפסה / PDF של רשימת סחורה – הדפדפן מרנדר (עברית תקינה), "שמירה כ-PDF" בחלון ההדפסה
// בלי await לפני ההדפסה: דפדפן בטלפון חוסם הדפסה שלא נובעת ישירות מלחיצה
function printGoods(r, items, names_, groups, br, map) {
  const names = names_.filter(n => groups[n]).concat(Object.keys(groups).filter(n => !names_.includes(n)));
  const bname = br.find(b => b.id === r.branch_id)?.name || 'סניף';
  const done_ = r.status === 'sent' || r.status === 'received';
  const all = Object.values(groups).flat();
  const kg = all.reduce((s, i) => s + (i.unit !== 'l' && !/ליטר|ל['׳]/.test(i.unit === 'unit' ? i.name : '') ? weightKg(i.size, i.unit, i.unit === 'unit' ? i.name : '') : 0) * (i.qty || 0), 0);
  const rows = names.map(n => sortBySize(groups[n]).map((i, k) => `<tr>
    <td>${k ? '' : esc(n)}</td><td dir="auto">${esc(sizeLabel(i.size, i.unit) || '—')}</td><td class="num">${i.qty}</td>
    <td class="num">${done_ ? (i.missing ? 'חסר' : (i.picked_qty ?? i.qty)) : ''}</td>${done_ ? '' : '<td class="chk"></td>'}</tr>`).join('')).join('');
  printHtml(`<h1>רשימת סחורה – ${esc(bname)}</h1>
    <p>הוזמן ע״י ${esc(nameOf(map, r.created_by))} · ${fmtTime(r.created_at)} · ${GS[r.status][1]}${r.sent_at ? ' · נשלח ' + fmtTime(r.sent_at) : ''}</p>
    ${r.note ? `<p>💬 ${esc(r.note)}</p>` : ''}
    <table><thead><tr><th>מוצר</th><th>גודל</th><th>כמות</th><th>${done_ ? 'נשלח' : 'לוקט'}</th>${done_ ? '' : '<th>V</th>'}</tr></thead><tbody>${rows}</tbody></table>
    <p class="sum">${all.length} שורות · ${all.reduce((s, i) => s + (i.qty || 0), 0)} יחידות${kg ? ` · כ-${Math.round(kg)} ק״ג` : ''}</p>
    <div class="sign"><span>ליקט: __________</span><span>קיבל בסניף: __________</span><span>תאריך: __________</span></div>`, `רשימת סחורה ${bname}`);
}
function printHtml(html, title = 'פידבק') {
  if (isIOS() && isStandalone()) return pdfShare(html, title);  // באפליקציה מותקנת באייפון אין הדפסה רגילה
  document.getElementById('printarea')?.remove();
  const el = document.createElement('div'); el.id = 'printarea'; el.dir = 'rtl'; el.innerHTML = html;
  document.body.append(el);
  document.body.classList.add('printing');
  const clean = () => { el.remove(); document.body.classList.remove('printing'); window.removeEventListener('afterprint', clean); };
  window.addEventListener('afterprint', clean);
  document.querySelectorAll('dialog[open]').forEach(d => d.close());  // חלון פתוח חוסם הדפסה באייפון
  try { window.print(); } catch { clean(); toast('ההדפסה לא נתמכת כאן. פתחו את האפליקציה בדפדפן Safari או Chrome ונסו שוב.'); }
}

async function goodsDialog(id, br, map, done, host) {
  const [{ data: r }, { data: items }] = await Promise.all([
    sb.from('goods_requests').select('*').eq('id', id).single(),
    sb.from('goods_request_items').select('*').eq('request_id', id)]);
  if (!r) return;
  const editable = r.status === 'open' || r.status === 'picking';
  // קיבוץ לפי מוצר; השקים הכבדים ראשונים
  const groups = {};
  for (const i of items || []) (groups[i.name] ||= []).push(i);
  const heavy = n => Math.max(0, ...groups[n].map(i => weightKg(i.size, i.unit, i.name)));
  const pos = n => Math.min(...groups[n].map(i => i.sort ?? 1e9));  // סדר ידני (אם הוזז), אחרת הכבדים ראשונים
  const names_ = Object.keys(groups).sort((a, b) => pos(a) - pos(b) || heavy(b) - heavy(a) || a.localeCompare(b, 'he'));
  const lineHtml = i => `<div class="pickrow ${i.picked ? 'done' : ''} ${i.missing ? 'miss' : ''}" data-it="${i.id}">
    ${editable ? `<input type="checkbox" class="pk" id="pk-${i.id}" ${i.picked ? 'checked' : ''} aria-label="לוקט">` : `<span>${i.missing ? '✕' : i.picked ? '✓' : '·'}</span>`}
    <label for="pk-${i.id}" class="w">${esc(sizeLabel(i.size, i.unit) || '—')}</label>
    <span class="muted">ביקשו ${i.qty}</span>
    ${editable ? `<input type="number" class="pq" id="pq-${i.id}" min="0" max="999" inputmode="numeric" value="${i.picked_qty ?? i.qty}" aria-label="כמות שלוקטה">
      <button type="button" class="ghost ${i.missing ? 'danger' : ''} pm" aria-label="חסר במחסן">${i.missing ? 'חסר ✕' : 'חסר?'}</button>`
      : `<b>${i.missing ? 'חסר' : 'נשלח ' + (i.picked_qty ?? i.qty)}</b>`}</div>`;
  const d = host ? document.createElement('div') : openDialog(`<div class="card">
    <div class="row"><h2>📋 ${esc(br.find(b => b.id === r.branch_id)?.name || 'סניף')}</h2><button type="button" class="ghost" data-close>סגירה</button></div>
    <p class="muted" style="margin:0">${esc(nameOf(map, r.created_by))} · ${fmtTime(r.created_at)} · <span class="chip ${GS[r.status][0]}">${GS[r.status][1]}</span></p>
    ${r.note ? `<p style="margin:0">💬 ${esc(r.note)}</p>` : ''}
    <div class="picklist" id="picklist"></div>
    ${editable ? '<p class="muted" style="margin:0;font-size:.85rem">▲▼ מזיזים מוצר למעלה או למטה ברשימה</p>' : ''}
    <button type="button" class="btn ghost block" id="gprint">🖨️ הדפסה / שמירה כ-PDF</button>
    ${editable ? '<button class="btn sun block" id="gsent">🚚 סיום ליקוט – נשלח לסניף</button>' : ''}
    ${r.status === 'sent' ? '<button class="btn block" id="ggot">✓ הסחורה התקבלה בסניף</button>' : ''}
    ${r.status === 'sent' ? `<p class="muted" style="margin:0">נשלח ע״י ${esc(nameOf(map, r.sent_by))} · ${fmtTime(r.sent_at)}</p>` : ''}
    ${r.status === 'received' ? `<p class="muted" style="margin:0">נשלח ${fmtTime(r.sent_at)} · התקבל ע״י ${esc(nameOf(map, r.received_by))} · ${fmtTime(r.received_at)}</p>` : ''}
    ${r.status === 'open' && (r.created_by === me.id || me.role === 'manager') ? '<button class="ghost danger" id="gdel">מחיקת הרשימה</button>' : ''}
  </div>`);
  if (host) { d.className = 'pickpage'; d.innerHTML = `<div class="card">
    <div class="row"><h2>📋 ${esc(br.find(b => b.id === r.branch_id)?.name || 'סניף')}</h2><button type="button" class="ghost" data-close>סגירה</button></div>
    <p class="muted" style="margin:0">${esc(nameOf(map, r.created_by))} · ${fmtTime(r.created_at)} · <span class="chip ${GS[r.status][0]}">${GS[r.status][1]}</span></p>
    ${r.note ? `<p style="margin:0">💬 ${esc(r.note)}</p>` : ''}
    <div class="picklist" id="picklist"></div>
    ${editable ? '<p class="muted" style="margin:0;font-size:.85rem">▲▼ מזיזים מוצר למעלה או למטה ברשימה</p>' : ''}
    <button type="button" class="btn ghost block" id="gprint">🖨️ הדפסה / שמירה כ-PDF</button>
    ${editable ? '<button class="btn sun block" id="gsent">🚚 סיום ליקוט – נשלח לסניף</button>' : ''}
    ${r.status === 'sent' ? '<button class="btn block" id="ggot">✓ הסחורה התקבלה בסניף</button>' : ''}
    ${r.status === 'sent' ? `<p class="muted" style="margin:0">נשלח ע״י ${esc(nameOf(map, r.sent_by))} · ${fmtTime(r.sent_at)}</p>` : ''}
    ${r.status === 'received' ? `<p class="muted" style="margin:0">נשלח ${fmtTime(r.sent_at)} · התקבל ע״י ${esc(nameOf(map, r.received_by))} · ${fmtTime(r.received_at)}</p>` : ''}
    ${r.status === 'open' && (r.created_by === me.id || me.role === 'manager') ? '<button class="ghost danger" id="gdel">מחיקת הרשימה</button>' : ''}
  </div>`; host.append(d); d.close = () => { location.hash = 'goods'; };
    d.querySelector('[data-close]').textContent = '→ חזרה'; d.querySelector('[data-close]').onclick = () => d.close(); }
  d.addEventListener('close', done);
  const paintList = () => {
    d.querySelector('#picklist').innerHTML = names_.map((n, k) => `<div class="pgroup"><div class="row"><b>${esc(n)}</b>${editable ? `<span class="mv">
      <button type="button" class="ghost" data-mv="${k}" data-dir="-1" ${k ? '' : 'disabled'} aria-label="למעלה">▲</button>
      <button type="button" class="ghost" data-mv="${k}" data-dir="1" ${k < names_.length - 1 ? '' : 'disabled'} aria-label="למטה">▼</button></span>` : ''}</div>
      ${sortBySize(groups[n]).map(lineHtml).join('')}</div>`).join('');
    bindRows();
    d.querySelectorAll('[data-mv]').forEach(b => b.onclick = async () => {
      const k = +b.dataset.mv, j = k + +b.dataset.dir;
      [names_[k], names_[j]] = [names_[j], names_[k]];
      paintList();
      // שמירת הסדר: כל מוצר מקבל מספר לפי מיקומו
      await Promise.all(names_.map((n, i) => { groups[n].forEach(x => (x.sort = i));
        return sb.from('goods_request_items').update({ sort: i }).in('id', groups[n].map(x => x.id)); }));
    });
  };
  d.querySelector('#gprint').onclick = () => printGoods(r, items || [], names_, groups, br, map);
  const touch = () => r.status === 'open' && sb.from('goods_requests').update({ status: 'picking' }).eq('id', id).then(() => { r.status = 'picking'; });
  function bindRows() { d.querySelectorAll('.pickrow').forEach(row => {
    const iid = +row.dataset.it, pk = row.querySelector('.pk'), pq = row.querySelector('.pq'), pm = row.querySelector('.pm');
    const it = (items || []).find(x => x.id === iid) || {};  // מצב מקומי – נשמר גם אחרי הזזת מוצר
    if (pk) row.onclick = e => { if (!e.target.closest('input,button,label')) pk.click(); };
    if (pk) pk.onchange = async () => { row.classList.toggle('done', pk.checked); touch(); Object.assign(it, { picked: pk.checked, picked_qty: +pq.value, missing: false });
      await sb.from('goods_request_items').update({ picked: pk.checked, picked_qty: +pq.value, missing: false }).eq('id', iid); row.classList.remove('miss'); pm.textContent = 'חסר?'; pm.classList.remove('danger'); };
    if (pq) pq.onchange = () => (it.picked_qty = Math.max(0, +pq.value || 0), sb.from('goods_request_items')).update({ picked_qty: Math.max(0, +pq.value || 0) }).eq('id', iid);
    if (pm) pm.onclick = async () => { const m = !row.classList.contains('miss'); row.classList.toggle('miss', m); pm.textContent = m ? 'חסר ✕' : 'חסר?'; pm.classList.toggle('danger', m);
      if (m) { pk.checked = false; row.classList.remove('done'); } touch(); Object.assign(it, { missing: m, picked: false });
      await sb.from('goods_request_items').update({ missing: m, picked: false }).eq('id', iid); };
  }); }
  paintList();
  const btn = (sel, fn) => { const b = d.querySelector(sel); if (b) b.onclick = async () => { b.disabled = true; try { await fn(); d.close(); } catch { if (!b.hidden) b.disabled = false; } }; };
  btn('#gsent', async () => {
    const left = d.querySelectorAll('.pickrow:not(.done):not(.miss)').length;
    if (left && !d.querySelector('#gsent').dataset.sure) { const b = d.querySelector('#gsent'); b.dataset.sure = 1; b.disabled = false; b.textContent = `${left} פריטים לא סומנו. ללחוץ שוב לשליחה בכל זאת`; throw 0; }
    // חוסרים: סומן "חסר", או לוקט פחות ממה שביקשו
    const short = [];
    d.querySelectorAll('.pickrow').forEach(row => { const it = items.find(x => x.id === +row.dataset.it);
      const n = row.classList.contains('miss') ? it.qty : row.classList.contains('done') ? it.qty - Math.max(0, +row.querySelector('.pq').value || 0) : 0;
      if (n > 0) short.push({ ...it, qty: n }); });
    let dest = 'none';
    if (short.length) { dest = await askShortDest(d, short); if (!dest) throw 0; }
    const bname = br.find(b => b.id === r.branch_id)?.name || 'סניף';
    if (dest === 'next') await shortToNextList(r, short, bname);
    if (dest === 'supplier') {
      const { error } = await sb.from('reports').insert(short.map(i => ({ kind: 'shortage', title: i.name, product_id: i.product_id, size: i.size, qty: i.qty,
        quantity: [sizeLabel(i.size, i.unit), '× ' + i.qty].filter(Boolean).join(' '), details: 'חסר במחסן · ל' + bname, created_by: me.id })));
      if (error) { toast('ההעברה להזמנה נכשלה'); throw 0; }
    }
    const { error } = await sb.from('goods_requests').update({ status: 'sent' }).eq('id', id);
    toast(error ? 'הפעולה נכשלה' : dest === 'next' ? 'נשלח 🚚 החוסרים עברו לרשימה הבאה' : dest === 'supplier' ? 'נשלח 🚚 החוסרים עברו להזמנה מספק' : 'סומן כנשלח לסניף 🚚');
  });
  btn('#ggot', async () => { const { error } = await sb.from('goods_requests').update({ status: 'received' }).eq('id', id); toast(error ? 'הפעולה נכשלה' : 'הקבלה אושרה ✓'); });
  btn('#gdel', async () => { await sb.from('goods_requests').delete().eq('id', id); toast('הרשימה נמחקה'); });
}
// חלון בחירה: לאן עוברים החוסרים. מחזיר 'next' / 'supplier' / 'none', או null בביטול
function askShortDest(parent, short) {
  return new Promise(res => {
    const box = document.createElement('div');
    box.className = 'shortbox';
    box.innerHTML = `<b>חסרו ${short.length} ${short.length === 1 ? 'פריט' : 'פריטים'}:</b>
      <ul>${short.map(i => `<li>${esc(i.name)}${i.size ? ' ' + esc(sizeLabel(i.size, i.unit)) : ''} × ${i.qty}</li>`).join('')}</ul>
      <button type="button" class="btn block" data-d="next">📋 לרשימה הבאה של הסניף</button>
      <button type="button" class="btn block" data-d="supplier">🛒 להזמנה מספק</button>
      <button type="button" class="ghost" data-d="none">לשלוח בלי להעביר</button>
      <button type="button" class="ghost" data-d="">ביטול</button>`;
    const send = parent.querySelector('#gsent'); send.hidden = true; send.after(box); box.scrollIntoView({ block: 'nearest' });
    box.onclick = e => { const b = e.target.closest('[data-d]'); if (!b) return;
      box.remove(); send.hidden = false; res(b.dataset.d || null); };
  });
}
// מוסיף את החוסרים לרשימה הפתוחה הבאה של הסניף, או פותח רשימה חדשה
async function shortToNextList(r, short, bname) {
  let { data: next } = await sb.from('goods_requests').select('id').eq('status', 'open').neq('id', r.id)
    .filter('branch_id', r.branch_id == null ? 'is' : 'eq', r.branch_id ?? null).order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!next) {
    const { data, error } = await sb.from('goods_requests').insert({ branch_id: r.branch_id, created_by: me.id,
      note: `השלמה: חסר במחסן ברשימה מ-${fmtTime(r.created_at)}` }).select('id').single();
    if (error) { toast('יצירת הרשימה הבאה נכשלה'); throw 0; }
    next = data;
  }
  const { data: have } = await sb.from('goods_request_items').select('id,name,size,qty').eq('request_id', next.id);
  for (const i of short) {
    const same = (have || []).find(h => h.name === i.name && (h.size || null) === (i.size || null));
    const { error } = same ? await sb.from('goods_request_items').update({ qty: same.qty + i.qty }).eq('id', same.id)
      : await sb.from('goods_request_items').insert({ request_id: next.id, product_id: i.product_id, name: i.name, unit: i.unit, size: i.size, qty: i.qty });
    if (error) { toast('העברת החוסרים נכשלה'); throw 0; }
  }
}
const sortBySize = arr => [...arr].sort((a, b) => sizeKey(b.size ?? '') - sizeKey(a.size ?? ''));

// ---------- יצא מהחנות בלי לדווח יציאה ממשמרת ----------
// נבדק כשהאפליקציה נפתחת או חוזרת למסך (מעקב מיקום ברקע חסום ע"י אפל וגוגל)
let leftCheckBusy = false;
async function checkLeftStore() {
  if (leftCheckBusy || document.querySelector('dialog[open]')) return;
  try { if (+sessionStorage.getItem('left-snooze') > Date.now()) return; } catch {}
  leftCheckBusy = true;
  try {
    const { data: open } = await sb.from('attendance').select('id, clock_in, branch_id').eq('user_id', me.id).is('clock_out', null).maybeSingle();
    if (!open) return;
    const w = await whereAmI(true);  // באייפון ההרשאה לא נשמרת, לכן מבקשים מיקום כשהעובד במשמרת
    if (!w.far || w.far.dist < w.far.radius_m + 100) return;  // 100 מ׳ מרווח לסטיית GPS
    const d = openDialog(`<div class="card" style="text-align:center">
      <div style="font-size:2.6rem">🚪</div>
      <h2>יצאת מהחנות ולא עשית יציאה ממשמרת</h2>
      <p style="margin:0">את/ה במשמרת מ-${hm(open.clock_in)} (${fmtDur(minsSince(open.clock_in))}), ונמצא/ת במרחק ${w.far.dist >= 1000 ? (w.far.dist / 1000).toFixed(1) + ' ק״מ' : w.far.dist + ' מ׳'} מהסניף.</p>
      <button class="btn sun block" id="lsout">יציאה ממשמרת עכשיו</button>
      <button class="ghost" id="lsstay">אני עדיין במשמרת</button></div>`);
    d.querySelector('#lsout').onclick = async e => {
      e.target.disabled = true;
      const { error } = await sb.from('attendance').update({ clock_out: new Date().toISOString() }).eq('id', open.id);
      d.close(); toast(error ? 'הפעולה נכשלה. נסו מהמסך הראשי.' : `יציאה נרשמה. משמרת של ${fmtDur(minsSince(open.clock_in))}`);
      if (currentRoute() === 'home') renderView();
    };
    d.querySelector('#lsstay').onclick = () => { try { sessionStorage.setItem('left-snooze', Date.now() + 30 * 60000); } catch {} d.close(); };
  } finally { leftCheckBusy = false; }
}

// ---------- אייפון: יצירת PDF ושיתוף (הדפסה / שמירה / וואטסאפ מתפריט השיתוף) ----------
const loadScript = src => new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res();
  const e = document.createElement('script'); e.src = src; e.onload = res; e.onerror = rej; document.head.append(e); });
async function pdfShare(html, title) {
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  toast('מכין PDF…');
  try {
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js');
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
    const box = document.createElement('div'); box.id = 'pdfarea'; box.dir = 'rtl'; box.innerHTML = html;
    document.body.append(box);
    const pages = box.querySelectorAll('.sheet').length ? [...box.querySelectorAll('.sheet')] : [box];
    const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' });
    const W = 210, H = 297, M = 10, cw = W - 2 * M, ch = H - 2 * M;
    let first = true;
    for (const pg of pages) {
      const c = await html2canvas(pg, { scale: 2, backgroundColor: '#ffffff' });
      const pxPerMm = c.width / cw, sliceH = Math.floor(ch * pxPerMm);
      for (let y = 0; y < c.height; y += sliceH) {   // דף ארוך מתחלק לכמה עמודי A4
        const part = document.createElement('canvas'); part.width = c.width; part.height = Math.min(sliceH, c.height - y);
        part.getContext('2d').drawImage(c, 0, y, c.width, part.height, 0, 0, c.width, part.height);
        if (!first) pdf.addPage(); first = false;
        pdf.addImage(part.toDataURL('image/jpeg', 0.92), 'JPEG', M, M, cw, part.height / pxPerMm);
      }
    }
    box.remove();
    const name = (title || 'פידבק').replace(/[\\/:*?"<>|]/g, '-') + '.pdf';
    const file = new File([pdf.output('blob')], name, { type: 'application/pdf' });
    // השיתוף חייב לצאת מלחיצה, לכן חלון קצר עם כפתור
    const d = openDialog(`<div class="card" style="text-align:center"><div style="font-size:2.4rem">📄</div><h2>ה-PDF מוכן</h2>
      <p class="muted" style="margin:0">בתפריט השיתוף בוחרים "הדפסה", "שמירה בקבצים" או וואטסאפ.</p>
      <button class="btn sun block" id="pdfgo">📤 הדפסה / שיתוף</button><button class="ghost" data-close>סגירה</button></div>`);
    d.querySelector('#pdfgo').onclick = async () => {
      try {
        if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: name });
        else location.href = URL.createObjectURL(file);
        d.close();
      } catch (e) { if (e?.name !== 'AbortError') toast('השיתוף נכשל. נסו שוב.'); }
    };
  } catch { document.getElementById('pdfarea')?.remove(); toast('יצירת ה-PDF נכשלה. בדקו חיבור לאינטרנט ונסו שוב.'); }
}

// ---------- אחראית משמרת: משימות, הודעות ודיווחים פתוחים במסך הבית ----------
async function leadHome(view) {
  const [{ data: reps }, map] = await Promise.all([
    sb.from('reports').select('*').eq('status', 'open').neq('kind', 'shortage').order('created_at', { ascending: false }).limit(15), names()]);
  const anchor = view.querySelector('#mytasks');
  if (!anchor || !document.body.contains(view)) return;
  const urls = await photoUrls((reps || []).map(r => r.photo_path));
  anchor.insertAdjacentHTML('beforebegin', `${reps?.length ? `<section class="card"><h2>דיווחים פתוחים</h2><div class="list" id="openreps">${reps.map(r => reportRow(r, map, urls, true)).join('')}</div></section>` : ''}`);
  const box = view.querySelector('#openreps');
  if (box) box.onclick = async e => {
    const b = e.target.closest('[data-handle]'); if (!b) return;
    b.disabled = true;
    const { error } = await sb.from('reports').update({ status: 'handled' }).eq('id', b.dataset.handle);
    toast(error ? 'הפעולה נכשלה' : 'הדיווח סומן כמטופל'); renderView();
  };
}

// ---------- האזור האישי של העובד: היום שלי, הנתונים שלי, הודעה אחרונה ----------
async function myHome(view) {
  const today = todayIL(), wk = weekStartOf(today), month = today.slice(0, 8) + '01';
  const [shifts, map, { data: mine }, { data: done }, { data: att }, { data: msg }] = await Promise.all([
    shiftTypes(), names(),
    sb.from('assignments').select('*').eq('user_id', me.id).gte('day', today).order('day').limit(5),
    sb.from('tasks').select('id', { count: 'exact', head: false }).eq('done_by', me.id).gte('task_date', wk),
    sb.from('attendance').select('clock_in, clock_out').eq('user_id', me.id).gte('clock_in', new Date(Math.min(new Date(month + 'T00:00:00'), new Date(wk + 'T00:00:00'))).toISOString()),
    sb.from('messages').select('*').order('created_at', { ascending: false }).limit(1),
  ]);
  if (currentRoute() !== 'home') return;
  const stOf = id => shifts.find(x => x.id === id);
  const sorted = (mine || []).map(a => ({ a, st: effSt(a, stOf(a.shift_type_id)) })).filter(x => x.st)
    .sort((x, y) => x.a.day.localeCompare(y.a.day) || x.st.start_time.localeCompare(y.st.start_time));
  const todays = sorted.filter(x => x.a.day === today), next = sorted.find(x => x.a.day > today);
  // עם מי אני היום (רק שמות של מי שחופף למשמרת שלי)
  let mates = [];
  if (todays.length) {
    const { data: all } = await sb.from('assignments').select('*').eq('day', today).neq('user_id', me.id);
    mates = [...new Set((all || []).filter(m => todays.some(t => overlaps(effSt(m, stOf(m.shift_type_id)), t.st))).map(m => nameOf(map, m.user_id)))];
  }
  const hrs = (rows, from) => rows.filter(r => new Date(r.clock_in) >= from).reduce((t, r) => t + ((r.clock_out ? new Date(r.clock_out) : new Date()) - new Date(r.clock_in)) / 3600e3, 0);
  const A = att || [];
  const shiftsWeek = A.filter(r => new Date(r.clock_in) >= new Date(wk + 'T00:00:00')).length;
  const when = d => d === addDays(today, 1) ? 'מחר' : dayLabel(d);
  const clock = view.querySelector('#clock');
  if (!clock || !document.body.contains(view) || view.querySelector('.myday')) return;
  // תזכורת אילוצים: רק ביום שני, אם עוד לא הוגשו לשבוע הבא
  const nextWk = addDays(wk, 7);
  if (dowOf(today) === 1) {
    const { data: sub } = await sb.from('availability_weeks').select('user_id').eq('user_id', me.id).eq('week_start', nextWk).maybeSingle();
    if (!sub && document.body.contains(view)) {
      clock.insertAdjacentHTML('afterend', `<section class="card availnag"><div class="row"><div><h2>📅 עוד לא הגשת אילוצים</h2>
        <span class="muted">לשבוע ${dayLabel(nextWk)} · אפשר עד מחר (שלישי) בחצות</span></div>
        <button class="btn" id="availgo">להגשה</button></div></section>`);
      view.querySelector('#availgo').onclick = () => goTo('shifts', 'availf');
    }
  }
  clock.insertAdjacentHTML('afterend', `<section class="card myday">
    <h2>📅 היום שלי</h2>
    ${todays.length ? todays.map(x => `<p class="big">משמרת ${esc(x.st.name)} <b>${hrsLabel(x.st)}</b></p>`).join('')
      + `<p class="muted" style="margin:0">${mates.length ? '👥 איתך היום: <b>' + mates.map(esc).join(', ') + '</b>' : '👤 את/ה לבד במשמרת היום'}</p>`
      : `<p class="big">אין לך משמרת היום 😊</p>`}
    ${next ? `<p class="muted" style="margin:0">המשמרת הבאה: <b>${when(next.a.day)} · ${hrsLabel(next.st)}</b></p>` : (!todays.length ? '<p class="muted" style="margin:0">עוד לא פורסם סידור עם משמרות בשבילך</p>' : '')}
    <a class="linkbtn" href="#shifts">כל המשמרות שלי ←</a></section>`);
  const tasksBox = view.querySelector('#mytasks');
  tasksBox?.insertAdjacentHTML('afterend', `
    <section class="card"><h2>⭐ הנתונים שלי</h2><div class="kpis">
      <div class="kpi"><b>${(done || []).length}</b><span>משימות שביצעתי השבוע</span></div>
      <div class="kpi"><b>${shiftsWeek}</b><span>משמרות שעשיתי השבוע</span></div>
      <div class="kpi"><b>${fmtH(hrs(A, new Date(month + 'T00:00:00')))}</b><span>שעות החודש</span></div></div></section>
    ${msg?.[0] ? `<a class="card msgcard" href="${me.role === 'employee' ? '#chat' : '#messages'}"><h2>💬 הודעה אחרונה</h2><p style="margin:0;white-space:pre-line">${esc(msg[0].body)}</p>
      <span class="muted" style="font-size:.85rem">${esc(nameOf(map, msg[0].sender_id))} · ${fmtTime(msg[0].created_at)}</span></a>` : ''}`);
  // הגדרות חד-פעמיות (התראות, התקנה) – בסוף המסך, כדי שהעיקר יהיה למעלה
  [document.getElementById('pushcard'), document.getElementById('install')?.closest('.card')].forEach(el => el && view.append(el));
}

// ================= ניווט חדש: "עוד" וכפתור ➕ =================
let pendingScroll = null, unreadCount = 0;
const goTo = (route, scrollId) => { pendingScroll = scrollId || null; if (currentRoute() === route) renderView(); else location.hash = route; };
// מסך "ניהול": הכלים לפי נושא, עם מספר היכן שמחכה משהו
function viewManage(view) {
  const G = [['צוות', [['schedule', 'סידור', 'שיבוץ, אילוצים ופרסום'], ['attendance', 'נוכחות', 'כניסות ותיקונים'], ['employees', 'עובדים', 'הרשאות, סיסמאות וסניפים'], ['tasks', 'משימות', 'יצירה ומעקב']]],
    ['משלוחים וסחורה', [['deliv', 'שליחים', 'מעקב ומזומן'], ['returns', 'החזרות', 'איסוף מלקוחות וזיכויים'], ['short', 'מוצרים חסרים', 'מי מחכה ולמה'], ['goods', 'רשימות סחורה', 'מהמחסן לסניף'], ['orders', 'הזמנות', 'ספקים וחוסרים'], ['pmatch', 'זיהוי מוצרים', 'שמות מהחשבוניות']]],
    ['בקרה', [['reports', 'דוחות', 'שעות, ביצוע וייצוא'], ['set', 'הגדרות משמרות', 'שעות וכמה עובדים צריך']]]];
  view.innerHTML = `<h2 class="pagetitle">ניהול</h2>${G.map(([h, T]) => `<section class="mgroup"><h3>${h}</h3><div class="mtiles">${T.map(([r, t, sub]) => `<button class="mtile" data-m="${r}"><b>${t}</b><small>${sub}</small></button>`).join('')}</div></section>`).join('')}
    <button class="ghost block" id="mlogout">יציאה מהחשבון</button>`;
  view.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { const r = b.dataset.m; schedTab = r === 'set' ? 'set' : 'plan'; goTo(r === 'set' ? 'schedule' : r); });
  view.querySelector('#mlogout').onclick = () => sb.auth.signOut();
  Promise.all([managerPending(), fetchTasks(todayIL()).catch(() => []), sb.from('product_aliases').select('id', { count: 'exact', head: true }).eq('state', 'missing')]).then(([P, T, M]) => {
    const N = { pmatch: M.count || 0, schedule: P.gaps.reduce((t, g) => t + g.n, 0) + P.leaves.length + P.swaps, attendance: P.stale.length, deliv: P.late + P.nocour, returns: P.retExc + P.retCredit, short: P.shortLate, goods: P.goods, tasks: T.filter(isLate).length };
    for (const [r, n] of Object.entries(N)) if (n) view.querySelector(`[data-m="${r}"]`)?.insertAdjacentHTML('beforeend', `<em aria-label="${n} מחכים לטיפול">${n}</em>`);
  });
}
function viewMore(view) {
  if (me.role === 'manager') return viewManage(view);
  const T = me.role === 'manager' ? []
    : me.role === 'courier' ? [['hist', '🕘', 'היסטוריה', ''], ['home:pushcard', '🔔', 'התראות', '']]
    : me.role === 'employee'
    ? [['report', '📣', 'דיווח', 'חוסר · תקלה · סחורה'], ['tasks', '✅', 'משימות', ''], ['shifts', '🗓️', 'משמרות', 'שעות ובקשות החלפה'],
       ['shifts:availf', '📅', 'אילוצים', 'עד שלישי בחצות'], ['shifts:leavef', '🏖️', 'חופש / מחלה', ''], ['home:pushcard', '🔔', 'התראות', '']]
    : [['messages', '💬', 'הודעות', ''], ['report', '📣', 'דיווח', 'חוסר · תקלה · סחורה'], ...(isWh() ? [['returns', '↩️', 'החזרות', 'מוצרים מלקוחות']] : []), ['goods', '📋', 'רשימת סחורה', 'מהמחסן לסניף'],
       ['tasks', '✅', 'משימות', ''], ['shifts', '🗓️', 'משמרות', 'שעות ובקשות החלפה'], ['shifts:leavef', '🏖️', 'חופש / מחלה', ''], ['shifts:availf', '📅', 'אילוצים', 'עד שלישי בחצות'], ['home:pushcard', '🔔', 'התראות', '']];
  view.innerHTML = `<section class="tiles">${T.map(([r, i, t, sub]) => `<button class="tile" data-go="${r}" data-tile="${r}"><i>${i}</i>${t}${sub ? `<small>${sub}</small>` : ''}</button>`).join('')}</section>
    <button class="ghost block" id="mlogout">🚪 יציאה מהחשבון</button>`;
  view.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { const [r, sc] = b.dataset.go.split(':'); goTo(r, sc); });
  view.querySelector('#mlogout').onclick = () => sb.auth.signOut();
  updateBadge();
}
function fabSheet() {
  const A = [];
  const emp = me.role === 'employee';
  if (!emp) A.unshift(['ship', '📦', 'משלוח חדש', 'צילום חשבונית למחסן']);
  if (canTasks()) A.push(['task', '✅', 'משימה חדשה', 'לעובד, למשמרת או לכולם'], ['msg', '✉️', 'הודעה לעובדים', '']);
  A.push(['report', '📣', 'דיווח מהחנות', 'חוסר · תקלה · סחורה']);
  if (!emp) A.push(['goods', '📋', 'רשימת סחורה מהמחסן', '']);
  if (me.role !== 'manager') A.push(['leave', '🏖️', 'בקשת חופש / מחלה', '']);
  const d = openDialog(`<div class="card sheetcard"><span class="grab"></span><h2>מה להוסיף?</h2>
    ${A.map(([k, i, t, sub]) => `<button class="act" data-act="${k}"><i>${i}</i><span>${t}${sub ? `<small>${sub}</small>` : ''}</span></button>`).join('')}
    <button class="ghost" data-close>ביטול</button></div>`);
  d.classList.add('sheet');
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  d.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
    const k = b.dataset.act; d.close();
    if (k === 'task') return newTaskDialog(await names(), await shiftTypes(), renderView);
    if (k === 'msg') return messageDialog(await names());
    if (k === 'ship') return goTo('shipnew');
    if (k === 'report') return goTo('report');
    if (k === 'goods') return goTo('goods', 'newgoods');
    if (k === 'leave') return goTo('shifts', 'leavef');
  });
}

// ================= נוכחות: מנהל מוציא ממשמרת ועורך שעות =================
let attWeek = null;
const toIso = (d, t) => new Date(`${d}T${t}`).toISOString();
async function viewAttendance(view, ) {
  attWeek ||= weekStartOf(todayIL());
  const end = addDays(attWeek, 6);
  const [map, br, { data }] = await Promise.all([names(), branches(),
    sb.from('attendance').select('*').gte('clock_in', ilMidnight(attWeek).toISOString()).lt('clock_in', ilMidnight(addDays(end, 1)).toISOString()).order('clock_in')]);
  if (currentRoute() !== 'attendance') return;
  const A = (data || []).filter(a => map[a.user_id]);
  const days = [...new Set(A.map(a => todayIL(new Date(a.clock_in))))];
  view.innerHTML = `<section class="card">
      <div class="row"><button class="ghost" id="awprev" aria-label="שבוע קודם">→</button><h2>🕒 נוכחות ${dayLabel(attWeek)} – ${dayLabel(end)}</h2><button class="ghost" id="awnext" aria-label="שבוע הבא">←</button></div>
      <button class="btn sun" id="aadd">+ הוספת משמרת ידנית</button>
      <p class="muted" style="margin:0">לוחצים על שורה כדי לשנות שעות, להוציא ממשמרת או למחוק.</p></section>
    ${days.length ? days.map(d => `<section class="card"><h2 style="font-size:1rem">${dayLabel(d)}</h2><div class="list">${A.filter(a => todayIL(new Date(a.clock_in)) === d).map(a => `
      <button class="item" data-att="${a.id}"><span class="avatar">${esc(initials(nameOf(map, a.user_id)))}</span>
        <span class="who"><b>${esc(nameOf(map, a.user_id))}</b><span>${hm(a.clock_in)} – ${a.clock_out ? hm(a.clock_out) : 'עכשיו'} · ${fmtDur(((a.clock_out ? new Date(a.clock_out) : new Date()) - new Date(a.clock_in)) / 60000)}${a.branch_id ? ' · ' + esc(br.find(b => b.id === a.branch_id)?.name || '') : ''}</span></span>
        ${a.clock_out ? '' : '<span class="chip ok">במשמרת</span>'}</button>`).join('')}</div></section>`).join('')
      : '<section class="card"><p class="muted" style="margin:0">אין דיווחי נוכחות בשבוע הזה</p></section>'}`;
  view.querySelector('#awprev').onclick = () => { attWeek = addDays(attWeek, -7); renderView(); };
  view.querySelector('#awnext').onclick = () => { attWeek = addDays(attWeek, 7); renderView(); };
  view.querySelector('#aadd').onclick = () => attDialog(null, map, renderView);
  view.querySelectorAll('[data-att]').forEach(b => b.onclick = () => attDialog(A.find(a => a.id == b.dataset.att), map, renderView));
}

function attDialog(a, map, done) {
  const isNew = !a, br = branchCache || [];
  const dIn = a ? todayIL(new Date(a.clock_in)) : todayIL();
  const t = ts => new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' });
  const people = Object.values(map).filter(p => p.active);
  const d = openDialog(`<form class="card" id="af">
    <div class="row"><h2>${isNew ? 'הוספת משמרת ידנית' : '🕒 ' + esc(nameOf(map, a.user_id))}</h2><button type="button" class="ghost" data-close>סגירה</button></div>
    ${isNew ? `<label for="auser">עובד/ת<select id="auser" required><option value="">בחירה</option>${people.map(p => `<option value="${p.id}">${esc(p.full_name)}</option>`).join('')}</select></label>` : ''}
    <label for="adate">תאריך<input id="adate" type="date" required value="${dIn}"></label>
    <div class="hours"><label for="ain">כניסה<input id="ain" type="time" required value="${a ? t(a.clock_in) : '09:00'}"></label>
      <label for="aout">יציאה<input id="aout" type="time" value="${a?.clock_out ? t(a.clock_out) : isNew ? '' : ''}"></label></div>
    ${br.length ? `<label for="abr">סניף<select id="abr"><option value="">–</option>${br.map(b => `<option value="${b.id}" ${a?.branch_id === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></label>` : ''}
    <p class="muted" style="margin:0">${a && !a.clock_out ? 'משאירים "יציאה" ריק אם עדיין במשמרת.' : 'יציאה ריקה = עדיין במשמרת.'}</p>
    <p class="err" id="aerr"></p>
    ${a && !a.clock_out ? '<button type="button" class="btn sun block" id="anow">🚪 הוצאה ממשמרת עכשיו</button>' : ''}
    <button class="btn block" id="asave">שמירה</button>
    ${a ? '<button type="button" class="ghost danger" id="adel">מחיקת הרשומה</button>' : ''}</form>`);
  const q = id => d.querySelector('#' + id), err = m => (q('aerr').textContent = m);
  const finish = (msg) => { d.close(); toast(msg); done(); };
  const nowBtn = q('anow');
  if (nowBtn) nowBtn.onclick = async () => {
    nowBtn.disabled = true;
    const { error } = await sb.from('attendance').update({ clock_out: new Date().toISOString() }).eq('id', a.id);
    error ? (nowBtn.disabled = false, err('הפעולה נכשלה')) : finish(`${nameOf(map, a.user_id)} הוצא/ה מהמשמרת`);
  };
  q('af').onsubmit = async e => {
    e.preventDefault();
    const day = q('adate').value, tin = q('ain').value, tout = q('aout').value;
    if (!day || !tin) return err('צריך תאריך ושעת כניסה');
    if (tout && tout <= tin) return err('שעת היציאה חייבת להיות אחרי הכניסה');
    const row = { clock_in: toIso(day, tin), clock_out: tout ? toIso(day, tout) : null, branch_id: +q('abr')?.value || null };
    if (!tout && day !== todayIL()) return err('משמרת מיום קודם צריכה שעת יציאה');
    q('asave').disabled = true;
    const { error } = isNew
      ? await sb.from('attendance').insert({ ...row, user_id: q('auser').value })
      : await sb.from('attendance').update(row).eq('id', a.id);
    if (error) { q('asave').disabled = false; return err(/one_open|duplicate/.test(error.message) ? 'לעובד/ת כבר יש משמרת פתוחה' : 'השמירה נכשלה'); }
    finish(isNew ? 'המשמרת נוספה' : 'השעות עודכנו');
  };
  const del = q('adel');
  if (del) del.onclick = async () => {
    if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = 'ללחוץ שוב לאישור המחיקה'; return; }
    const { error } = await sb.from('attendance').delete().eq('id', a.id);
    error ? err('המחיקה נכשלה') : finish('הרשומה נמחקה');
  };
}

// ---------- ליקוט בעמוד מלא (במקום חלון קופץ – גלילה רגילה, בלי להיתקע באייפון) ----------
function openPick(id) { try { sessionStorage.setItem('pick-id', id); } catch {} pickId = id; location.hash = 'pick'; }
let pickId = null;
async function viewPick(view) {
  try { pickId ||= +sessionStorage.getItem('pick-id'); } catch {}
  if (!pickId) return goTo('goods');
  const [br, map] = await Promise.all([branches(), names()]);
  if (currentRoute() !== 'pick') return;
  await goodsDialog(pickId, br, map, null, view);
}

// ================= משלוחים: חנות ← מחסן =================
// יום האספקה ברירת מחדל: מחר; שישי/שבת → ראשון (משלוח מחמישי יוצא בראשון)
function nextWorkDay() { const d = new Date(Date.now() + 864e5); while (d.getDay() === 5 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
const SHIP = { pending: ['🔴', 'ממתין להכנה', 'bad'], preparing: ['🟠', 'בהכנה', 'warn'], ready: ['🟢', 'הוכן במחסן', 'ok'] };
let shipTab = 'pending', shipId = null;
const agoShort = ts => { const m = Math.round((Date.now() - new Date(ts)) / 60000);
  return m < 1 ? 'עכשיו' : m < 60 ? `${m} דק׳` : m < 1440 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} שע׳` : `${Math.round(m / 1440)} ימים`; };
// זיהוי שם לקוח מהפתק (Tesseract בטלפון, חינם, בלי שרת). מחפש את השורה שאחרי "לכבוד:".
const OCR_STOP = new Set('לכבוד מספר לקוח עובד סניף כפר תבור חיטים טל בוהדנא והדנא הדנא מקור העתק חשבונית מס קבלה פידבק טלפון'.split(' '));
function pickCustomer(text) {
  const L = text.split('\n'), i = L.findIndex(l => /לכבו|כבוד:/.test(l));
  if (i < 0) return '';
  for (const l of L.slice(i + 1, i + 4)) {
    const w = (l.match(/[\u05d0-\u05ea"'׳״]+/g) || []).map(x => x.replace(/^["'׳״]+|["'׳״]+$/g, '')).filter(x => x.length >= 3 && !OCR_STOP.has(x));
    if (w.length) return w.slice(0, 3).join(' ');
  }
  return '';
}
// טלפון (05X או קווי, לא של החנות) + כתובת: שורה ראשונה רחוב, שנייה יישוב
function parseContact(t) {
  const out = {}, lines = t.split('\n').map(x => x.trim()).filter(Boolean);
  const fix = x => x.replace(/[Oo]/g, '0').replace(/[|Il]/g, '1');
  for (const re of [/0\s?5\d[\s.-]?\d{3}[\s.-]?\d{3,4}/, /0[2-9][\s.-]?\d{7}/]) {
    const m = lines.map(l => fix(l).match(re)).find(Boolean); const d = m?.[0].replace(/\D/g, '');
    if (d && d.length >= 9 && !/^049[56]9/.test(d)) { out.phone = /^05/.test(d) ? d.slice(0, 3) + '-' + d.slice(3) : d.slice(0, 2) + '-' + d.slice(2); break; }
  }
  const heb = l => (l.match(/[א-ת"']{2,}/g) || []).join(' ');
  const okA = l => !/\d{5,}/.test(l.replace(/[\s-]/g, '')) && !/נבחר/.test(l);
  let ai = lines.findIndex(l => okA(l) && /[א-ת]{2,}\s*\d{1,3}\s*\/\s*[א-ת]/.test(l));  // "דולב 10/א"
  if (ai < 0) ai = lines.findIndex(l => okA(l) && /[א-ת]{2,}\s*\d{1,3}(\s|$)/.test(l));
  if (ai >= 0) out.address = lines[ai].match(/[א-ת"' ]*[א-ת]{2,}\s*\d{1,3}\s*\/?\s*[א-ת]?/)[0].trim();
  if (ai < 0) { const hl = lines.filter(l => !/\d{5,}/.test(l.replace(/[\s-]/g, '')) && !/נבחר|פריט/.test(l)).map(heb).filter(x => x.length >= 4);
    if (hl.length >= 2) { out.address = hl[0]; out.city = hl[1]; return out; } }
  const cands = lines.slice(ai + 1).filter(l => !/נבחר/.test(l) && !/\d{5,}/.test(l.replace(/[\s-]/g, ''))).map(heb).filter(x => x.length >= 4);
  if (cands.length) out.city = cands.sort((x, y) => y.replace(/\s/g, '').length - x.replace(/\s/g, '').length)[0];
  return out;
}
let ocrWorker = null;
// תיקון יישוב ורחוב לפי רשימות הלמ"ס הרשמיות (data/places.json, נטען רק בקריאת פתק, בלי שרת)
let placesP = null;
const loadPlaces = () => placesP ||= fetch('data/places.json').then(r => r.json()).catch(() => { placesP = null; return {}; });
const hNorm = t => (t || '').replace(/[ךםןףץ]/g, x => 'כמנפצ'['ךםןףץ'.indexOf(x)]).replace(/[^א-ת]/g, '');
function lev(a, b) { let p = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { const q = [i];
  for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q; } return p[b.length]; }
function simH(t, o) { const x = hNorm(t), y = hNorm(o); if (y.length < 2 || !x) return 0;
  let s = 1 - lev(x, y) / Math.max(x.length, y.length);
  if (y.length >= 4 && x.length > y.length + 1 && x.length <= y.length + 3) s = Math.max(s, 0.97 * (1 - lev(x.slice(0, y.length), y) / y.length), 0.97 * (1 - lev(x.slice(-y.length), y) / y.length));
  return s; }
function bestH(t, list, min, near) { let b = null, bs = min; for (const o of list) { const v = simH(t, o) + (near?.has(o) ? 0.04 : 0); if (v > bs) { bs = v; b = o; } } return [b, bs]; }
async function fixPlace(lines, more) {
  const P = await loadPlaces(), C = Object.keys(P).filter(k => k[0] !== '_'), near = new Set(P._near || []); if (!C.length) return more;
  const L = lines.map(l => l.trim()).filter(Boolean), cityOf = (l, m) => bestH(l.replace(/[\d\/.,+-]+/g, ' ').replace(/^\s*(קיבוץ|מושב|קבוצת)\s+/, ''), C, m, near);
  // שבלונה: רחוב, יישוב, טלפון – היישוב הוא השורה שלפני הטלפון
  let ci = -1, city = null, pi = L.findIndex(l => (l.match(/\d/g) || []).length >= 7);
  if (pi > 0) { const [b] = cityOf(L[pi - 1], 0.62); if (b) { city = b; ci = pi - 1; } }
  if (!city) { const K = L.map((l, i) => { if (/\d{2}/.test(l) || /^לא\s|נבחר|רחוב/.test(l) || i >= (pi < 0 ? 99 : pi)) return null; const [b, v] = cityOf(l, 0.74); return b && { b, v, i }; }).filter(Boolean);
    const pick = K.pop(); if (pick) { city = pick.b; ci = pick.i; } }
  if (!city) { const o = { ...more }; if (!o.city || !C.includes(o.city)) delete o.city; return o; }
  const out = { ...more, city }, sl = ci > 0 ? L[ci - 1] : '';
  if (ci > 0 && /\d{7}/.test(sl.replace(/\D/g, ''))) return out;
  if (!sl || /נבחר|אין\s*רחוב|רחוב$/.test(sl)) { delete out.address; return out; }
  const num = (sl.match(/\d{1,4}(\s*\/\s*[\dא-ת]{1,3})?/) || [''])[0].replace(/\s+/g, ''), txt = sl.replace(/[\d\/]+/g, ' ').replace(/[^א-ת"' ]/g, ' ').trim();
  const [st] = bestH(txt, P[city] || [], 0.55);
  const name = st || txt.split(/\s+/).filter(w => w.length > 1).join(' ');
  if (!st && hNorm(name).length < 3) { delete out.address; return out; }
  out.address = [name, num].filter(Boolean).join(' ') || more.address;
  return out;
}
// השם תמיד מודפס בשורה שמתחת ל"לכבוד:" – מוצאים את המילה, חותכים את השורה שמתחתיה ומגדילים, וקוראים רק אותה
const cleanName = t => { const w = (t.match(/[\u05d0-\u05ea]+["'׳״]?[\u05d0-\u05ea]*/g) || []).filter((x, i, A) => x.length >= 2 && x !== A[i - 1] && !OCR_STOP.has(x)); return w.slice(0, 3).join(' '); };
let ocrDigits = null;
// מוצא את הפתק בתמונה: האזור הבהיר והחסר צבע. אם לא ברור – כל התמונה
function paperBox(img) {
  const full = { x: 0, y: 0, w: img.width, h: img.height };
  try {
    const k = 160 / Math.max(img.width, img.height), w = Math.round(img.width * k), h = Math.round(img.height * k), c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, w, h); const d = x.getImageData(0, 0, w, h).data, on = new Uint8Array(w * h), L = [];
    for (let i = 0; i < w * h; i++) L.push(Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]));
    const top = [...L].sort((a, b) => b - a)[Math.floor(L.length * .05)], th = top * .72;
    for (let i = 0; i < w * h; i++) on[i] = L[i] >= th && Math.max(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) - L[i] < 45 ? 1 : 0;
    const seen = new Uint8Array(w * h); let best = null;  // הגוש הרציף הגדול ביותר
    for (let i = 0; i < w * h; i++) { if (!on[i] || seen[i]) continue; const q = [i]; seen[i] = 1; let n = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
      while (q.length) { const j = q.pop(), a = j % w, b = (j - a) / w; n++; x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b);
        for (const [e, f] of [[a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]]) { const z = f * w + e; if (e >= 0 && e < w && f >= 0 && f < h && on[z] && !seen[z]) { seen[z] = 1; q.push(z); } } }
      if (!best || n > best.n) best = { n, x0, x1, y0, y1 }; }
    if (!best) return full;
    const bw = best.x1 - best.x0 + 1, bh = best.y1 - best.y0 + 1; if (best.n < .08 * w * h || best.n < .45 * bw * bh) return full;
    const px = Math.max(3, bw * .06), py = Math.max(3, bh * .04), X = Math.max(0, best.x0 - px) / k, Y = Math.max(0, best.y0 - py) / k;
    return { x: X, y: Y, w: Math.min(img.width - X, (bw + 2 * px) / k), h: Math.min(img.height - Y, (bh + 2 * py) / k) };
  } catch { return full; }
}
// קריאה חכמה בשרת (מודל ראייה) – אם הוגדר מפתח; אחרת/בכישלון → Tesseract בטלפון
async function ocrSmart(file) {
  try {
    const img = await createImageBitmap(file), b = paperBox(img), k = Math.min(1, 2300 / Math.max(b.w, b.h));  // רק הפתק, בלי השולחן: השורות הקטנות נקראות טוב יותר
    const c = document.createElement('canvas'); c.width = b.w * k; c.height = b.h * k; c.getContext('2d').drawImage(img, b.x, b.y, b.w, b.h, 0, 0, c.width, c.height);
    const image = c.toDataURL('image/jpeg', 0.85).split(',')[1];
    const { data, error } = await sb.functions.invoke('ocr-receipt', { body: { image } });
    if (error || !data || data.error) return null;
    return { name: data.name, phone: data.phone, address: data.street, city: data.city, routing: data.routing, delivery_date: data.delivery_date, cash_due: +data.cash_due || 0, items: data.items || [], smart: true };
  } catch { return null; }
}
async function ocrCustomer(file) {
  const sm = await ocrSmart(file); if (sm && (sm.name || sm.phone)) return sm;
  return ocrLocal(file);
}
async function ocrLocal(file) {
  try {
    if (!window.Tesseract) await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js');
    ocrWorker ||= Tesseract.createWorker('heb', 1, { langPath: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/heb/4.0.0_best_int' });
    const w = await ocrWorker, img = await createImageBitmap(file);
    let fallback = '';
    for (const deg of [0, 5, -5]) {  // צילום קצת עקום – מנסים גם בזווית
      const k = 2200 / img.width, W = img.width * k, H = img.height * k, r = Math.abs(deg) * Math.PI / 180;
      const c = document.createElement('canvas'); c.width = W * Math.cos(r) + H * Math.sin(r); c.height = H * Math.cos(r) + W * Math.sin(r);
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
      x.translate(c.width / 2, c.height / 2); x.rotate(deg * Math.PI / 180); x.drawImage(img, -W / 2, -H / 2, W, H);
      await w.setParameters({ tessedit_pageseg_mode: '3' });
      const { data } = await w.recognize(c, {}, { blocks: true, text: true });
      fallback ||= pickCustomer(data.text || '');
      const words = (data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines.flatMap(l => l.words)));
      const a = words.find(o => /לכבו|כבוד/.test(o.text));
      if (!a) continue;
      const h = a.bbox.y1 - a.bbox.y0, left = Math.max(0, a.bbox.x1 - 14 * h), top = a.bbox.y1 + 0.2 * h;
      const cw = Math.min(14 * h, a.bbox.x1) + 0.8 * h, ch = 2.6 * h, z = 160 / ch;
      const cc = document.createElement('canvas'); cc.width = cw * z; cc.height = 160;
      const cx = cc.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cc.width, cc.height);
      cx.filter = 'grayscale(1)'; cx.drawImage(c, left, top, cw, ch, 0, 0, cc.width, cc.height);
      await w.setParameters({ tessedit_pageseg_mode: '7' });
      const name = cleanName((await w.recognize(cc)).data.text);
      // מתחת לשם (אותה שבלונה בכל הפתקים): רחוב, יישוב, טלפון – כל שורה נחתכת ונקראת לבד
      const got = [], ll = Math.max(0, a.bbox.x1 - 16 * h), lw = a.bbox.x1 + 0.8 * h - ll;
      const L = (data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines)).filter(l => l.bbox.y0 > top + 1.6 * h && l.bbox.y0 < top + 9 * h)
        .sort((u, v) => u.bbox.y0 - v.bbox.y0).filter((l, i, A) => !i || l.bbox.y0 - A[i - 1].bbox.y0 > 0.6 * h).slice(0, 4);
      for (const l of L) {  // כל שורה מתחת לשם נחתכת ונקראת לבד
        const lh = l.bbox.y1 - l.bbox.y0, pad = 0.3 * lh, lt = l.bbox.y0 - pad, lz = 110 / (lh + 2 * pad);
        const lc = document.createElement('canvas'); lc.width = lw * lz; lc.height = 110;
        const lx = lc.getContext('2d'); lx.fillStyle = '#fff'; lx.fillRect(0, 0, lc.width, lc.height);
        lx.filter = 'grayscale(1)'; lx.drawImage(c, ll, lt, lw, lh + 2 * pad, 0, 0, lc.width, lc.height);
        let t = (await w.recognize(lc)).data.text.trim(); if (/פריט|כמות|מחיר/.test(t)) break;
        if ((t.match(/\d/g) || []).length >= 3 || (t.match(/[א-ת]/g) || []).length < 3) {  // שורת טלפון – קריאה חוזרת במודל האנגלי (מדויק בספרות), ספרות בלבד
          ocrDigits ||= Tesseract.createWorker('eng', 1, { langPath: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int' }).then(async d => { await d.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789- ' }); return d; });
          const d = await (await ocrDigits).recognize(lc).then(r => r.data.text.trim(), e => { console.warn('ocr digits', e); ocrDigits = null; return ''; }); if (/0\s?5\d[\s-]?\d{6,7}|0[2-9][\s-]?\d{7}/.test(d)) t = d; }
        got.push(t.replace(/[|=%_~]/g, ' '));
      }
      let more = parseContact(got.join('\n'));
      if (!more.phone) try {  // טלפון לא נמצא בשורות – קריאת כל הגוש שמתחת לשם בספרות בלבד
        const bh = 7.5 * h, bz = Math.min(3, 1400 / lw), bc = document.createElement('canvas'); bc.width = lw * bz; bc.height = bh * bz;
        const bx = bc.getContext('2d'); bx.fillStyle = '#fff'; bx.fillRect(0, 0, bc.width, bc.height); bx.filter = 'grayscale(1)';
        bx.drawImage(c, ll, top + 1.4 * h, lw, bh, 0, 0, bc.width, bc.height);
        const dw = await (ocrDigits ||= Tesseract.createWorker('eng', 1, { langPath: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int' }).then(async d => { await d.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789- ' }); return d; }));
        await dw.setParameters({ tessedit_pageseg_mode: '6' }); const ph = parseContact((await dw.recognize(bc)).data.text).phone; await dw.setParameters({ tessedit_pageseg_mode: '7' });
        if (ph) more.phone = ph;
      } catch { ocrDigits = null; }
      more = await fixPlace(got, more);
      await w.setParameters({ tessedit_pageseg_mode: '3' });
      // ניתוב (כמה יעדים) – אם מופיע בפתק: כל שורה מתחת ל"ניתוב" נקראת לבד, טלפונים במודל הספרות
      let rw = words.find(o => /ניתו|יתוב/.test(o.text)), skip = 0, routing = '';
      if (rw) {
        const rh = rw.bbox.y1 - rw.bbox.y0, rl = Math.max(0, rw.bbox.x1 - 24 * rh), rwid = rw.bbox.x1 + 0.8 * rh - rl, out = [];
        const RL = (data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines)).filter(l => l.bbox.y0 > rw.bbox.y1 - 0.3 * rh)
          .sort((u, v) => u.bbox.y0 - v.bbox.y0).filter((l, i, A) => !i || l.bbox.y0 - A[i - 1].bbox.y0 > 0.6 * rh).slice(0, 10);
        await w.setParameters({ tessedit_pageseg_mode: '7' });
        for (const l of RL) {
          const lh = l.bbox.y1 - l.bbox.y0, pad = 0.3 * lh, lz = 110 / (lh + 2 * pad);
          const lc = document.createElement('canvas'); lc.width = rwid * lz; lc.height = 110;
          const lx = lc.getContext('2d'); lx.fillStyle = '#fff'; lx.fillRect(0, 0, lc.width, lc.height);
          lx.filter = 'grayscale(1)'; lx.drawImage(c, rl, l.bbox.y0 - pad, rwid, lh + 2 * pad, 0, 0, lc.width, lc.height);
          let t = (await w.recognize(lc)).data.text.trim(); if (/פידבק|מקבוצ|בע"מ/.test(t)) break;
          if ((t.match(/\d/g) || []).length >= 5) try {
            ocrDigits ||= Tesseract.createWorker('eng', 1, { langPath: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int' }).then(async d => { await d.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789- ' }); return d; });
            const ph = parseContact((await (await ocrDigits).recognize(lc)).data.text).phone; if (ph) t = t.replace(/[\d\s.-]{6,}/, ' ' + ph + ' ');
          } catch { ocrDigits = null; }
          t = t.replace(/[|=%_~₪]/g, ' ').replace(/\s+/g, ' ').trim();
          if (skip && (/\d+\/\d+|נית|יתוב/.test(t) || [more.address, more.city, name].some(v => v && v.slice(0, 4) === t.slice(0, 4)) || out.length === 0 && t.length < 25 && /^[א-ת\s"'\d,.-]+$/.test(t) && !out.length && skip++ < 3)) continue;
          if (t.length > 2) out.push(t);
        }
        routing = out.join('\n');
      }
      await w.setParameters({ tessedit_pageseg_mode: '3' });
      if (name) return { name, ...more, routing };
    }
    return { name: fallback };
  } catch (e) { console.warn('ocr', e); }
  return {};
}
async function uploadShipPhoto(file) {
  const blob = await compressImage(file);
  const path = `${me.id}/shipments/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;
  const { error } = await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' });
  if (error) throw new Error('העלאת התמונה נכשלה. נסו שוב.');
  return path;
}
// צפייה בתמונה במסך מלא, כמו בוואטסאפ: לחיצה כפולה מגדילה במקום שנלחץ (ושוב – מקטינה),
// צביטה בשתי אצבעות להגדלה, גרירה להזזה כשמוגדל, החלקה הצידה לתמונה הבאה, החלקה למטה/✕ לסגירה
function imageViewer(list, start = 0) {
  let i = start, sc = 1, tx = 0, ty = 0, rot = 0;
  const d = document.createElement('div'); d.className = 'imgviewer';
  d.innerHTML = `<div class="ivbar"><button type="button" data-x aria-label="סגירה">✕</button><span></span><button type="button" data-r aria-label="סיבוב">⟳</button></div><img alt="">`;
  document.body.append(d); document.body.classList.add('inviewer');
  const img = d.querySelector('img'), cnt = d.querySelector('.ivbar span');
  const apply = (anim) => { img.style.transition = anim ? 'transform .2s' : 'none'; img.style.transform = `translate(${tx}px,${ty}px) scale(${sc}) rotate(${rot}deg)`; };
  const show = () => { sc = 1; tx = ty = 0; rot = 0; img.src = list[i]; cnt.textContent = list.length > 1 ? `${i + 1} / ${list.length}` : ''; apply(); };
  const close = () => { d.remove(); document.body.classList.remove('inviewer'); removeEventListener('popstate', close); };
  history.pushState({ iv: 1 }, ''); addEventListener('popstate', close);
  d.querySelector('[data-x]').onclick = () => history.back();
  d.querySelector('[data-r]').onclick = () => { rot = (rot + 90) % 360; apply(true); };
  const clamp = () => { if (sc <= 1) { sc = 1; tx = ty = 0; return; } const mx = (sc - 1) * innerWidth / 2 + 40, my = (sc - 1) * innerHeight / 2 + 40; tx = Math.max(-mx, Math.min(mx, tx)); ty = Math.max(-my, Math.min(my, ty)); };
  const zoomAt = (x, y, ns) => { const cx = x - innerWidth / 2, cy = y - innerHeight / 2; tx = cx - (cx - tx) * ns / sc; ty = cy - (cy - ty) * ns / sc; sc = ns; clamp(); };
  const pts = new Map(); let lastTap = 0, start0 = null, pinch0 = null, moved = false;
  d.addEventListener('pointerdown', e => {
    if (e.target.closest('.ivbar')) return;
    d.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = false;
    if (pts.size === 1) start0 = { x: e.clientX, y: e.clientY, tx, ty };
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = { dist: Math.hypot(a.x - b.x, a.y - b.y), sc, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; }
  });
  d.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2 && pinch0) {
      const [a, b] = [...pts.values()]; moved = true;
      zoomAt(pinch0.mx, pinch0.my, Math.max(1, Math.min(6, pinch0.sc * Math.hypot(a.x - b.x, a.y - b.y) / pinch0.dist))); apply();
    } else if (pts.size === 1 && start0) {
      const dx = e.clientX - start0.x, dy = e.clientY - start0.y;
      if (Math.abs(dx) + Math.abs(dy) > 8) moved = true;
      if (sc > 1) { tx = start0.tx + dx; ty = start0.ty + dy; clamp(); } else { tx = dx; ty = Math.max(0, dy); }
      apply();
    }
  });
  const up = e => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size === 1) { const [p] = [...pts.values()]; start0 = { x: p.x, y: p.y, tx, ty }; pinch0 = null; return; }
    if (pts.size) return;
    pinch0 = null;
    if (sc === 1 && start0 && moved) {  // לא מוגדל: החלקה לתמונה אחרת או למטה לסגירה
      const dx = e.clientX - start0.x, dy = e.clientY - start0.y;
      if (dy > 120 && Math.abs(dy) > Math.abs(dx)) return history.back();
      if (Math.abs(dx) > 70 && list.length > 1) { i = (i + (dx < 0 ? 1 : -1) + list.length) % list.length; return show(); }
      tx = ty = 0; apply(true); return;
    }
    if (!moved) {  // לחיצה כפולה: הגדלה במקום שנלחץ / חזרה לגודל רגיל
      const now = Date.now();
      if (now - lastTap < 320) { if (sc > 1) { sc = 1; tx = ty = 0; } else zoomAt(e.clientX, e.clientY, 2.8); apply(true); lastTap = 0; }
      else lastTap = now;
    }
  };
  d.addEventListener('pointerup', up); d.addEventListener('pointercancel', up);
  show();
}
function openShip(id) { shipId = id; try { sessionStorage.setItem('ship-id', id); } catch {} goTo('shipview'); }

async function viewShip(view) {
  const since = new Date(Date.now() - 14 * 864e5).toISOString();
  const [map, br, { data }, { data: tasks }, { data: RT }, { data: SO }] = await Promise.all([names(), branches(),
    sb.from('shipments').select('*').or(`status.neq.ready,done_at.gte."${since}"`).order('created_at', { ascending: false }).limit(200),
    sb.from('shipment_tasks').select('shipment_id, required, done_at'),
    sb.from('returns').select('shipment_id').gte('created_at', new Date(Date.now() - 60 * 864e5).toISOString()),
    sb.from('shipment_shortages').select('shipment_id, product, mode').eq('status', 'open')]);
  if (currentRoute() !== 'ship') return;
  const hasRet = new Set((RT || []).map(r => r.shipment_id));
  const S = (data || []).filter(x => !x.held), cnt = k => S.filter(x => x.status === k).length;
  const list = S.filter(x => x.status === shipTab).sort((a, b) => shipTab === 'ready' ? b.done_at.localeCompare(a.done_at) : a.created_at.localeCompare(b.created_at));
  const urls = await photoUrls(list.map(x => x.photos[0]));
  const openOf = id => (tasks || []).filter(t => t.shipment_id === id && !t.done_at).length;
  view.innerHTML = `
    <section class="card"><div class="row"><h2>📦 משלוחים</h2><button class="btn sun" id="shnew">+ משלוח חדש</button></div>${me.role === 'manager' ? '<a class="btn ghost block" href="#deliv">🛵 שליחים – מעקב, מפה, מזומן</a>' : ''}${isWh() ? '<a class="btn ghost block" href="#returns">↩️ החזרות מלקוחות</a>' : ''}<a class="btn ghost block" href="#short">⏳ מוצרים חסרים${SO?.length ? ` <b class="shortn">${SO.length}</b>` : ''}</a>
      <div class="seg seg3">${Object.entries(SHIP).map(([k, [i]]) => `<button class="${k === shipTab ? 'on' : ''}" data-tab="${k}">${i} ${{ pending: 'חדשים', preparing: 'בהכנה', ready: 'בוצעו' }[k]} <b>${cnt(k)}</b></button>`).join('')}</div></section>
    ${list.length ? `<section class="shiplist">${list.map(x => { const o = openOf(x.id);
      return `<button class="shipcard ${x.status}${x.external ? ' ext' : ''}" data-ship="${x.id}">
        ${urls[x.photos[0]] ? `<img src="${esc(urls[x.photos[0]])}" alt="">` : '<span class="noimg">📄</span>'}
        <span class="who"><b>${x.customer_name ? esc(x.customer_name) : '#' + x.id} · ${esc(br.find(b => b.id === x.branch_id)?.name || 'סניף')}${x.correction_of ? ' · 🔁 תיקון' : ''}</b>
          ${x.external ? '<span class="extbadge">🚚 משלוח חיצוני</span>' : ''}${brTag(x)}${hasRet.has(x.id) ? '<span class="retbadge">↩️ איסוף מהלקוח</span>' : ''}${x.followup_of ? '<span class="shortbadge">השלמת מוצר חסר</span>' : ''}${(SO || []).some(h => h.shipment_id === x.id && h.mode === 'job') ? '<span class="shortbadge">⏳ ממתין למוצר</span>' : (SO || []).some(h => h.shipment_id === x.id) ? '<span class="shortbadge">⏳ משלוח חלקי</span>' : ''}${cashTag(x)}
          ${x.city || x.address || x.phone ? `<span>${[x.address, x.city].filter(Boolean).map(esc).join(', ') ? '📍 ' + [x.address, x.city].filter(Boolean).map(esc).join(', ') : ''}${x.phone ? ' · 📞 <span dir="ltr">' + esc(x.phone) + '</span>' : ''}</span>` : ''}
          <span>${esc(nameOf(map, x.created_by))} · ${x.status === 'ready' ? 'הוכן ' + fmtTime(x.done_at) + ' ע״י ' + esc(nameOf(map, x.done_by)) : 'לפני ' + agoShort(x.created_at)}</span>
          <span>${x.invoice_no ? '🧾 ' + esc(x.invoice_no) + ' · ' : ''}${x.photos.length} 📷${x.delivery_date ? ' · אספקה ' + dayLabel(x.delivery_date) : ''}${x.status === 'preparing' ? ' · 👤 ' + esc(nameOf(map, x.claimed_by)) : ''}</span>
          ${x.notes ? `<span class="note">⚠️ הערה: ${esc(x.notes)}</span>` : ''}</span>
        ${o ? `<span class="chip bad">${o} הערות</span>` : ''}</button>`; }).join('')}</section>`
      : `<section class="card"><p class="muted" style="margin:0">${shipTab === 'pending' ? 'אין משלוחים שממתינים 🎉' : shipTab === 'preparing' ? 'אין משלוחים בהכנה' : 'אין משלוחים שבוצעו ב-14 הימים האחרונים'}</p></section>`}`;
  view.querySelector('#shnew').onclick = () => goTo('shipnew');
  view.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { shipTab = b.dataset.tab; renderView(); });
  view.querySelectorAll('[data-ship]').forEach(b => b.onclick = () => openShip(+b.dataset.ship));
}

// משלוח חדש (או רשומת תיקון): צילום/גלריה, כמה תמונות, הכול חוץ מתמונה – לא חובה
let shipCorrection = null;
async function viewShipNew(view) {
  const corr = shipCorrection; shipCorrection = null;
  const [br, { data: open }] = await Promise.all([branches(), sb.from('attendance').select('branch_id').eq('user_id', me.id).is('clock_out', null).maybeSingle()]);
  if (currentRoute() !== 'shipnew') return;
  const files = []; let reading = null;  // המוצרים מהפתק: נשמרים ברקע אחרי השליחה, בלי שהעובדת מחכה
  const defBranch = corr?.branch_id || open?.branch_id || br[0]?.id;
  view.innerHTML = `<form class="card shipform" id="sf">
    <div class="row"><h2>${corr ? `🔁 רשומת תיקון למשלוח #${corr.id}` : '📦 משלוח חדש למחסן'}</h2><button type="button" class="ghost" id="sfback">→ חזרה</button></div>
    ${corr ? '<label for="sreason">מה מתקנים? (חובה)<textarea id="sreason" rows="2" required placeholder="למשל: חסר מוצר, צריך להחליף שק"></textarea></label>' : ''}
    <div class="shots" id="sshots"><label class="shot add" for="sfile">📷<span>צילום / גלריה</span></label></div>
    <input id="sfile" type="file" accept="image/*" multiple hidden>
    <label for="sbr">סניף<select id="sbr">${br.map(b => `<option value="${b.id}" ${b.id === defBranch ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></label>
    <label for="scust">שם לקוח <small class="muted" id="socr"></small><input id="scust" autocomplete="off" value="${esc(corr?.customer_name || '')}" placeholder="נקרא אוטומטית מהפתק"></label>
    <label for="scash">💵 לגבות במזומן ₪ <small class="muted">(ריק = שולם)</small><input id="scash" type="number" inputmode="decimal" min="0" step="0.01" placeholder="שולם"></label>
    <label for="sdate">📅 יום אספקה<input id="sdate" type="date" value="${corr?.delivery_date || nextWorkDay()}"></label>
    <details class="fold"><summary><b>פרטים נוספים (לא חובה)</b></summary>
      <div class="grid2"><label for="sinv">מספר חשבונית<input id="sinv" inputmode="numeric" value="${esc(corr?.invoice_no || '')}"></label>
        </div>
      <label for="snotes">הנחיות למחסן<textarea id="snotes" rows="2" placeholder="למשל: ללקוח קבוע, להכין עד 14:00"></textarea></label>
      <div id="stasks" class="list"></div>
      <div class="row"><input id="stask" placeholder="הערה לביצוע, למשל: להוסיף חטיף מתנה" style="flex:1"><button type="button" class="ghost" id="staskadd">+ הוספה</button></div>
    </details>
    <label class="exttoggle brtoggle" for="sbrq"><input type="checkbox" id="sbrq" ${corr?.to_branch ? 'checked' : ''}> 🏪 לסניף (הלקוח אוסף משם)</label>
    <div id="sdel" class="list"></div>
    <label for="sroute">🧭 ניתוב – הוראות הגעה לשליח<textarea id="sroute" rows="3" placeholder="אם יש – מועתק אוטומטית מהפתק"></textarea></label>
    <label class="exttoggle rettoggle" for="sret"><input type="checkbox" id="sret"> ↩️ לאסוף מוצר מהלקוח</label>
    <div id="srets" class="list" hidden></div>
    <label class="exttoggle" for="sext"><input type="checkbox" id="sext" ${corr?.external ? 'checked' : ''}> 🚚 משלוח חיצוני</label>
    <p class="err" id="serr"></p>
    <button class="btn sun block big" id="ssend">📤 שליחה למחסן</button></form>`;
  const q = id => view.querySelector('#' + id), tasks = [];
  q('sfback').onclick = () => history.length > 1 ? history.back() : goTo('ship');
  const paintShots = () => {
    q('sshots').innerHTML = files.map((f, i) => `<span class="shot"><img src="${f.url}" alt=""><button type="button" data-rmf="${i}" aria-label="הסרה">✕</button></span>`).join('')
      + '<label class="shot add" for="sfile">📷<span>' + (files.length ? 'עוד תמונה' : 'צילום / גלריה') + '</span></label>';
    q('sshots').querySelectorAll('[data-rmf]').forEach(b => b.onclick = () => { if (b.dataset.rmf === '0') reading = null; files.splice(+b.dataset.rmf, 1); paintShots(); });
  };
  const keep = {};  // סימון וביטול "חיצוני" לא מוחק טלפון וכתובת
  const toBr = () => q('sbrq').checked && !q('sext').checked;
  const paintDel = () => { const ext = q('sext').checked, tb = toBr(); for (const id of ['sphone', 'scity', 'saddr', 'sto']) if (q(id)) keep[id] = q(id).value;
    q('sbrq').closest('label').hidden = ext; q('sroute').closest('label').hidden = tb;
    q('sdel').innerHTML = ext ? '' : tb ? `<label for="sto">לאיזה סניף?<select id="sto">${br.map(b => `<option value="${b.id}" ${b.id === +(keep.sto || corr?.to_branch || defBranch) ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></label>
      <label for="sphone">טלפון לקוח<input id="sphone" type="tel" inputmode="tel" value="${esc((keep.sphone ?? corr?.phone) || '')}"></label>
      <p class="muted" style="margin:0">השליח ייסע לסניף ולא לכתובת שבפתק. אם הלקוח משלם בסניף, למחוק את הסכום ב"לגבות במזומן".</p>` : `<div class="grid2"><label for="sphone">טלפון לקוח<input id="sphone" type="tel" inputmode="tel" value="${esc((keep.sphone ?? corr?.phone) || '')}"></label>
      <label for="scity">יישוב<input id="scity" value="${esc((keep.scity ?? corr?.city) || '')}"></label></div>
      <label for="saddr">כתובת (רחוב, מספר, דירה)<input id="saddr" value="${esc((keep.saddr ?? corr?.address) || '')}" placeholder="אפשר להשלים אחר כך"></label>`; };
  paintDel();
  const rets = [], blank = () => ({ kind: 'credit', product: '', qty: 1, reason: '', other: '' });
  const paintRets = () => { const ext = q('sext').checked || q('sbrq').checked, on = q('sret').checked && !ext;
    q('sret').closest('label').hidden = ext; q('srets').hidden = !on; if (on && !rets.length) rets.push(blank());
    q('srets').innerHTML = !on ? '' : rets.map((r, i) => `<fieldset class="retrow"><legend>מוצר ${i + 1} לאיסוף</legend>
      <label for="rk${i}">סוג ההחזרה<select id="rk${i}" data-f="kind" data-i="${i}">${Object.entries(RKIND).map(([k, t]) => `<option value="${k}" ${r.kind === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label for="rp${i}">איזה מוצר?<input id="rp${i}" data-f="product" data-i="${i}" maxlength="200" value="${esc(r.product)}" placeholder="למשל: מזון לכלב 15 ק״ג"></label>
      <div class="grid2"><label for="rq${i}">כמות<input id="rq${i}" data-f="qty" data-i="${i}" type="number" inputmode="numeric" min="1" max="999" value="${esc(r.qty)}"></label>
      <label for="rr${i}">סיבת האיסוף<select id="rr${i}" data-f="reason" data-i="${i}"><option value="">— לבחור —</option>${RREASON.map(t => `<option ${r.reason === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
      ${r.reason === 'אחר' ? `<label for="ro${i}">מה הסיבה?<input id="ro${i}" data-f="other" data-i="${i}" maxlength="250" value="${esc(r.other)}"></label>` : ''}
      ${rets.length > 1 ? `<button type="button" class="ghost danger" data-rmr="${i}">הסרת המוצר</button>` : ''}</fieldset>`).join('') + '<button type="button" class="ghost block" id="sretadd">+ עוד מוצר לאיסוף</button>'; };
  q('srets').oninput = q('srets').onchange = e => { const f = e.target.dataset.f; if (!f) return; const r = rets[+e.target.dataset.i]; r[f] = e.target.value; if (f === 'reason' && e.type === 'change') paintRets(); };
  q('srets').onclick = e => { if (e.target.id === 'sretadd') { rets.push(blank()); paintRets(); } else if (e.target.dataset.rmr) { rets.splice(+e.target.dataset.rmr, 1); paintRets(); } };
  q('sret').onchange = paintRets; q('sext').onchange = q('sbrq').onchange = () => { paintDel(); paintRets(); };
  q('scust').oninput = () => { q('scust').dataset.typed = 1; q('socr').textContent = ''; };
  q('sfile').onchange = e => {
    const first = !files.length;
    for (const f of e.target.files) files.push({ f, url: URL.createObjectURL(f) }); e.target.value = ''; paintShots();
    if (first && files.length && ['scust', 'sphone', 'saddr'].some(id => q(id) && !q(id).value.trim())) {  // קריאת שם הלקוח מהפתק – בטלפון, חינם
      q('socr').textContent = '🔍 קורא את הפתק…';
      const job = ocrCustomer(files[0].f); reading = job.then(r => r?.items || [], () => []);
      job.then(r => {
        if (!view.isConnected) return;
        const set = (id, v) => { const el = q(id); if (v && el && !el.value.trim()) el.value = v; };
        if (!q('scust').dataset.typed) set('scust', r.name);
        for (const [id, v] of [['sphone', r.phone], ['saddr', r.address], ['scity', r.city]]) q(id) ? set(id, v) : (keep[id] ||= v || '');  // השדה מוסתר (לסניף/חיצוני): נשמר למקרה שיבטלו
        set('sroute', r.routing);
        if (r.cash_due > 0 && q('scash') && !q('scash').value) q('scash').value = r.cash_due;
        if (r.delivery_date && r.delivery_date >= todayIL() && q("sdate")) q("sdate").value = r.delivery_date;  // תאריך מ"נתונים למשלוח" גובר על ברירת המחדל
        const f = [r.name && 'שם', r.phone && 'טלפון', r.address && 'כתובת', r.city && 'יישוב', r.routing && 'ניתוב', r.delivery_date && 'תאריך', r.cash_due > 0 && 'מזומן', r.items?.length && 'מוצרים'].filter(Boolean);
        q('socr').textContent = f.length ? `✨ זוהה מהפתק: ${f.join(', ')} – לבדוק` : 'לא הצלחתי לקרוא את הפתק – לצלם ישר וקרוב';
      });
    } else if (first && files.length) reading = ocrSmart(files[0].f).then(r => r?.items || [], () => []);  // השדות כבר מלאים: קוראים רק את המוצרים
  };
  const paintTasks = () => { q('stasks').innerHTML = tasks.map((t, i) => `<div class="item" style="cursor:default"><span class="who"><b>${esc(t.body)}</b></span>
      <label class="check" for="sreq-${i}"><input type="checkbox" id="sreq-${i}" data-req="${i}" ${t.required ? 'checked' : ''}> חובה</label>
      <button type="button" class="ghost danger" data-rmt="${i}" aria-label="הסרה">✕</button></div>`).join('');
    q('stasks').querySelectorAll('[data-req]').forEach(c => c.onchange = () => (tasks[+c.dataset.req].required = c.checked));
    q('stasks').querySelectorAll('[data-rmt]').forEach(b => b.onclick = () => { tasks.splice(+b.dataset.rmt, 1); paintTasks(); }); };
  const addTask = () => { const v = q('stask').value.trim(); if (!v) return; tasks.push({ body: v, required: true }); q('stask').value = ''; paintTasks(); };
  q('staskadd').onclick = addTask;
  q('stask').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addTask(); } };
  q('sf').onsubmit = async e => {
    e.preventDefault();
    const err = m => (q('serr').textContent = m), btn = q('ssend');
    if (!files.length && !corr) return err('צריך לצרף לפחות תמונה אחת של החשבונית או הפתק');
    const wantRet = q('sret').checked && !q('sext').checked && !toBr();
    if (wantRet) for (const [i, r] of rets.entries()) {
      if (!r.product.trim()) return err(`מוצר ${i + 1} לאיסוף: צריך לכתוב איזה מוצר`);
      if (!Number.isInteger(+r.qty) || +r.qty < 1 || +r.qty > 999) return err(`מוצר ${i + 1} לאיסוף: צריך כמות תקינה (1–999)`);
      if (!r.reason || (r.reason === 'אחר' && !r.other.trim())) return err(`מוצר ${i + 1} לאיסוף: צריך סיבה`);
    }
    const inv = q('sinv').value.trim();
    if (inv && !btn.dataset.sure) {  // חשבונית כפולה
      const { data: dup } = await sb.from('shipments').select('id, created_at').eq('invoice_no', inv).gte('created_at', new Date(Date.now() - 60 * 864e5).toISOString()).limit(1);
      if (dup?.length && !corr) { btn.dataset.sure = 1; return err(`⚠️ חשבונית ${inv} כבר נשלחה (משלוח #${dup[0].id}, ${fmtTime(dup[0].created_at)}). ללחוץ שוב כדי לשלוח בכל זאת.`); }
    }
    err('');
    btn.disabled = true; btn.textContent = 'שולח…';
    try {
      const photos = [];
      for (const x of files) photos.push(await uploadShipPhoto(x.f));
      const row = { branch_id: +q('sbr').value || null, created_by: me.id, photos, customer_name: q('scust').value.trim() || null, external: q('sext').checked, phone: q('sphone')?.value.trim() || null, city: q('scity')?.value.trim() || null, address: q('saddr')?.value.trim() || null, routing: q('sroute').value.trim() || null, cash_due: +q('scash').value > 0 ? +q('scash').value : null, invoice_no: inv || null, delivery_date: q('sdate').value || null,
        notes: q('snotes').value.trim() || null, correction_of: corr?.id || null, correction_reason: corr ? q('sreason').value.trim() : null,
        ...(toBr() ? { to_branch: +q('sto').value } : {}),
        sent_from: await (async () => { try { return (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.endpoint || null; } catch { return null; } })() };
      const { data: sh, error } = await sb.from('shipments').insert(row).select('id').single();
      if (error) throw error;
      if (wantRet) {  // בלי האיסוף המשלוח לא יוצא: אם הרישום נכשל, מבטלים את המשלוח ומנסים שוב
        const { error: re } = await sb.rpc('returns_add', { p_shipment: sh.id, p_items: rets.map(r => ({ kind: r.kind, product: r.product.trim(), qty: +r.qty, reason: r.reason === 'אחר' ? r.other.trim() : r.reason })) });
        if (re) { await sb.from('shipments').delete().eq('id', sh.id); throw re; }
      }
      if (tasks.length) await sb.from('shipment_tasks').insert(tasks.map(t => ({ ...t, shipment_id: sh.id, created_by: me.id })));
      if (reading) reading.then(L => saveItems(sh.id, L));
      toast(corr ? 'רשומת התיקון נשלחה למחסן' : 'המשלוח נשלח למחסן 📦'); shipTab = 'pending'; goTo('ship');
    } catch { btn.disabled = false; btn.textContent = '📤 שליחה למחסן'; err('השליחה נכשלה. בדקו חיבור ונסו שוב.'); }
  };
}

// ================= מוצרים מהחשבונית (שכבת עזר; הצילום הוא מקור האמת) =================
let matcherP = null;
async function matcher(force) {
  if (force) matcherP = null;
  return matcherP ||= (async () => { const P = await products(!!force); return buildMatcher(P); })();
}
const aliasList = async () => { try { return await allRows(() => sb.from('product_aliases').select('id, key, raw, product_id, size, state')); } catch { return []; } };
async function saveItems(shipment, L) {  // רץ ברקע אחרי השליחה. כישלון כאן לא נוגע במשלוח
  if (!L?.length) return;
  try { const [M, A] = await Promise.all([matcher(), aliasList()]);
    const rows = L.slice(0, 60).map(x => { const m = M.match(x.name, A); return { raw: String(x.name).slice(0, 200), qty: x.qty, product_id: m.product_id ?? null, size: m.size ?? null, how: m.how, options: (m.options || []).map(o => ({ product_id: o.product_id, size: o.size, score: o.score })) }; });
    await sb.rpc('items_save', { p_shipment: shipment, p_items: rows });
  } catch (e) { console.warn('items', e); }
}
const itemName = (P, id, size) => { const p = P.find(x => x.id === id); return p ? p.name + (size ? ' · ' + sizeLabel(size, p.unit) : '') : 'מוצר שהוסר מהקטלוג'; };
const itemQty = i => i.qty == null ? '?' : +i.qty;
function itemsBox(I, P, locked) {
  const L = (I || []).filter(i => i.kind === 'product'), G = (I || []).filter(i => i.kind === 'gift'), todo = L.filter(i => i.status !== 'matched' && i.status !== 'missing').length, can = !locked && isWh();
  if (!L.length && !G.length) return '';
  return `<section class="itbox"><div class="row"><h3>מוצרים בחשבונית</h3>${todo ? `<span class="chip warnc">${todo} לא זוהו</span>` : '<span class="chip ok">הכול זוהה</span>'}</div>
    <p class="muted ithint">רק לעזרה. מה שקובע הוא הצילום.</p>
    ${L.map(i => `<div class="itrow ${i.status}">${can ? `<button type="button" class="itq" data-iq="${i.id}" aria-label="תיקון כמות, עכשיו ${itemQty(i)}">${itemQty(i)}</button>` : `<b class="itq">${itemQty(i)}</b>`}
      <span class="itn">${i.status === 'matched' ? `<b>${esc(itemName(P, i.product_id, i.size))}</b>` : `<b>${esc(i.raw)}</b><small>${i.status === 'missing' ? 'לא נמצא בקטלוג, להכין לפי הצילום' : 'לא זוהה, להכין לפי הצילום'}</small>`}</span>
      ${i.status !== 'matched' && can ? `<button type="button" class="ghost" data-ip="${i.id}">בחירה</button>` : ''}</div>`).join('')}
    ${G.length ? `<p class="itgift">${G.map(g => `${esc(g.raw.replace(/\s*1 גרם|\s*בקופסה/g, ''))} × ${itemQty(g)}`).join(' · ')}</p>` : ''}</section>`;
}
function bindItems(view, I, locked) {
  if (locked) return;
  view.querySelectorAll('[data-ip]').forEach(b => b.onclick = () => { const i = I.find(x => x.id == b.dataset.ip);
    pickProductDialog(i.raw, i.options, (pid, size, force) => sb.rpc('item_resolve', { p_item: i.id, p_product: pid, p_size: size, p_force: force }), renderView); });
  view.querySelectorAll('[data-iq]').forEach(b => b.onclick = () => { const i = I.find(x => x.id == b.dataset.iq);
    const d = openDialog(`<form class="card" method="dialog"><h2>כמות המוצר</h2><p class="muted" style="margin:0">${esc(i.raw)}</p><label for="iqv">כמה כתוב בחשבונית?<input id="iqv" type="number" inputmode="numeric" min="1" max="9999" value="${i.qty == null ? '' : +i.qty}"></label>
      <p class="muted" style="margin:0">זו כמות המוצר, לא מספר החבילות לשליח.</p><p class="err" id="iqe"></p><div class="row"><button type="button" class="ghost" data-close>ביטול</button><button class="btn" id="iqok">שמירה</button></div></form>`);
    d.querySelector('#iqok').onclick = async e => { e.preventDefault(); const n = +d.querySelector('#iqv').value; if (!(n > 0)) return (d.querySelector('#iqe').textContent = 'צריך כמות גדולה מאפס');
      const { error } = await sb.rpc('item_qty', { p_item: i.id, p_qty: n }); if (error) return (d.querySelector('#iqe').textContent = error.message); d.close(); renderView(); }; });
}
// חלון אחד לכולם: עד שלוש הצעות, חיפוש בקטלוג, או "לא בקטלוג". save(product, size, force) מחזיר {error}
async function pickProductDialog(raw, options, save, done, extra = '') {
  const P = await products(), idx = searchIndex(P), O = (options || []).filter(o => P.some(p => p.id === o.product_id)).slice(0, 3);
  const d = openDialog(`<div class="card sheetcard"><span class="grab"></span><h2>איזה מוצר זה?</h2><p class="itraw">${esc(raw)}</p>
    <div class="list" id="pkl">${O.map((o, i) => `<button type="button" class="act" data-o="${i}"><span>${esc(itemName(P, o.product_id, o.size))}</span></button>`).join('') || '<p class="muted" style="margin:0">אין הצעה בטוחה. אפשר לחפש בקטלוג.</p>'}</div>
    <label for="pks">חיפוש בקטלוג<input id="pks" autocomplete="off" placeholder="למשל: הילס מיני עוף"></label><div class="list" id="pkr"></div>
    ${extra}<p class="err" id="pker"></p><div id="pkf"></div>
    <button type="button" class="ghost block" id="pkm">המוצר לא בקטלוג</button><button type="button" class="ghost block" data-close>לא עכשיו</button></div>`);
  d.classList.add('sheet'); d.addEventListener('click', e => { if (e.target === d) d.close(); });
  const q = id => d.querySelector('#' + id); let busy = false;
  const go = async (pid, size, force = false) => { if (busy) return; busy = true; q('pker').textContent = ''; q('pkf').innerHTML = '';
    const { error } = await save(pid, size, force, d); busy = false;
    if (!error) { d.close(); toast(pid ? 'נשמר. בפעם הבאה יזוהה לבד' : 'סומן כחסר בקטלוג'); return done?.(); }
    q('pker').textContent = navigator.onLine ? error.message : 'אין אינטרנט, לא נשמר'; 
    if (error.code === 'PT409' && me.role === 'manager') { q('pkf').innerHTML = '<button type="button" class="ghost danger block" id="pkfb">הקטלוג שגוי, לאשר בכל זאת</button>'; q('pkfb').onclick = () => go(pid, size, true); }
    q('pker').scrollIntoView({ block: 'nearest' }); };
  q('pkl').onclick = e => { const b = e.target.closest('[data-o]'); if (b) go(O[+b.dataset.o].product_id, O[+b.dataset.o].size ?? null); };
  q('pks').oninput = () => { const v = q('pks').value.trim(); q('pkr').innerHTML = v.length < 2 ? '' : searchProducts(idx, v, 6).map(p => `<button type="button" class="act" data-p="${p.id}"><span>${esc(p.name)}</span></button>`).join('') || '<p class="muted" style="margin:0">לא נמצא בקטלוג</p>'; };
  q('pkr').onclick = e => { const z = e.target.closest('[data-z]'), b = e.target.closest('[data-p]'); if (z) return go(+z.dataset.pid, z.dataset.z);
    if (!b) return; const p = P.find(x => x.id == b.dataset.p); if (!p.sizes?.length) return go(p.id, null); if (p.sizes.length === 1) return go(p.id, p.sizes[0]);
    q('pkr').innerHTML = `<b>${esc(p.name)}, איזה גודל?</b><div class="sizes">${sortSizes(p.sizes).map(z => `<button type="button" class="sz" data-pid="${p.id}" data-z="${esc(z)}">${esc(sizeLabel(z, p.unit))}</button>`).join('')}</div>`; };
  q('pkm').onclick = () => go(null, null);
}

// מסך מנהל: מה מחכה, מה נלמד, היסטוריה וייבוא מהקופה
let pmTab = 'wait', pmImport = null;
async function viewMatch(view) {
  const since = new Date(Date.now() - 60 * 864e5).toISOString();
  const [P, A, I, { data: H }, N] = await Promise.all([products(true), aliasList(), allRows(() => sb.from('shipment_items').select('id, shipment_id, raw, key, status, how, options, created_at').eq('kind', 'product').gte('created_at', since)), sb.from('product_alias_log').select('*').order('id', { ascending: false }).limit(200), names()]);
  if (currentRoute() !== 'pmatch') return; matcherP = null;
  const W = new Map(); for (const i of I) if (i.status !== 'matched') { const w = W.get(i.key) || { raw: i.raw, options: i.options, n: 0, st: i.status, ship: i.shipment_id }; w.n++; w.ship = i.shipment_id; W.set(i.key, w); }
  for (const a of A) if (a.state === 'missing' && !W.has(a.key)) W.set(a.key, { raw: a.raw, options: [], n: 0, st: 'missing' });
  const wait = [...W.values()].sort((a, b) => b.n - a.n), ok = A.filter(a => a.state === 'approved'), auto = I.filter(i => i.status === 'matched' && i.how !== 'staff').length, staff = I.filter(i => i.status === 'matched' && i.how === 'staff').length, pc = n => I.length ? Math.round(n / I.length * 100) + '%' : '0%';
  const TB = [['wait', 'מחכים', wait.length], ['ok', 'נלמדו', ok.length], ['log', 'היסטוריה', ''], ['imp', 'ייבוא מהקופה', '']];
  const ACT = { approve: 'אושרה', change: 'תוקנה', missing: 'סומן כחסר', remove: 'נמחקה', import: 'יובאה' }, CF = { species: 'סוג חיה', brand: 'מותג', medical: 'מזון רפואי', weight: 'משקל' };
  view.innerHTML = `<section class="card"><h2>זיהוי מוצרים</h2>
      <p class="muted" style="margin:0">${I.length ? `ב-60 הימים האחרונים: ${I.length} שורות. זוהו לבד ${pc(auto)}, נבחרו ע״י עובד ${pc(staff)}, לא זוהו ${pc(I.length - auto - staff)}.` : 'עוד לא נקראו חשבוניות.'}</p>
      <div class="pmtabs">${TB.map(([k, t, n]) => `<button data-pt="${k}" class="${pmTab === k ? 'on' : ''}" aria-pressed="${pmTab === k}">${t}${n !== '' ? ` <b>${n}</b>` : ''}</button>`).join('')}</div></section><section class="card" id="pmb"></section>`;
  view.querySelectorAll('[data-pt]').forEach(b => b.onclick = () => { pmTab = b.dataset.pt; renderView(); });
  const box = view.querySelector('#pmb'), set = (raw, note) => (pid, size, force) => sb.rpc('alias_set', { p_raw: raw, p_product: pid, p_size: size, p_state: pid ? 'approved' : 'missing', p_force: force, p_note: note || null });
  if (pmTab === 'wait') {
    box.innerHTML = wait.map((w, i) => `<div class="itrow"><span class="itn"><b>${esc(w.raw)}</b><small>${w.st === 'missing' ? 'סומן כחסר בקטלוג' : 'לא זוהה'}${w.n ? ` · ${w.n === 1 ? 'פעם אחת' : w.n + ' פעמים'}` : ''}</small>${w.ship ? `<button class="linkbtn" data-rship="${w.ship}">לצילום במשלוח #${w.ship}</button>` : ''}</span><button class="ghost" data-w="${i}">בחירה</button></div>`).join('') || '<p class="muted" style="margin:0">אין שמות שמחכים</p>';
    box.querySelectorAll('[data-w]').forEach(b => b.onclick = async () => { const w = wait[+b.dataset.w], M = await matcher(); pickProductDialog(w.raw, w.options?.length ? w.options : M.match(w.raw).options, set(w.raw), renderView); });
    box.querySelectorAll('[data-rship]').forEach(b => b.onclick = () => openShip(+b.dataset.rship));
  } else if (pmTab === 'ok') {
    box.innerHTML = `<label for="pmq">חיפוש<input id="pmq" type="search" autocomplete="off" placeholder="שם מהחשבונית או מהקטלוג"></label><div id="pml"></div>`;
    const paint = () => { const v = normTxt(box.querySelector('#pmq').value), L = ok.map(a => ({ a, n: itemName(P, a.product_id, a.size) })).filter(x => !v || v.split(' ').every(w => normTxt(x.a.raw + ' ' + x.n).includes(w))).sort((x, y) => y.a.id - x.a.id);
      box.querySelector('#pml').innerHTML = L.slice(0, 60).map(({ a, n }) => `<div class="itrow"><span class="itn"><b>${esc(a.raw)}</b><small>${esc(n)}</small></span><button class="ghost" data-a="${a.id}">תיקון</button></div>`).join('') + (L.length > 60 ? `<p class="muted">ועוד ${L.length - 60}. אפשר לחפש.</p>` : '') || '<p class="muted">לא נמצאו התאמות</p>'; };
    paint(); box.querySelector('#pmq').oninput = paint;
    box.querySelector('#pml').onclick = async e => { const b = e.target.closest('[data-a]'); if (!b) return; const a = ok.find(x => x.id == b.dataset.a), M = await matcher(), mine = (H || []).filter(h => h.key === a.key);
      let note; await pickProductDialog(a.raw, M.rank(a.raw).slice(0, 3).map(o => ({ product_id: o.product.id, size: o.size })), (pid, size, force, d) => set(a.raw, d.querySelector('#pmn').value.trim())(pid, size, force), renderView,
        `<p style="margin:0">עכשיו: <b>${esc(itemName(P, a.product_id, a.size))}</b></p><label for="pmn">סיבת התיקון (לא חובה)<input id="pmn" maxlength="250"></label>${mine.length ? `<details><summary class="muted">היסטוריה (${mine.length})</summary>${mine.map(logRow).join('')}</details>` : ''}<button type="button" class="ghost danger block" id="pmdel">מחיקת ההתאמה</button>`);
      const del = document.querySelector('#pmdel'); del.onclick = async () => { if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = 'ללחוץ שוב לאישור המחיקה'; return; }
        const { error } = await sb.rpc('alias_set', { p_raw: a.raw, p_state: 'remove', p_note: document.querySelector('#pmn').value.trim() || null }); if (error) return toast(error.message); del.closest('dialog').close(); toast('ההתאמה נמחקה'); renderView(); }; };
  } else if (pmTab === 'log') box.innerHTML = (H || []).map(logRow).join('') || '<p class="muted" style="margin:0">אין שינויים עדיין</p>';
  else paintImport(box, P, A);
  function logRow(h) { return `<div class="itrow"><span class="itn"><b>${esc(h.raw)}</b><span>${ACT[h.action]}${h.old_product ? `: ${esc(h.old_product)} ← ${esc(h.new_product || 'בלי התאמה')}` : h.new_product ? ': ' + esc(h.new_product) : ''}</span>
    <small>${esc(nameOf(N, h.actor))} · ${fmtTime(h.at)}${h.lines ? ` · ${h.lines === 1 ? "עודכנה שורה אחת" : `עודכנו ${h.lines} שורות`}` : ''}${h.forced ? ` · אושר למרות סתירה ב${CF[h.forced] || h.forced}` : ''}${h.note ? ' · ' + esc(h.note) : ''}</small></span></div>`; }
}
// ---------- ייבוא מהקופה: אקסל, CSV או הדבקה ----------
async function sheetRows(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf[0] === 0x50 && buf[1] === 0x4b) {  // xlsx = קובץ zip
    const v = new DataView(buf.buffer), dec = new TextDecoder(); let e = buf.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw 0;
    const F = {}; let o = v.getUint32(e + 16, true);
    for (let n = v.getUint16(e + 10, true); n--;) { const nl = v.getUint16(o + 28, true); F[dec.decode(buf.subarray(o + 46, o + 46 + nl))] = [v.getUint16(o + 10, true), v.getUint32(o + 20, true), v.getUint32(o + 42, true)]; o += 46 + nl + v.getUint16(o + 30, true) + v.getUint16(o + 32, true); }
    const get = async k => { const f = F[k]; if (!f) return null; const s = f[2] + 30 + v.getUint16(f[2] + 26, true) + v.getUint16(f[2] + 28, true), d = buf.subarray(s, s + f[1]);
      const t = f[0] ? await new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : dec.decode(d); return new DOMParser().parseFromString(t, 'text/xml'); };
    const ss = await get('xl/sharedStrings.xml'), S = ss ? [...ss.getElementsByTagName('si')].map(x => [...x.getElementsByTagName('t')].map(t => t.textContent).join('')) : [];
    const sh = await get(Object.keys(F).filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1))[0]);
    return [...sh.getElementsByTagName('row')].map(r => { const out = []; for (const c of r.getElementsByTagName('c')) { const col = [...(c.getAttribute('r') || '').replace(/\d/g, '')].reduce((t, x) => t * 26 + x.charCodeAt(0) - 64, 0) - 1, val = c.getElementsByTagName('v')[0]?.textContent ?? '';
      out[col < 0 ? out.length : col] = c.getAttribute('t') === 's' ? S[+val] : c.getAttribute('t') === 'inlineStr' ? c.textContent : val; } return Array.from(out, x => x ?? ''); });
  }
  let t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { t = new TextDecoder('windows-1255').decode(buf); }
  return textRows(t);
}
function textRows(t) {
  t = t.replace(/^\uFEFF/, ''); const h = t.slice(0, t.search(/\r?\n|$/)), sep = h.includes('\t') ? '\t' : (h.split(';').length > h.split(',').length ? ';' : ','), R = [[]]; let c = '', q = false;
  for (let i = 0; i < t.length; i++) { const x = t[i]; if (q) { if (x === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += x; }
    else if (x === '"' && !c) q = true; else if (x === sep) { R.at(-1).push(c); c = ''; } else if (x === '\n') { R.at(-1).push(c.replace(/\r$/, '')); c = ''; R.push([]); } else c += x; }
  R.at(-1).push(c.replace(/\r$/, '')); return R.filter(r => r.some(x => x.trim()));
}
function paintImport(box, P, A) {
  if (!pmImport) {
    box.innerHTML = `<h3 style="margin:0">רשימת מוצרים מהקופה</h3><p style="margin:0">מייצאים מהקופה את רשימת המוצרים לאקסל, עם אותם שמות שמודפסים בחשבונית. כל שם שמתאים בוודאות לקטלוג יישמר, ואת השאר אפשר לאשר כאן.</p>
      <label for="pmf">קובץ אקסל או CSV<input id="pmf" type="file" accept=".xlsx,.csv,.txt,.tsv"></label><label for="pmt">או הדבקה מאקסל<textarea id="pmt" rows="4"></textarea></label><p class="err" id="pme"></p><button class="btn" id="pmgo">בדיקת הרשימה</button><p class="muted" style="margin:0">הבדיקה לא משנה כלום. הקטלוג עצמו לא משתנה גם אחרי הייבוא.</p>`;
    const q = id => box.querySelector('#' + id);
    q('pmgo').onclick = async () => { let R; try { R = q('pmf').files[0] ? await sheetRows(q('pmf').files[0]) : textRows(q('pmt').value); } catch { return (q('pme').textContent = 'לא הצלחתי לקרוא את הקובץ. אפשר לשמור אותו כ-CSV ולנסות שוב.'); }
      if (!R.length) return (q('pme').textContent = 'צריך לבחור קובץ או להדביק רשימה');
      const nm = c => /^(שם|תיאור|תאור|פריט)( ה?(פריט|מוצר))?$|^(product )?name$/i.test(c.trim()); let hr = R.slice(0, 10).findIndex(r => r.some(nm)), col = hr >= 0 ? R[hr].findIndex(nm) : -1;
      if (col < 0) { const w = Math.max(...R.map(r => r.length)), he = i => R.reduce((t, r) => t + (r[i]?.match(/[א-ת]/g)?.length || 0), 0); col = Array.from({ length: w }, (_, i) => i).sort((a, b) => he(b) - he(a))[0]; }
      const L = [...new Set(R.slice(hr + 1).map(r => (r[col] || '').trim()).filter(x => x.length > 2 && x.length <= 200 && itemKind(x) === 'product'))]; if (!L.length) return (q('pme').textContent = 'לא מצאתי עמודה עם שמות מוצרים');
      if (L.length > 5000) return (q('pme').textContent = 'עד 5,000 מוצרים בכל פעם');
      const M = await matcher(), res = { sure: [], sug: [], none: [], known: 0 }; q('pmgo').disabled = true;
      for (let i = 0; i < L.length; i++) { const m = M.match(L[i], A.filter(a => a.key.length)); if (m.how === 'alias') res.known++; else if (m.status === 'matched') res.sure.push({ raw: L[i], product_id: m.product_id, size: m.size ?? null }); else if (m.options?.length) res.sug.push({ raw: L[i], options: m.options }); else res.none.push(L[i]);
        if (i % 40 === 39) { q('pmgo').textContent = `בודק ${i + 1} מתוך ${L.length}…`; await new Promise(r => setTimeout(r)); if (!box.isConnected) return; } }
      pmImport = { ...res, total: L.length }; paintImport(box, P, A); };
    return;
  }
  const M = pmImport;
  box.innerHTML = `<div class="row"><h3 style="margin:0">${M.total} מוצרים ברשימה</h3><button class="ghost" id="pmx">רשימה אחרת</button></div>
    ${M.known ? `<p style="margin:0">${M.known} כבר נלמדו.</p>` : ''}
    ${M.sure.length ? `<p style="margin:0"><b>${M.sure.length}</b> מתאימים בוודאות לקטלוג.</p><details><summary>לראות את הרשימה</summary>${M.sure.map(x => `<div class="itrow"><span class="itn"><b>${esc(x.raw)}</b><small>${esc(itemName(P, x.product_id, x.size))}</small></span></div>`).join('')}</details><button class="btn block" id="pms">שמירת ${M.sure.length} התאמות</button>` : ''}<p class="err" id="pme"></p>
    ${M.sug.length ? `<h3>${M.sug.length} צריכים בחירה</h3>${M.sug.slice(0, 30).map((x, i) => `<div class="itrow"><span class="itn"><b>${esc(x.raw)}</b><small>אולי: ${esc(itemName(P, x.options[0].product_id, x.options[0].size))}</small></span><button class="ghost" data-s="${i}">בחירה</button></div>`).join('')}${M.sug.length > 30 ? `<p class="muted">מוצגים 30 הראשונים.</p>` : ''}` : ''}
    ${M.none.length ? `<details><summary>${M.none.length} לא נמצאו בקטלוג</summary>${M.none.slice(0, 200).map(x => `<div class="itrow"><span class="itn">${esc(x)}</span></div>`).join('')}</details>` : ''}`;
  box.querySelector('#pmx').onclick = () => { pmImport = null; paintImport(box, P, A); };
  const sv = box.querySelector('#pms'); if (sv) sv.onclick = async () => { sv.disabled = true; let ok = 0, bad = 0; const n = M.sure.length;
    while (M.sure.length) { sv.textContent = `שומר ${n - M.sure.length} מתוך ${n}…`; const { data, error } = await sb.rpc('aliases_import', { p_rows: M.sure.slice(0, 100) }); if (error) { sv.disabled = false; sv.textContent = 'לנסות שוב'; return (box.querySelector('#pme').textContent = error.message); } ok += data.added; bad += data.rejected; M.known += data.added + data.existing; M.sure.splice(0, 100); }
    toast(`נשמרו ${ok} התאמות${bad ? `, ${bad} נדחו בגלל סתירה` : ''}`); renderView(); };
  box.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { const x = M.sug[+b.dataset.s]; pickProductDialog(x.raw, x.options, (pid, size, force) => sb.rpc('alias_set', { p_raw: x.raw, p_product: pid, p_size: size, p_state: pid ? 'approved' : 'missing', p_force: force }), () => { M.sug.splice(M.sug.indexOf(x), 1); M.known++; paintImport(box, P, A); }); });
}

// פרטי משלוח: תמונות גדולות, הנחיות, הערות ✅, לקיחת אחריות, סיום ונעילה
async function viewShipView(view) {
  try { shipId ||= +sessionStorage.getItem('ship-id'); } catch {}
  if (!shipId) return goTo('ship');
  const [map, br, { data: x }, { data: tasks }, { data: fixes }, { data: RT }, { data: IT }, PR, { data: SH }, { data: JB }] = await Promise.all([names(), branches(),
    sb.from('shipments').select('*').eq('id', shipId).maybeSingle(),
    sb.from('shipment_tasks').select('*').eq('shipment_id', shipId).order('created_at'),
    sb.from('shipments').select('id, status, created_at').eq('correction_of', shipId),
    sb.from('returns').select('*').eq('shipment_id', shipId).order('id'),
    sb.from('shipment_items').select('*').eq('shipment_id', shipId).order('line_no'), products(),
    sb.from('shipment_shortages').select('*').or(`shipment_id.eq.${shipId},followup_id.eq.${shipId}`).order('id'),
    sb.from('delivery_jobs').select('*').eq('shipment_id', shipId).maybeSingle()]);
  if (currentRoute() !== 'shipview') return;
  if (!x) { view.innerHTML = '<section class="card"><p class="muted">המשלוח לא נמצא</p></section>'; return; }
  const urls = await photoUrls(x.photos);
  const locked = x.status === 'ready', mine = x.claimed_by === me.id, T = tasks || [];
  const openReq = T.filter(t => t.required && !t.done_at).length;
  const canTick = isWh() && !locked && (x.status !== 'preparing' || mine || me.role === 'manager');
  const [ic, label, cls] = x.held ? ['⏳', 'ממתין למוצר', 'warnc'] : SHIP[x.status], own = (SH || []).filter(h => h.shipment_id === x.id), openS = own.filter(h => h.status === 'open'), paused = openS.some(h => h.mode === 'job'), at = JB || x, moved = JB && jobAddr(JB) !== jobAddr(x);  // היעד העדכני אצל השליח
  view.innerHTML = `<section class="card shipview">
    <div class="row"><button class="ghost" id="svback">→ חזרה</button><span class="chip ${cls}">${ic} ${label}</span></div>
    ${x.external ? '<p class="extbadge big">🚚 משלוח חיצוני</p>' : ''}${at.to_branch ? `<p class="brbadge big">🏪 לסניף ${esc(at.city || '')}</p>` : ''}
    <h2>${x.customer_name ? esc(x.customer_name) + ' <small class="muted">#' + x.id + '</small>' : 'משלוח #' + x.id} · ${esc(br.find(b => b.id === x.branch_id)?.name || 'סניף')}</h2>
    ${x.correction_of ? `<p class="att brand" style="margin:0">🔁 רשומת תיקון למשלוח <a href="#" data-goto="${x.correction_of}">#${x.correction_of}</a>${x.correction_reason ? ' · ' + esc(x.correction_reason) : ''}</p>` : ''}
    ${x.followup_of ? `<p class="att brand" style="margin:0">השלמת מוצר חסר מהמשלוח <a href="#" data-goto="${x.followup_of}">#${x.followup_of}</a></p>` : ''}
    <p class="muted" style="margin:0">נשלח ע״י <b>${esc(nameOf(map, x.created_by))}</b> · ${fmtTime(x.created_at)}${x.invoice_no ? ' · 🧾 ' + esc(x.invoice_no) : ''}${x.delivery_date && !x.held ? ' · אספקה ' + dayLabel(x.delivery_date) : ''}</p>
    <div class="bigshots">${x.photos.map(p => urls[p] ? `<button type="button" class="shotbtn" data-view="${esc(urls[p])}"><img src="${esc(urls[p])}" alt="צילום חשבונית"></button>` : '').join('') || '<p class="muted">אין תמונות</p>'}</div>
    ${x.photos.length ? '<p class="muted" style="margin:0;font-size:.85rem">לחיצה על תמונה פותחת אותה במסך מלא · לחיצה כפולה מגדילה · אפשר לגרור ולהגדיל באצבעות</p>' : ''}
    ${x.phone || jobAddr(at) ? `<div class="row" style="flex-wrap:wrap;gap:8px">${jobAddr(at) ? `<span>📍 <b>${esc(jobAddr(at))}</b></span>` : ''}
      ${x.phone ? `<a class="btn sun" href="tel:${esc(x.phone)}" dir="ltr">📞 ${esc(x.phone)}</a>` : ''}${jobAddr(at) ? `<a class="btn ghost" target="_blank" rel="noopener" href="${wazeOf(at, br)}">🧭 Waze</a>` : ''}</div>` : ''}
    ${moved ? `<p class="att warn" style="margin:0"><span>היעד השתנה אחרי ההכנה. בפתק: ${esc(jobAddr(x)) || 'בלי כתובת'}</span></p>` : ''}
    ${x.notes ? `<div class="shipnote"><b>⚠️ הערה למשלוח</b>${esc(x.notes)}</div>` : ''}
    ${x.routing && !moved ? `<div class="shipnote routenote"><b>🧭 ניתוב – הוראות הגעה</b>${esc(x.routing).replace(/\n/g, "<br>")}</div>` : ""}
    ${shortNote(own)}${openS.length ? tellBox(x, openS, map) : ''}
    ${itemsBox(IT, PR, locked)}
    ${retNote(RT)}
    <h3>הערות לביצוע ${openReq ? `<span class="chip bad">${openReq} חובה פתוחות</span>` : T.length ? '<span class="chip ok">הכול טופל</span>' : ''}</h3>
    <div class="list" id="svtasks">${T.map(t => `<div class="item stask ${t.done_at ? 'done' : ''}" style="cursor:default">
      ${canTick ? `<button class="tick ${t.done_at ? 'on' : ''}" data-tick="${t.id}" aria-label="סימון">${t.done_at ? '✓' : ''}</button>` : `<span class="tick ${t.done_at ? 'on' : ''}">${t.done_at ? '✓' : ''}</span>`}
      <span class="who"><b>${esc(t.body)}${t.required ? '' : ' <small class="muted">(לא חובה)</small>'}</b>
        <span>${t.done_at ? `טופל ע״י ${esc(nameOf(map, t.done_by))} · ${fmtTime(t.done_at)}` : `נוסף ע״י ${esc(nameOf(map, t.created_by))}`}</span></span></div>`).join('') || '<p class="muted" style="margin:0">אין הערות</p>'}</div>
    ${locked ? '' : `<div class="row"><input id="svtask" placeholder="הוספת הערה לביצוע" style="flex:1"><button class="ghost" id="svadd">+ הוספה</button></div>`}
    <p class="err" id="sverr"></p>
    <div class="shipactions">
      ${x.held ? `<p class="att warn" style="margin:0">המשלוח מחכה למוצר, ולא עובר לשליח.</p>${isWh() ? '<button class="btn block big" id="svarr">המוצר הגיע</button>' : ''}` : ''}
      ${x.status === 'pending' && !x.held && isWh() ? '<button class="btn sun block big" id="svclaim">🙋 אני מכין/ה את המשלוח</button>' : ''}
      ${x.status === 'pending' && !x.held && !isWh() ? '<p class="att bad" style="margin:0">🔴 ממתין שהמחסן יתחיל להכין</p>' : ''}
      ${x.status === 'preparing' && !(mine || me.role === 'manager') ? `<p class="att warn" style="margin:0">🟠 בהכנה אצל ${esc(nameOf(map, x.claimed_by))} מ-${hm(x.claimed_at)}</p>` : ''}
      ${!locked && !x.held && isWh() && (x.status === 'pending' || mine || me.role === 'manager') ? `<button class="btn block big" id="svdone" ${openReq ? 'disabled' : ''}>הוכן במחסן ✅</button>${openReq ? '<p class="muted" style="margin:0;text-align:center">אפשר לסיים אחרי שכל הערות החובה מסומנות</p>' : ''}<button class="ghost block big" id="svshort">⏳ חסר מוצר</button>` : ''}
      ${x.status === 'preparing' && (mine || me.role === 'manager') ? '<button class="ghost block" id="svrelease">↩️ שחרור – מישהו אחר יכין</button>' : ''}
      ${locked ? `<p class="att ok" style="margin:0"><span>🔒 הוכן במחסן ע״י <b>${esc(nameOf(map, x.done_by))}</b> · ${fmtTime(x.done_at)}<br><small>הרשומה נעולה. "הוכן במחסן" לא אומר שהמשלוח נמסר ללקוח.</small></span></p>` : ''}
      ${paused ? `<p class="att warn" style="margin:0">המשלוח ירד מהרשימה של השליח ומחכה למוצר.</p>${isWh() ? '<button class="btn block big" id="svarr">המוצר הגיע</button>' : ''}` : JB?.delivery_date && JB.status !== 'cancelled' && JB.delivery_date !== x.delivery_date ? `<p class="att warn" style="margin:0"><span>יום האספקה השתנה: <b>${dayLabel(JB.delivery_date)}</b></span></p>` : ''}
      ${locked && !paused && me.role === 'manager' && JB && JB.status !== 'delivered' ? `<button class="ghost block" id="svpost">${JB.status === 'cancelled' ? 'החזרת המשלוח לשליח' : 'דחיית המשלוח'}</button>` : ''}
      ${me.role === 'manager' && !x.external && (locked ? JB && JB.status !== 'delivered' : true) ? '<button class="ghost block" id="svdest">שינוי יעד</button>' : ''}
      ${locked && me.role === 'manager' ? '<button class="ghost block" id="svfix">🔁 יצירת רשומת תיקון</button>' : ''}
      ${(fixes || []).length ? `<p class="muted" style="margin:0">תיקונים: ${fixes.map(f => `<a href="#" data-goto="${f.id}">#${f.id}</a> (${SHIP[f.status][1]})`).join(', ')}</p>` : ''}
      ${x.status === 'pending' && (x.created_by === me.id || me.role === 'manager') ? '<button class="ghost danger block" id="svdel">ביטול המשלוח</button>' : ''}
    </div></section>`;
  const q = id => view.querySelector('#' + id), err = m => (q('sverr').textContent = m);
  const act = async (b, fn, ok) => { if (!b) return; b.onclick = async () => { b.disabled = true; const e = await fn(); if (e) { b.disabled = false; return err(e.message || e); } if (ok) toast(ok); renderView(); }; };
  q('svback').onclick = () => goTo('ship');
  const shots = [...view.querySelectorAll('[data-view]')].map(b => b.dataset.view);
  view.querySelectorAll('[data-view]').forEach((b, i) => b.onclick = () => imageViewer(shots, i));
  view.querySelectorAll('[data-goto]').forEach(a => a.onclick = e => { e.preventDefault(); shipId = +a.dataset.goto; try { sessionStorage.setItem('ship-id', shipId); } catch {} renderView(); });
  bindItems(view, IT, locked);
  act(q('svclaim'), async () => { const { data, error } = await sb.from('shipments').update({ status: 'preparing' }).eq('id', x.id).eq('status', 'pending').select('id');
    return error || (!data?.length ? 'מישהו אחר כבר לקח את המשלוח' : null); }, 'המשלוח אצלך 🟠');
  if (q('svdone')) q('svdone').onclick = () => readyDialog(x);
  if (q('svshort')) q('svshort').onclick = () => shortDialog(x, openReq);
  if (q('svpost')) q('svpost').onclick = () => postponeDialog(JB);
  if (q('svdest')) q('svdest').onclick = () => destDialog({ ...at, shipment_id: x.id }, RT);
  if (q('svarr')) q('svarr').onclick = () => arrivedDialog(openS.map(h => ({ ...h, s: x })));
  if (openS.length) { q('swa').onclick = () => openWa(x.phone, q('stxt').value.trim());
    act(q('stold'), async () => (await sb.rpc('shortage_told', { p_ship: x.id })).error, 'נרשם שהלקוח עודכן'); }
  act(q('svrelease'), async () => (await sb.from('shipments').update({ status: 'pending' }).eq('id', x.id)).error, 'המשלוח שוחרר');
  const del = q('svdel');
  if (del) del.onclick = async () => { if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = 'ללחוץ שוב לאישור הביטול'; return; }
    const { error } = await sb.from('shipments').delete().eq('id', x.id); if (error) return err('הביטול נכשל'); toast('המשלוח בוטל'); goTo('ship'); };
  const fix = q('svfix'); if (fix) fix.onclick = () => { shipCorrection = x; goTo('shipnew'); };
  view.querySelectorAll('[data-tick]').forEach(b => act(b, async () => { const t = T.find(z => z.id == b.dataset.tick);
    return (await sb.from('shipment_tasks').update({ done_at: t.done_at ? null : new Date().toISOString() }).eq('id', t.id)).error; }));
  const add = async () => { const v = q('svtask').value.trim(); if (!v) return; q('svadd').disabled = true;
    const { error } = await sb.from('shipment_tasks').insert({ shipment_id: x.id, body: v, required: true, created_by: me.id });
    if (error) { q('svadd').disabled = false; return err('ההוספה נכשלה'); } renderView(); };
  if (q('svadd')) { q('svadd').onclick = add; q('svtask').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }; }
}

// ================= צ'אט עובדים (בסגנון וואטסאפ) =================
let room = null;   // { id, ch, members, msgs, urls }
const NAME_COLORS = ['#B45309', '#0F766E', '#7C3AED', '#BE185D', '#1D4ED8', '#15803D', '#9A3412', '#4338CA'];
const nameColor = id => NAME_COLORS[[...String(id)].reduce((a, c) => a + c.charCodeAt(0), 0) % NAME_COLORS.length];
const chatTime = ts => { const d = todayIL(new Date(ts)), t = todayIL();
  return d === t ? hm(ts) : d === addDays(t, -1) ? 'אתמול' : `${d.slice(8, 10)}.${d.slice(5, 7)}`; };
const linkify = t => esc(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');

async function chatBadge() {
  const [{ data: un }, { data: mem }] = await Promise.all([sb.rpc('chat_unread'), sb.from('chat_members').select('channel_id, muted').eq('user_id', me.id)]);
  const muted = new Set((mem || []).filter(m => m.muted).map(m => m.channel_id));
  const n = (un || []).filter(u => !muted.has(u.channel_id)).reduce((t, u) => t + Number(u.unread), 0);
  const a = document.querySelector('.nav a[href="#chat"]');
  if (!a) return;
  a.querySelector('.badge')?.remove();
  if (n) a.insertAdjacentHTML('beforeend', `<b class="badge">${n > 99 ? '99+' : n}</b>`);
}

async function myChannels() {
  const { data: mem } = await sb.from('chat_members').select('channel_id, muted, last_read_at').eq('user_id', me.id);
  const ids = (mem || []).map(m => m.channel_id);
  if (!ids.length) return [];
  const [{ data: chs }, { data: last }, { data: un }, { data: dmm }, map] = await Promise.all([
    sb.from('chat_channels').select('*').in('id', ids),
    sb.from('chat_messages').select('id, channel_id, sender_id, body, photos, kind, created_at').in('channel_id', ids).order('created_at', { ascending: false }).limit(400),
    sb.rpc('chat_unread'),
    sb.from('chat_members').select('channel_id, user_id').in('channel_id', ids).neq('user_id', me.id),
    names()]);
  return (chs || []).map(c => {
    const m = mem.find(x => x.channel_id === c.id), lm = (last || []).find(x => x.channel_id === c.id);
    const other = c.kind === 'dm' ? (dmm || []).find(x => x.channel_id === c.id)?.user_id : null;
    return { ...c, title: other ? nameOf(map, other) : c.name, other, muted: m?.muted, last: lm, unread: Number((un || []).find(u => u.channel_id === c.id)?.unread || 0) };
  }).sort((a, b) => (b.last?.created_at || '').localeCompare(a.last?.created_at || '') || a.sort - b.sort);
}
const chatAvatar = c => c.kind === 'dm' ? `<span class="cav" style="background:${nameColor(c.other)}">${esc(initials(c.title))}</span>` : `<span class="cav icon">${c.icon}</span>`;

async function viewChat(view) {
  const [list, map] = await Promise.all([myChannels(), names()]);
  if (currentRoute() !== 'chat') return;
  const preview = c => !c.last ? '<i>אין הודעות עדיין</i>' : c.last.kind === 'system' ? esc(c.last.body)
    : `${c.kind === 'dm' ? (c.last.sender_id === me.id ? '✓ ' : '') : esc((c.last.sender_id === me.id ? 'את/ה' : nameOf(map, c.last.sender_id)).split(' ')[0]) + ': '}${c.last.photos?.length ? '📷 ' : ''}${esc(c.last.body || (c.last.photos?.length ? 'תמונה' : ''))}`;
  view.innerHTML = `<section class="chathead">
      <div class="row"><h2>💬 צ׳אט</h2><span class="btns"><button class="ghost" id="cnew" aria-label="צ׳אט חדש">✏️ חדש</button>${me.role === 'manager' ? '<button class="ghost" id="cgroups">⚙️ קבוצות</button>' : ''}</span></div>
      <input id="csearch" type="search" placeholder="🔍 חיפוש בהודעות" autocomplete="off"></section>
    <section class="chatlist" id="clist">${list.map(c => `<button class="crow" data-ch="${c.id}">${chatAvatar(c)}
      <span class="cmid"><b>${esc(c.title)}</b><span class="cprev">${preview(c)}</span></span>
      <span class="cend"><time class="${c.unread && !c.muted ? 'hot' : ''}">${c.last ? chatTime(c.last.created_at) : ''}</time>
        ${c.unread ? `<b class="cbadge ${c.muted ? 'mut' : ''}">${c.unread}</b>` : c.muted ? '<span class="muted">🔕</span>' : ''}</span></button>`).join('')
      || '<p class="muted" style="padding:16px">אין עדיין שיחות</p>'}</section>
    <section class="chatlist" id="cresults" hidden></section>`;
  view.querySelectorAll('[data-ch]').forEach(b => b.onclick = () => openRoom(+b.dataset.ch));
  view.querySelector('#cnew').onclick = () => newChatDialog(map);
  view.querySelector('#cgroups')?.addEventListener('click', () => groupsDialog(map));
  let t;
  view.querySelector('#csearch').oninput = e => { clearTimeout(t); const q = e.target.value.trim(); t = setTimeout(() => chatSearch(view, q, list, map), 300); };
}

async function chatSearch(view, q, list, map) {
  const res = view.querySelector('#cresults'), cl = view.querySelector('#clist');
  if (q.length < 2) { res.hidden = true; cl.hidden = false; return; }
  const { data } = await sb.from('chat_messages').select('id, channel_id, sender_id, body, created_at').ilike('body', `%${q}%`).order('created_at', { ascending: false }).limit(40);
  cl.hidden = true; res.hidden = false;
  const hl = s => esc(s).replace(new RegExp(esc(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), m => `<mark>${m}</mark>`);
  res.innerHTML = (data || []).length ? data.map(m => { const c = list.find(x => x.id === m.channel_id);
    return `<button class="crow" data-ch="${m.channel_id}">${c ? chatAvatar(c) : '<span class="cav icon">💬</span>'}<span class="cmid"><b>${esc(c?.title || '')}</b>
      <span class="cprev">${esc(nameOf(map, m.sender_id).split(' ')[0])}: ${hl(m.body)}</span></span><span class="cend"><time>${chatTime(m.created_at)}</time></span></button>`; }).join('')
    : '<p class="muted" style="padding:16px">לא נמצאו הודעות</p>';
  res.querySelectorAll('[data-ch]').forEach(b => b.onclick = () => openRoom(+b.dataset.ch));
}

function openRoom(id) { try { sessionStorage.setItem('chat-id', id); } catch {} room = { id }; goTo('chatroom'); }

function newChatDialog(map) {
  const ppl = Object.values(map).filter(p => p.active && p.id !== me.id);
  const d = openDialog(`<div class="card"><div class="row"><h2>צ׳אט חדש</h2><button type="button" class="ghost" data-close>סגירה</button></div>
    <div class="list">${ppl.map(p => `<button class="item" data-dm="${p.id}"><span class="cav" style="background:${nameColor(p.id)}">${esc(initials(p.full_name))}</span>
      <span class="who"><b>${esc(p.full_name)}</b></span></button>`).join('')}</div></div>`);
  d.querySelectorAll('[data-dm]').forEach(b => b.onclick = async () => {
    b.disabled = true; const { data, error } = await sb.rpc('open_dm', { p_other: b.dataset.dm });
    d.close(); if (error) return toast('לא ניתן לפתוח צ׳אט'); openRoom(data);
  });
}

async function groupsDialog(map) {
  const [{ data: chs }, { data: mem }] = await Promise.all([sb.from('chat_channels').select('*').neq('kind', 'dm').order('sort'), sb.from('chat_members').select('channel_id, user_id')]);
  const ppl = Object.values(map).filter(p => p.active);
  const d = openDialog(`<div class="card"><div class="row"><h2>⚙️ קבוצות</h2><button type="button" class="ghost" data-close>סגירה</button></div>
    <div class="list">${(chs || []).map(c => `<button class="item" data-g="${c.id}"><span class="cav icon">${c.icon}</span><span class="who"><b>${esc(c.name)}</b>
      <span>${(mem || []).filter(m => m.channel_id === c.id).length} חברים${c.kind === 'announce' ? ' · רק מנהל כותב' : ''}</span></span></button>`).join('')}</div>
    <button class="btn sun" data-g="new">+ קבוצה חדשה</button></div>`);
  d.querySelectorAll('[data-g]').forEach(b => b.onclick = () => {
    const c = b.dataset.g === 'new' ? null : chs.find(x => x.id == b.dataset.g), cur = new Set((mem || []).filter(m => m.channel_id === c?.id).map(m => m.user_id));
    d.querySelector('.card').innerHTML = `<div class="row"><h2>${c ? 'עריכת קבוצה' : 'קבוצה חדשה'}</h2><button type="button" class="ghost" id="gx">סגירה</button></div>
      <div class="grid2"><label for="gname">שם<input id="gname" value="${esc(c?.name || '')}" required></label><label for="gicon">אייקון<input id="gicon" value="${esc(c?.icon || '💬')}" maxlength="4"></label></div>
      <b>חברים</b><div class="list">${ppl.map(p => `<label class="check" for="gm-${p.id}"><input type="checkbox" id="gm-${p.id}" value="${p.id}" ${!c || cur.has(p.id) ? 'checked' : ''}> ${esc(p.full_name)}</label>`).join('')}</div>
      <label class="check" for="gauto"><input type="checkbox" id="gauto" ${!c || c.auto_join ? 'checked' : ''}> עובדים חדשים מצטרפים אוטומטית</label>
      <button class="btn" id="gsave">שמירה</button>`;
    d.querySelector('#gx').onclick = () => d.close();
    d.querySelector('#gsave').onclick = async () => {
      const name = d.querySelector('#gname').value.trim(); if (!name) return toast('צריך שם לקבוצה');
      const row = { name, icon: d.querySelector('#gicon').value.trim() || '💬', auto_join: d.querySelector('#gauto').checked };
      let id = c?.id;
      if (c) await sb.from('chat_channels').update(row).eq('id', id);
      else ({ data: { id } = {} } = await sb.from('chat_channels').insert({ ...row, kind: 'group', created_by: me.id }).select('id').single());
      if (!id) return toast('השמירה נכשלה');
      const want = [...d.querySelectorAll('.list input:checked')].map(i => i.value);
      const add = want.filter(u => !cur.has(u)), del = [...cur].filter(u => !want.includes(u));
      if (add.length) await sb.from('chat_members').insert(add.map(u => ({ channel_id: id, user_id: u })));
      if (del.length) await sb.from('chat_members').delete().eq('channel_id', id).in('user_id', del);
      d.close(); toast('הקבוצה נשמרה'); renderView();
    };
  });
}

// ---------- מסך שיחה ----------
async function viewRoom(view) {
  let id = room?.id; try { id ||= +sessionStorage.getItem('chat-id'); } catch {}
  if (!id) return goTo('chat');
  const [map, { data: ch }, { data: members }, { data: msgs }] = await Promise.all([names(),
    sb.from('chat_channels').select('*').eq('id', id).maybeSingle(),
    sb.from('chat_members').select('*').eq('channel_id', id),
    sb.from('chat_messages').select('*').eq('channel_id', id).order('created_at', { ascending: false }).limit(80)]);
  if (currentRoute() !== 'chatroom') return;
  if (!ch) return goTo('chat');
  const other = ch.kind === 'dm' ? (members || []).find(m => m.user_id !== me.id)?.user_id : null;
  room = { id, ch, map, other, members: (members || []).filter(m => map[m.user_id] || m.user_id === me.id), msgs: (msgs || []).reverse(), urls: {}, reply: null, mentions: new Map(), older: (msgs || []).length === 80 };
  room.urls = await photoUrls(room.msgs.flatMap(m => m.photos));
  const mine = room.members.find(m => m.user_id === me.id);
  const canWrite = ch.kind !== 'announce' || me.role === 'manager';
  const title = other ? nameOf(map, other) : `${ch.icon} ${ch.name}`;
  view.innerHTML = `<header class="roomhead"><button class="ghost back" id="rback" aria-label="חזרה">→</button>
      ${other ? `<span class="cav" style="background:${nameColor(other)}">${esc(initials(title))}</span>` : `<span class="cav icon">${ch.icon}</span>`}
      <button class="rtitle" id="rinfo" aria-label="פרטי הקבוצה"><b>${esc(other ? title : ch.name)}</b><small>${other ? 'לחצו לפרטים' : room.members.map(m => m.user_id === me.id ? 'את/ה' : nameOf(map, m.user_id).split(' ')[0]).join(', ')}</small></button>
      <button class="ghost" id="rmute" aria-label="השתקה">${mine?.muted ? '🔕' : '🔔'}</button></header>
    <div class="roomwall"><div class="msgs" id="msgs"></div></div>
    ${canWrite ? `<div class="composer" id="comp">
      <div class="replybar" id="replybar" hidden></div>
      <div class="mentionbox" id="mbox" hidden></div>
      <div class="cbar"><label class="cbtn" for="rfile" aria-label="תמונה">📷</label><input id="rfile" type="file" accept="image/*" multiple hidden>
        <textarea id="rtext" rows="1" placeholder="הודעה"></textarea>
        <button class="sendbtn" id="rsend" aria-label="שליחה">➤</button></div>
      <div class="shots" id="rshots" hidden></div></div>`
      : '<div class="composer ro">📢 רק מנהל יכול לכתוב בערוץ הזה</div>'}`;
  view.querySelector('#rback').onclick = () => goTo('chat');
  view.querySelector('#rinfo').onclick = () => goTo('chatinfo');
  view.querySelector('.roomhead .cav').onclick = () => goTo('chatinfo');
  view.querySelector('#rmute').onclick = async e => {
    const m = !mine?.muted; await sb.from('chat_members').update({ muted: m }).eq('channel_id', id).eq('user_id', me.id);
    if (mine) mine.muted = m; e.target.textContent = m ? '🔕' : '🔔'; toast(m ? 'השיחה הושתקה' : 'ההתראות הופעלו'); chatBadge();
  };
  paintMsgs(true);
  markRead();
  if (canWrite) bindComposer(view);
}

function bubble(m) {
  const { map, urls } = room;
  if (m.kind === 'system') return `<div class="sysmsg" data-mid="${m.id}">${esc(m.body)}${m.shipment_id ? ` · <a href="#" data-sopen="${m.shipment_id}">פתיחה</a>` : ''}<time>${hm(m.created_at)}</time></div>`;
  const mineMsg = m.sender_id === me.id, rep = m.reply_to ? room.msgs.find(x => x.id === m.reply_to) : null;
  const others = room.members.filter(x => x.user_id !== me.id);
  const read = mineMsg && others.length && others.every(x => x.last_read_at >= m.created_at);
  const text = linkify(m.body || '').replace(/@([^\s@<]+(?: [^\s@<]+)?)/g, (s, n) => room.members.some(x => nameOf(map, x.user_id) === n || nameOf(map, x.user_id).startsWith(n)) ? `<b class="ment">${s}</b>` : s);
  return `<div class="bub ${mineMsg ? 'me' : 'them'}" data-mid="${m.id}">
    ${!mineMsg && room.ch.kind !== 'dm' ? `<b class="bname" style="color:${nameColor(m.sender_id)}">${esc(nameOf(map, m.sender_id))}</b>` : ''}
    ${rep ? `<div class="bquote" data-jump="${rep.id}"><b style="color:${nameColor(rep.sender_id)}">${esc(rep.sender_id === me.id ? 'את/ה' : nameOf(map, rep.sender_id))}</b><span>${rep.photos?.length ? '📷 ' : ''}${esc((rep.body || 'תמונה').slice(0, 90))}</span></div>` : ''}
    ${m.photos?.length ? `<div class="bphotos n${Math.min(m.photos.length, 4)}">${m.photos.map(p => urls[p] ? `<a href="${esc(urls[p])}" target="_blank" rel="noopener"><img src="${esc(urls[p])}" alt="" loading="lazy"></a>` : '<span class="ph">📷</span>').join('')}</div>` : ''}
    ${m.body ? `<div class="btext">${text}</div>` : ''}
    <span class="bmeta">${hm(m.created_at)}${mineMsg ? `<i class="ticks ${read ? 'read' : ''}">✓✓</i>` : ''}</span></div>`;
}

function paintMsgs(toBottom) {
  const box = document.getElementById('msgs'); if (!box || !room) return;
  let lastDay = '';
  box.innerHTML = (room.older ? '<button class="ghost loadold" id="rold">הודעות קודמות</button>' : '') + room.msgs.map(m => {
    const d = dayHead(m.created_at), chip = d !== lastDay ? `<div class="daychip">${d}</div>` : ''; lastDay = d; return chip + bubble(m); }).join('')
    || '<div class="daychip">אין הודעות עדיין – כתבו משהו 👋</div>';
  box.querySelector('#rold')?.addEventListener('click', loadOlder);
  box.querySelectorAll('[data-sopen]').forEach(a => a.onclick = e => { e.preventDefault(); openShip(+a.dataset.sopen); });
  box.querySelectorAll('[data-jump]').forEach(q => q.onclick = e => { e.stopPropagation(); const t = box.querySelector(`[data-mid="${q.dataset.jump}"]`);
    if (t) { t.scrollIntoView({ behavior: 'smooth', block: 'center' }); t.classList.add('flashb'); setTimeout(() => t.classList.remove('flashb'), 1200); } });
  bindBubbles(box);
  if (toBottom) requestAnimationFrame(() => window.scrollTo(0, document.body.scrollHeight));
}
async function loadOlder() {
  const first = room.msgs[0]; if (!first) return;
  const { data } = await sb.from('chat_messages').select('*').eq('channel_id', room.id).lt('created_at', first.created_at).order('created_at', { ascending: false }).limit(80);
  Object.assign(room.urls, await photoUrls((data || []).flatMap(m => m.photos)));
  room.msgs = [...(data || []).reverse(), ...room.msgs]; room.older = (data || []).length === 80;
  const h = document.body.scrollHeight; paintMsgs(false); window.scrollTo(0, document.body.scrollHeight - h);
}

// החלקה ימינה/שמאלה = תגובה; לחיצה = תפריט (תגובה, העתקה)
function bindBubbles(box) {
  box.querySelectorAll('.bub').forEach(b => {
    let x0 = null, dx = 0;
    b.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; dx = 0; }, { passive: true });
    b.addEventListener('touchmove', e => { if (x0 === null) return; dx = e.touches[0].clientX - x0; if (Math.abs(dx) > 8) b.style.transform = `translateX(${Math.max(-70, Math.min(70, dx))}px)`; }, { passive: true });
    b.addEventListener('touchend', () => { b.style.transform = ''; if (Math.abs(dx) > 55) setReply(+b.dataset.mid); x0 = null; });
    b.addEventListener('click', e => { if (e.target.closest('a,.bquote')) return; bubbleMenu(+b.dataset.mid, b); });
  });
}
function bubbleMenu(mid, el) {
  document.querySelector('.bmenu')?.remove();
  const m = room.msgs.find(x => x.id === mid); if (!m) return;
  const canWrite = !!document.getElementById('comp');
  el.insertAdjacentHTML('afterend', `<div class="bmenu ${el.classList.contains('me') ? 'me' : ''}">${canWrite ? '<button data-a="reply">↩️ תגובה</button>' : ''}
    ${m.body ? '<button data-a="copy">📋 העתקה</button>' : ''}<button data-a="x">✕</button></div>`);
  const menu = el.nextElementSibling;
  menu.onclick = async e => { const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return; menu.remove();
    if (a === 'reply') setReply(mid);
    if (a === 'copy') { try { await navigator.clipboard.writeText(m.body); toast('הועתק'); } catch { toast('לא ניתן להעתיק'); } } };
}
function setReply(mid) {
  const m = room.msgs.find(x => x.id === mid), bar = document.getElementById('replybar'); if (!m || !bar) return;
  room.reply = mid; bar.hidden = false;
  bar.innerHTML = `<div class="bquote"><b style="color:${nameColor(m.sender_id)}">${esc(m.sender_id === me.id ? 'את/ה' : nameOf(room.map, m.sender_id))}</b><span>${esc((m.body || '📷 תמונה').slice(0, 90))}</span></div><button class="ghost" id="rx" aria-label="ביטול">✕</button>`;
  bar.querySelector('#rx').onclick = () => { room.reply = null; bar.hidden = true; };
  document.getElementById('rtext')?.focus();
}

function bindComposer(view) {
  const ta = view.querySelector('#rtext'), files = [], mbox = view.querySelector('#mbox'), shots = view.querySelector('#rshots');
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 140) + 'px'; };
  const paintShots = () => { shots.hidden = !files.length;
    shots.innerHTML = files.map((f, i) => `<span class="shot"><img src="${f.url}" alt=""><button type="button" data-rmf="${i}" aria-label="הסרה">✕</button></span>`).join('');
    shots.querySelectorAll('[data-rmf]').forEach(b => b.onclick = () => { files.splice(+b.dataset.rmf, 1); paintShots(); }); };
  view.querySelector('#rfile').onchange = e => { for (const f of e.target.files) files.push({ f, url: URL.createObjectURL(f) }); e.target.value = ''; paintShots(); };
  // תיוג: @ ואז שם
  ta.oninput = () => {
    grow();
    const before = ta.value.slice(0, ta.selectionStart), mm = before.match(/@([^\s@]*)$/);
    const cands = mm ? room.members.filter(x => x.user_id !== me.id).map(x => ({ id: x.user_id, n: nameOf(room.map, x.user_id) })).filter(c => c.n.includes(mm[1])).slice(0, 6) : [];
    mbox.hidden = !cands.length;
    mbox.innerHTML = cands.map(c => `<button type="button" data-mu="${c.id}" data-mn="${esc(c.n)}"><span class="cav sm" style="background:${nameColor(c.id)}">${esc(initials(c.n))}</span>${esc(c.n)}</button>`).join('');
    mbox.querySelectorAll('[data-mu]').forEach(b => b.onclick = () => {
      const pos = ta.selectionStart, start = ta.value.slice(0, pos).lastIndexOf('@');
      ta.value = ta.value.slice(0, start) + '@' + b.dataset.mn + ' ' + ta.value.slice(pos);
      room.mentions.set(b.dataset.mu, b.dataset.mn); mbox.hidden = true; ta.focus(); grow();
    });
  };
  ta.onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } };
  const send = async () => {
    const body = ta.value.trim(); if (!body && !files.length) return;
    const btn = view.querySelector('#rsend'); btn.disabled = true;
    try {
      const photos = [];
      for (const x of files) { const blob = await compressImage(x.f), path = `${me.id}/chat/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;
        const { error } = await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' }); if (error) throw error; photos.push(path); }
      const mentions = [...room.mentions].filter(([, n]) => body.includes('@' + n)).map(([id]) => id);
      let sent_from = null; try { sent_from = (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.endpoint || null; } catch {}
      const { data: msg, error } = await sb.from('chat_messages').insert({ channel_id: room.id, sender_id: me.id, body: body || null, photos, reply_to: room.reply, mentions, sent_from }).select('*').single();
      if (error) throw error;
      ta.value = ''; grow(); files.length = 0; paintShots(); room.mentions.clear(); room.reply = null; view.querySelector('#replybar').hidden = true;
      addMsg(msg, true);
    } catch { toast('השליחה נכשלה. נסו שוב.'); }
    btn.disabled = false; ta.focus();
  };
  view.querySelector('#rsend').onclick = send;
}

async function addMsg(m, own) {
  if (!room || room.msgs.some(x => x.id === m.id)) return;
  if (m.photos?.length) Object.assign(room.urls, await photoUrls(m.photos));
  const near = window.innerHeight + window.scrollY > document.body.scrollHeight - 220;
  room.msgs.push(m); paintMsgs(own || near);
}
let readTimer;
function markRead() {
  clearTimeout(readTimer);
  readTimer = setTimeout(async () => { if (!room) return;
    await sb.from('chat_members').update({ last_read_at: new Date().toISOString() }).eq('channel_id', room.id).eq('user_id', me.id); chatBadge(); }, 400);
}
function onChatLive(table, eventType, row) {
  if (table === 'chat_messages' && eventType === 'INSERT') {
    if (room && row.channel_id === room.id && currentRoute() === 'chatroom') { addMsg(row, row.sender_id === me.id); if (document.visibilityState === 'visible') markRead(); return; }
    chatBadge();
    if (currentRoute() === 'chat') renderView();
    else if (row.sender_id !== me.id && row.kind !== 'system') chatToast(row);  // כמו וואטסאפ: באנר בתוך האפליקציה
  }
  if (table === 'chat_members' && room && row.channel_id === room.id) {
    const m = room.members.find(x => x.user_id === row.user_id); if (m) { Object.assign(m, row); paintTicks(); }
  }
}
function paintTicks() {
  const others = room.members.filter(x => x.user_id !== me.id);
  document.querySelectorAll('.bub.me').forEach(b => { const m = room.msgs.find(x => x.id === +b.dataset.mid); const t = b.querySelector('.ticks');
    if (m && t) t.classList.toggle('read', others.length > 0 && others.every(x => x.last_read_at >= m.created_at)); });
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && room && currentRoute() === 'chatroom') markRead(); });

// ---------- פרטי קבוצה / איש קשר (כמו בוואטסאפ) ----------
async function viewChatInfo(view) {
  let id = room?.id; try { id ||= +sessionStorage.getItem('chat-id'); } catch {}
  if (!id) return goTo('chat');
  const [map, { data: ch }, { data: mem }, { data: pics }] = await Promise.all([names(),
    sb.from('chat_channels').select('*').eq('id', id).maybeSingle(),
    sb.from('chat_members').select('*').eq('channel_id', id),
    sb.from('chat_messages').select('photos, created_at').eq('channel_id', id).neq('photos', '{}').order('created_at', { ascending: false }).limit(30)]);
  if (currentRoute() !== 'chatinfo') return;
  if (!ch) return goTo('chat');
  const members = (mem || []).filter(m => map[m.user_id] || m.user_id === me.id);
  const mine = members.find(m => m.user_id === me.id), mgr = me.role === 'manager', dm = ch.kind === 'dm';
  const other = dm ? members.find(m => m.user_id !== me.id)?.user_id : null;
  const photos = (pics || []).flatMap(x => x.photos).slice(0, 18), urls = await photoUrls(photos);
  const canManage = mgr && !dm;
  const KIND = { group: 'קבוצה', announce: 'ערוץ הודעות – רק מנהל כותב', shipments: 'ערוץ משלוחים אוטומטי' };
  view.innerHTML = `<header class="roomhead"><button class="ghost back" id="iback" aria-label="חזרה">→</button><span class="rtitle"><b>${dm ? 'פרטי איש קשר' : 'פרטי הקבוצה'}</b></span></header>
    <div class="infopage">
      <section class="infotop">
        ${dm ? `<span class="cav xl" style="background:${nameColor(other)}">${esc(initials(nameOf(map, other)))}</span>` : `<span class="cav xl icon">${ch.icon}</span>`}
        <h2>${esc(dm ? nameOf(map, other) : ch.name)}</h2>
        <p class="muted" style="margin:0">${dm ? 'צ׳אט פרטי' : `${KIND[ch.kind] || 'קבוצה'} · ${members.length} משתתפים`}</p>
        ${canManage ? '<button class="ghost" id="iedit">✏️ שינוי שם ואייקון</button>' : ''}
      </section>
      ${photos.length ? `<section class="infocard"><div class="row"><b>תמונות</b><span class="muted">${photos.length}</span></div>
        <div class="mediagrid">${photos.map(p => urls[p] ? `<a href="${esc(urls[p])}" target="_blank" rel="noopener"><img src="${esc(urls[p])}" alt="" loading="lazy"></a>` : '').join('')}</div></section>` : ''}
      <section class="infocard"><label class="check switchrow" for="imute"><span>🔕 השתקת התראות</span><input type="checkbox" id="imute" ${mine?.muted ? 'checked' : ''}></label></section>
      ${dm ? '' : `<section class="infocard"><div class="row"><b>${members.length} משתתפים</b></div>
        ${canManage ? '<button class="mrow add" id="iadd"><span class="cav icon">➕</span><span class="who"><b>הוספת משתתפים</b></span></button>' : ''}
        ${members.sort((a, b) => (a.user_id === me.id) - (b.user_id === me.id) || nameOf(map, a.user_id).localeCompare(nameOf(map, b.user_id), 'he')).map(m => {
          const p = map[m.user_id], self = m.user_id === me.id;
          return `<div class="mrow"><span class="cav" style="background:${nameColor(m.user_id)}">${esc(initials(self ? me.full_name : p?.full_name))}</span>
            <span class="who"><b>${self ? 'את/ה' : esc(p?.full_name || '')}</b><span>${{ manager: 'מנהל', lead: 'אחראית משמרת', warehouse: 'מחסן' }[self ? me.role : p?.role] || 'עובד/ת'}</span></span>
            ${self ? '' : `<button class="ghost" data-dmw="${m.user_id}" aria-label="צ׳אט פרטי">💬</button>`}
            ${canManage && !self ? `<button class="ghost danger" data-rm="${m.user_id}" aria-label="הסרה">הסרה</button>` : ''}</div>`; }).join('')}</section>`}
      ${!dm && ch.kind === 'group' && !mgr ? '<section class="infocard"><button class="ghost danger block" id="ileave">🚪 יציאה מהקבוצה</button></section>' : ''}
      ${canManage && ch.kind === 'group' ? '<section class="infocard"><button class="ghost danger block" id="idel">🗑️ מחיקת הקבוצה</button></section>' : ''}
    </div>`;
  const q = s => view.querySelector(s);
  q('#iback').onclick = () => goTo('chatroom');
  q('#imute').onchange = async e => { await sb.from('chat_members').update({ muted: e.target.checked }).eq('channel_id', id).eq('user_id', me.id); toast(e.target.checked ? 'השיחה הושתקה' : 'ההתראות הופעלו'); chatBadge(); };
  view.querySelectorAll('[data-dmw]').forEach(b => b.onclick = async () => { const { data } = await sb.rpc('open_dm', { p_other: b.dataset.dmw }); if (data) openRoom(data); });
  view.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'לאשר?'; return; }
    const { error } = await sb.from('chat_members').delete().eq('channel_id', id).eq('user_id', b.dataset.rm);
    toast(error ? 'ההסרה נכשלה' : `${nameOf(map, b.dataset.rm)} הוסר/ה מהקבוצה`); renderView(); });
  q('#iadd')?.addEventListener('click', () => {
    const out = Object.values(map).filter(p => p.active && !members.some(m => m.user_id === p.id));
    if (!out.length) return toast('כל העובדים כבר בקבוצה');
    const d = openDialog(`<div class="card"><div class="row"><h2>הוספת משתתפים</h2><button type="button" class="ghost" data-close>סגירה</button></div>
      <div class="list">${out.map(p => `<label class="check mrow" for="ia-${p.id}"><input type="checkbox" id="ia-${p.id}" value="${p.id}"><span class="cav sm" style="background:${nameColor(p.id)}">${esc(initials(p.full_name))}</span>${esc(p.full_name)}</label>`).join('')}</div>
      <button class="btn" id="iaok">הוספה</button></div>`);
    d.querySelector('#iaok').onclick = async () => { const ids = [...d.querySelectorAll('input:checked')].map(i => i.value); if (!ids.length) return d.close();
      const { error } = await sb.from('chat_members').insert(ids.map(u => ({ channel_id: id, user_id: u }))); d.close(); toast(error ? 'ההוספה נכשלה' : 'נוספו לקבוצה'); renderView(); };
  });
  q('#iedit')?.addEventListener('click', () => {
    const d = openDialog(`<div class="card"><div class="row"><h2>שם ואייקון</h2><button type="button" class="ghost" data-close>סגירה</button></div>
      <div class="grid2"><label for="ien">שם<input id="ien" value="${esc(ch.name)}"></label><label for="iei">אייקון<input id="iei" value="${esc(ch.icon)}" maxlength="4"></label></div>
      <button class="btn" id="ieok">שמירה</button></div>`);
    d.querySelector('#ieok').onclick = async () => { const name = d.querySelector('#ien').value.trim(); if (!name) return;
      await sb.from('chat_channels').update({ name, icon: d.querySelector('#iei').value.trim() || ch.icon }).eq('id', id); d.close(); toast('נשמר'); renderView(); };
  });
  q('#ileave')?.addEventListener('click', async e => { const b = e.target;
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'ללחוץ שוב כדי לצאת'; return; }
    const { error } = await sb.from('chat_members').delete().eq('channel_id', id).eq('user_id', me.id);
    if (error) return toast('לא ניתן לצאת מהקבוצה הזו'); toast('יצאת מהקבוצה'); goTo('chat'); });
  q('#idel')?.addEventListener('click', async e => { const b = e.target;
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'ללחוץ שוב – הקבוצה וכל ההודעות יימחקו'; return; }
    const { error } = await sb.from('chat_channels').delete().eq('id', id);
    if (error) return toast('המחיקה נכשלה'); toast('הקבוצה נמחקה'); goTo('chat'); });
}

// באנר הודעה בתוך האפליקציה (כשנמצאים במסך אחר); לחיצה פותחת את השיחה
async function chatToast(m) {
  const [{ data: mem }, map] = await Promise.all([sb.from('chat_members').select('muted').eq('channel_id', m.channel_id).eq('user_id', me.id).maybeSingle(), names()]);
  if (mem?.muted && !(m.mentions || []).includes(me.id)) return;
  const { data: ch } = await sb.from('chat_channels').select('name, icon, kind').eq('id', m.channel_id).maybeSingle();
  document.querySelector('.chattoast')?.remove();
  const who = nameOf(map, m.sender_id);
  const el = document.createElement('button');
  el.className = 'chattoast';
  el.innerHTML = `<span class="cav sm" style="background:${nameColor(m.sender_id)}">${esc(initials(who))}</span>
    <span class="who"><b>${esc(ch?.kind === 'dm' || !ch ? who : ch.icon + ' ' + ch.name)}</b><span>${ch?.kind === 'dm' ? '' : esc(who.split(' ')[0]) + ': '}${m.photos?.length ? '📷 ' : ''}${esc((m.body || 'תמונה').slice(0, 80))}</span></span>`;
  el.onclick = () => { el.remove(); openRoom(m.channel_id); };
  document.body.append(el);
  try { navigator.vibrate?.(80); } catch {}
  setTimeout(() => el.remove(), 5000);
}

// ================= שליחים: משימות מסירה, מסלול, מיקום, מעקב מנהל =================
// חינם: מפה Leaflet+OpenStreetMap, כתובות Nominatim, מסלול OSRM (שרתים ציבוריים, שימוש הוגן). "הוכן במחסן" ≠ "נמסר".
const DST = { ready: ['🟠', 'מוכן למסירה', 'warn'], out: ['🛵', 'בדרך', 'brand'], arrived: ['📍', 'הגיע', 'brand'], delivered: ['✅', 'נמסר', 'ok'], failed: ['❌', 'לא נמסר', 'bad'], cancelled: ['⛔', 'בוטל', 'bad'] };
const FAIL_REASONS = ['לקוח לא זמין', 'כתובת שגויה', 'אין גישה', 'סירוב', 'תקלה', 'אחר'];
let djobId = null;
const openJob = id => { djobId = id; try { sessionStorage.setItem('djob', id); } catch {} goTo('djob'); };
const wazeOf = (j, br) => { const b = j.to_branch && br?.find(z => z.id === j.to_branch), lat = j.lat ?? b?.lat, lng = j.lng ?? b?.lng; return lat != null ? `https://waze.com/ul?ll=${lat},${lng}&navigate=yes` : `https://waze.com/ul?q=${encodeURIComponent(jobAddr(j))}&navigate=yes`; };
const brTag = x => x?.to_branch ? `<span class="brbadge">🏪 לסניף ${esc(x.city || '')}</span>` : '';  // נמסר לסניף, לא ללקוח
const jobAddr = j => [j.address, j.city].filter(Boolean).join(', ');
const gpsNow = () => new Promise(res => { if (!navigator.geolocation) return res(null);
  navigator.geolocation.getCurrentPosition(p => res(p.coords && { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, at: new Date(p.timestamp).toISOString() }), () => res(null), { enableHighAccuracy: true, timeout: 9000, maximumAge: 20000 }); });
async function leaflet() {
  if (!document.querySelector('link[data-leaflet]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.dataset.leaflet = 1; l.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'; document.head.append(l); }
  if (!window.L) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js');
  return window.L;
}
async function drawMap(el, pts) {  // pts: [{lat,lng,label,cls}]
  const L = await leaflet(); if (!el.isConnected) return;
  const m = L.map(el, { zoomControl: true }); L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m);
  const ok = pts.filter(p => p.lat != null);
  ok.forEach(p => L.marker([p.lat, p.lng], { icon: L.divIcon({ className: 'pin ' + (p.cls || ''), html: `<b>${esc(p.label)}</b>`, iconSize: null }) }).addTo(m));
  if (ok.length) m.fitBounds(ok.map(p => [p.lat, p.lng]), { padding: [30, 30], maxZoom: 15 }); else m.setView([32.7, 35.4], 10);
  return m;
}
async function geocode(q) {
  try { const r = await (await fetch('https://nominatim.openstreetmap.org/search?format=json&countrycodes=il&limit=1&accept-language=he&q=' + encodeURIComponent(q))).json();
    return r[0] ? { lat: +r[0].lat, lng: +r[0].lon } : null; } catch { return null; }
}
// מיקום עצירה לסידור המסלול. כתובת שלא נמצאה במפה מקבלת את מרכז היישוב, כדי שתשובץ באזור הנכון ולא תיזרק לסוף.
// מיקום משוער משמש רק לסדר ולא נשמר במשימה, כדי שהניווט ימשיך לפי הכתובת עצמה
const geoCache = () => { try { return JSON.parse(localStorage.getItem('geo-places') || '{}'); } catch { return {}; } };
const cityKey = c => (c || '').replace(/\s+/g, ' ').trim();
const cityPoint = j => geoCache()[cityKey(j.city || j.address)] || null;
const streetOf = a => (a || '').replace(/\(.*$/, '').replace(/\/\s*[\dא-ת]+(?=\s|$)/g, '').replace(/\s+/g, ' ').trim();
const kmBetween = (a, b) => Math.hypot((a.lat - b.lat) * 111, (a.lng - b.lng) * 94);
let geoAt = 0;
async function geoSlow(q) { const w = geoAt + 1100 - Date.now(); if (w > 0) await new Promise(r => setTimeout(r, w)); const g = await geocode(q); geoAt = Date.now(); return g; }  // עד בקשה אחת בשנייה
async function locateCity(name) {
  const k = cityKey(name); if (!k) return null; const C = geoCache(); if (C[k]) return C[k];
  let g = await geoSlow(k);
  if (!g) { const P = await loadPlaces(), [b] = bestH(k, Object.keys(P).filter(x => x[0] !== '_'), 0.7, new Set(P._near || [])); if (b && b !== k) g = await geoSlow(b); }  // שגיאת כתיב בשם היישוב
  if (g) try { localStorage.setItem('geo-places', JSON.stringify({ ...geoCache(), [k]: g })); } catch {}
  return g;
}
async function locateJob(j) {  // { lat, lng, exact } או null
  if (j.to_branch && j.lat != null) return { lat: j.lat, lng: j.lng, exact: true };  // המיקום השמור של הסניף
  const mid = await locateCity(j.city || j.address);
  if (j.lat != null) return mid && kmBetween(j, mid) > 12 ? { ...mid, exact: false } : { lat: j.lat, lng: j.lng, exact: true };
  const st = j.city ? streetOf(j.address) : '';
  if (st) for (const q of new Set([st, st.replace(/\d+\s*$/, '').trim()])) { if (!q) continue; const g = await geoSlow(q + ', ' + cityKey(j.city));
    if (g && (!mid || kmBetween(g, mid) <= 12)) return { ...g, exact: q === st }; }
  return mid ? { ...mid, exact: !j.address || !j.city } : null;
}
// שיתוף מיקום – רק כשהשליח הפעיל "משמרת שליחויות" והאפליקציה פתוחה (אפליקציית אינטרנט לא יכולה לשדר ברקע)
let locWatch = null, locLast = 0;
const sharing = () => { try { return localStorage.getItem('share-loc') === '1'; } catch { return false; } };
function startLoc() {
  if (locWatch != null || !navigator.geolocation || me?.role !== 'courier' || !sharing()) return;
  locWatch = navigator.geolocation.watchPosition(p => { if (Date.now() - locLast < 30000) return; locLast = Date.now();
    sb.rpc('courier_ping', { p_lat: p.coords.latitude, p_lng: p.coords.longitude, p_acc: p.coords.accuracy, p_at: new Date(p.timestamp).toISOString() }); }, () => {}, { enableHighAccuracy: true, maximumAge: 15000 });
}
function stopLoc() { if (locWatch != null) navigator.geolocation.clearWatch(locWatch); locWatch = null; }

async function myJobs(open = true) {
  let q = sb.from('delivery_jobs').select('*').eq('courier_id', me.id);
  q = open ? q.not('status', 'in', '(delivered,cancelled)') : q.in('status', ['delivered', 'failed', 'cancelled']).gte('updated_at', new Date(Date.now() - 30 * 864e5).toISOString());
  const [{ data }, { data: R }] = await Promise.all([q.order('stop_order', { nullsFirst: false }).order('ready_at'), sb.from('returns').select('*').eq('courier_id', me.id).eq('status', 'pending').order('id')]);
  const { data: H } = data?.length ? await sb.from('shipment_shortages').select('*').in('shipment_id', data.map(j => j.shipment_id)).eq('mode', 'partial').neq('status', 'cancelled').order('id') : {};
  return (data || []).map(j => ({ ...j, rets: (R || []).filter(r => r.job_id === j.id), miss: (H || []).filter(h => h.shipment_id === j.shipment_id) }));
}
// ---------- החזרות ואיסוף ----------
const RKIND = { credit: 'החזרה לזיכוי', exchange: 'החלפה', damaged: 'מוצר פגום', other: 'איסוף אחר' };
const RREASON = ['פגום', 'לא מתאים', 'נשלח מוצר לא נכון', 'טעות בהזמנה', 'פג תוקף', 'אחר'];
const RFAIL = ['הלקוח לא זמין', 'המוצר לא מוכן לאיסוף', 'הלקוח התחרט', 'המוצר לא תואם לרשום', 'אין מקום ברכב', 'אחר'];
const RST = { pending: ['ממתין לאיסוף', 'warnc'], picked: ['נאסף ע״י השליח', 'brand'], received: ['התקבל במחסן', 'ok'], credit_pending: ['ממתין לזיכוי', 'warnc'], credit_approved: ['זיכוי אושר', 'ok'], exception: ['חריג', 'bad'], closed: ['נסגר', 'ok'] };
const REV = { created: 'נרשם', picked: 'נאסף מהלקוח', failed: 'לא נאסף', received: 'התקבל במחסן', credit_request: 'הועבר לזיכוי', credit_approve: 'זיכוי אושר', credit_reject: 'זיכוי נדחה', retry: 'נשלח לאיסוף חוזר', close: 'נסגר' };
const retNote = (R, title = '↩️ לאסוף מהלקוח') => R?.length ? `<div class="shipnote retnote"><b>${title}</b>${R.map(r => `<span>${esc(r.product)} × ${r.qty} · ${RKIND[r.kind]} · ${esc(r.reason)}${r.status === 'pending' ? '' : ` <span class="chip ${RST[r.status][1]}">${RST[r.status][0]}</span>`}</span>`).join('')}</div>` : '';
async function retEvent(id, type, extra = {}) { const { error } = await sb.rpc('return_event', { p_id: id, p_type: type, p_idem: extra.p_idem || crypto.randomUUID?.() || String(Date.now() + Math.random()), ...extra }); return error; }
// אישור איסוף – נפרד מאישור המסירה. כל מוצר מאושר לבד: נאסף (וכמה) או לא נאסף (וסיבה)
function pickupDialog(R, title, done) {
  R = R.filter(r => r.status === 'pending'); if (!R.length) return done?.();
  const st = R.map(r => ({ r, ok: null, idem: crypto.randomUUID?.() || String(Date.now() + Math.random()) }));
  const d = openDialog(`<form class="card" method="dialog"><h2>↩️ איסוף מהלקוח</h2><p class="muted" style="margin:0">${esc(title)}</p>
    ${st.map(({ r }, i) => `<fieldset class="retrow"><legend>${esc(r.product)} × ${r.qty}</legend><p class="muted" style="margin:0">${RKIND[r.kind]} · ${esc(r.reason)}</p>
      <div class="pkpair"><button type="button" class="ghost" data-pk="${i}" data-v="1" aria-pressed="false">נאסף</button><button type="button" class="ghost danger" data-pk="${i}" data-v="0" aria-pressed="false">לא נאסף</button></div><div id="pkx${i}" class="list"></div></fieldset>`).join('')}
    <label for="pkp">תמונה של המוצר (לא חובה)<input id="pkp" type="file" accept="image/*" capture="environment"></label>
    <p class="err" id="pke"></p><div class="row"><button type="button" class="ghost" data-close>אחר כך</button><button class="btn" id="pkok">אישור האיסוף</button></div></form>`);
  const q = id => d.querySelector('#' + id), er = m => (q('pke').textContent = m);
  d.addEventListener('close', () => done?.());
  const reasons = (i, lbl) => `<label for="pkr${i}">${lbl}<select id="pkr${i}"><option value="">— לבחור —</option>${RFAIL.map(t => `<option>${t}</option>`).join('')}</select></label><label for="pkn${i}" hidden>פירוט<input id="pkn${i}" maxlength="250"></label>`;
  d.querySelectorAll('[data-pk]').forEach(b => b.onclick = () => { const i = +b.dataset.pk, x = st[i]; x.ok = b.dataset.v === '1'; er('');
    d.querySelectorAll(`[data-pk="${i}"]`).forEach(z => { const on = z === b; z.setAttribute('aria-pressed', on); z.classList.toggle('sel', on); });
    q('pkx' + i).innerHTML = x.ok ? `<label for="pkq${i}">כמה נאספו? (ביקשו ${x.r.qty})<input id="pkq${i}" type="number" inputmode="numeric" min="1" max="${x.r.qty}" value="${x.r.qty}"></label><div id="pks${i}"></div>` : reasons(i, 'למה לא נאסף? (חובה)');
    if (x.ok) q('pkq' + i).oninput = () => { const less = +q('pkq' + i).value < x.r.qty, box = q('pks' + i); if (less && !box.innerHTML) box.innerHTML = reasons(i, 'למה פחות? (חובה)'); if (!less) box.innerHTML = ''; };
  });
  d.addEventListener('change', e => { const m = e.target.id?.match(/^pkr(\d+)$/); if (m) q('pkn' + m[1]).closest('label').hidden = e.target.value !== 'אחר'; });
  q('pkok').onclick = async e => { e.preventDefault(); const btn = q('pkok'), todo = st.filter(x => !x.saved), rows = [];
    for (const x of todo) { const i = st.indexOf(x);
      if (x.ok == null) return er(`לבחור "נאסף" או "לא נאסף" עבור ${x.r.product}`);
      const n = x.ok ? +q('pkq' + i).value : null, sel = q('pkr' + i)?.value, reason = sel === 'אחר' ? q('pkn' + i).value.trim() : sel;
      if (x.ok && (!Number.isInteger(n) || n < 1 || n > x.r.qty)) return er(`הכמות של ${x.r.product} חייבת להיות בין 1 ל-${x.r.qty}`);
      if ((!x.ok || n < x.r.qty) && !reason) return er(`צריך סיבה עבור ${x.r.product}`);
      rows.push([x, { p_qty: n, p_reason: reason || null }]); }
    btn.disabled = true; btn.textContent = 'שומר…';
    try { const g = await gpsNow(), proof = q('pkp').files[0] ? await uploadShipPhoto(q('pkp').files[0]) : null;
      for (const [x, v] of rows) { const error = await retEvent(x.r.id, x.ok ? 'picked' : 'failed', { ...v, p_proof: proof, p_lat: g?.lat ?? null, p_lng: g?.lng ?? null, p_idem: x.idem }); if (error) throw error; x.saved = true; }
      toast('האיסוף נרשם'); d.close();
    } catch (x) { btn.disabled = false; btn.textContent = 'אישור האיסוף'; er(navigator.onLine ? (x.message || 'השמירה נכשלה') : 'אין אינטרנט – לא נשמר. נסו שוב כשיש קליטה.'); } };
}

let retTab = 'pending';
async function viewReturns(view) {
  const since = new Date(Date.now() - 60 * 864e5).toISOString();
  const [{ data, error }, N] = await Promise.all([sb.from('returns').select('*, s:shipments(customer_name, phone, city, address, branch_id, invoice_no), ev:return_events(*)').or(`status.not.in.(credit_approved,closed),updated_at.gte."${since}"`).order('updated_at', { ascending: false }).limit(500), names(), branches()]);
  if (currentRoute() !== 'returns') return;
  if (error) return (view.innerHTML = '<section class="card"><p class="err">לא הצלחנו לטעון את ההחזרות</p></section>');
  const T = ['pending', 'picked', 'received', 'credit_pending', 'credit_approved', 'exception'], TL = { pending: 'ממתין לאיסוף', picked: 'נאסף ע״י השליח', received: 'התקבל במחסן', credit_pending: 'ממתין לזיכוי', credit_approved: 'זיכוי אושר', exception: 'חריגים' };
  const mg = me.role === 'manager', L = data.filter(r => r.status === retTab), closed = data.filter(r => r.status === 'closed'), nm = id => esc(nameOf(N, id));
  const when = (t, id) => `${nm(id)} · ${fmtTime(t)}`;
  const btns = r => r.status === 'picked' ? '<button class="btn" data-ra="received">אישור קבלה במחסן</button>'
    : r.status === 'received' ? `${r.qty_received ? '<button class="btn" data-ra="credit_request">העברה לזיכוי</button>' : ''}<button class="ghost" data-ra="close">סגירה בלי זיכוי</button>`
    : r.status === 'credit_pending' ? (mg ? '<button class="btn" data-ra="credit_approve">אישור זיכוי</button><button class="ghost danger" data-ra="credit_reject">דחייה</button>' : '<p class="muted" style="margin:0">מחכה לאישור מנהל</p>')
    : r.status === 'exception' && mg ? `${!r.picked_at ? '<button class="btn" data-ra="retry">איסוף חוזר</button>' : r.qty_received ? '<button class="btn" data-ra="credit_request">העברה לזיכוי</button>' : ''}<button class="ghost" data-ra="close">סגירת החריג</button>`
    : r.status === 'pending' && mg && r.job_id ? '<button class="ghost" data-ra="pick">עדכון במקום השליח</button>' : '';
  const card = r => `<section class="card retcard" data-rid="${r.id}"><div class="row"><h3 style="margin:0">${esc(r.product)} × ${r.qty}</h3><span class="chip ${RST[r.status][1]}">${RST[r.status][0]}</span></div>
    <p style="margin:0"><b>${esc(r.s?.customer_name || 'לקוח בלי שם')}</b> · <button class="linkbtn" data-rship="${r.shipment_id}">משלוח #${r.shipment_id}</button></p>
    ${r.exception ? `<p class="att bad" style="margin:0">${esc(r.exception)}</p>` : ''}
    <dl class="retfacts"><dt>סוג</dt><dd>${RKIND[r.kind]} · ${esc(r.reason)}</dd><dt>נרשם</dt><dd>${when(r.created_at, r.created_by)}</dd>
      <dt>שליח</dt><dd>${r.courier_id ? nm(r.courier_id) : 'ייקבע כשהמשלוח יוכן'}${r.status === 'pending' && r.pickup_date ? ' · ' + dayLabel(r.pickup_date) : ''}</dd>
      ${r.picked_at ? `<dt>נאסף</dt><dd>${r.qty_picked} יח׳ · ${when(r.picked_at, r.picked_by)}</dd>` : ''}${r.received_at ? `<dt>התקבל</dt><dd>${r.qty_received} יח׳ · ${when(r.received_at, r.received_by)}</dd>` : ''}
      ${r.credit_at ? `<dt>זיכוי</dt><dd>${r.credit_amount != null ? '₪' + (+r.credit_amount) + ' · ' : ''}${r.credit_ref ? esc(r.credit_ref) + ' · ' : ''}${when(r.credit_at, r.credit_by)}</dd>` : ''}</dl>
    <div class="retbtns">${btns(r)}</div>
    <details><summary class="muted">היסטוריה</summary><div class="list">${[...r.ev].sort((a, b) => a.id - b.id).map(e => `<div class="item" style="cursor:default"><span class="who"><b>${REV[e.type] || e.type}${e.qty ? ' · ' + e.qty + ' יח׳' : ''}</b><span>${when(e.at, e.actor)}${e.reason ? ' · ' + esc(e.reason) : ''}${e.note ? ' · ' + esc(e.note) : ''}</span></span>${e.proof ? `<button class="ghost" data-proof="${esc(e.proof)}">תמונה</button>` : ''}</div>`).join('')}</div></details></section>`;
  view.innerHTML = `<section class="card"><h2>↩️ החזרות מלקוחות</h2><div class="rettabs">${T.map(k => { const n = data.filter(r => r.status === k).length; return `<button data-rt="${k}" class="${k === retTab ? 'on' : ''}${k === 'exception' && n ? ' warn' : ''}" aria-pressed="${k === retTab}"><b>${n}</b>${TL[k]}</button>`; }).join('')}</div></section>
    ${retTab === 'credit_pending' || retTab === 'credit_approved' ? '<p class="muted" style="margin:0">האישור כאן הוא רישום בלבד. את הזיכוי הכספי מפיקים בקופה.</p>' : ''}
    ${L.map(card).join('') || `<section class="card"><p class="muted" style="margin:0">אין החזרות בשלב "${TL[retTab]}"</p></section>`}
    ${retTab === 'exception' && closed.length ? `<details class="card fold"><summary><h2>נסגרו (${closed.length})</h2></summary><div class="list">${closed.map(card).join('')}</div></details>` : ''}`;
  view.querySelectorAll('[data-rt]').forEach(b => b.onclick = () => { retTab = b.dataset.rt; renderView(); });
  view.querySelectorAll('[data-rship]').forEach(b => b.onclick = () => openShip(+b.dataset.rship));
  view.querySelectorAll('[data-proof]').forEach(b => b.onclick = async () => { const u = (await photoUrls([b.dataset.proof]))[b.dataset.proof]; u ? imageViewer([u], 0) : toast('התמונה לא נמצאה'); });
  view.querySelectorAll('[data-ra]').forEach(b => b.onclick = () => { const r = data.find(x => x.id == b.closest('[data-rid]').dataset.rid); b.dataset.ra === 'pick' ? pickupDialog([r], r.s?.customer_name || '', renderView) : returnDialog(r, b.dataset.ra, N); });
}
// פעולות מחסן ומנהל על החזרה
function returnDialog(r, type, N) {
  const C = Object.entries(N).filter(([, p]) => p.role === 'courier' && p.active), idem = crypto.randomUUID?.() || String(Date.now() + Math.random());
  const F = { received: ['אישור קבלה במחסן', `<p style="margin:0">השליח רשם שנאספו <b>${r.qty_picked}</b>. לספור ולבדוק את המוצר לפני האישור.</p><label for="xq">כמה התקבלו בפועל?<input id="xq" type="number" inputmode="numeric" min="0" max="999" required></label><label for="xn">הערה על מצב המוצר (חובה אם הכמות שונה)<input id="xn" maxlength="250"></label>`],
    credit_request: ['העברה לזיכוי', '<p style="margin:0">ההחזרה תחכה לאישור מנהל.</p>'],
    credit_approve: ['אישור זיכוי', '<p class="att warn" style="margin:0">רישום בלבד. האפליקציה לא מחזירה כסף ללקוח ולא מפיקה מסמך. את הזיכוי מפיקים בקופה.</p><label for="xa">סכום הזיכוי ₪ (לא חובה)<input id="xa" type="number" inputmode="decimal" min="0" step="0.01"></label><label for="xf">מספר מסמך הזיכוי (לא חובה)<input id="xf" maxlength="80"></label>'],
    credit_reject: ['דחיית הזיכוי', '<label for="xr">סיבה (חובה)<input id="xr" maxlength="250"></label>'],
    retry: ['איסוף חוזר', `<label for="xc">שליח<select id="xc">${C.map(([id, p]) => `<option value="${id}" ${id === r.courier_id ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select></label><label for="xd">יום האיסוף<input id="xd" type="date" min="${todayIL()}" value="${nextWorkDay()}"></label>`],
    close: [r.status === 'exception' ? 'סגירת החריג' : 'סגירה בלי זיכוי', '<label for="xr">איך זה נסגר? (חובה)<input id="xr" maxlength="250" placeholder="למשל: נשלח מוצר חלופי"></label>'] }[type];
  const d = openDialog(`<form class="card" method="dialog"><h2>${F[0]}</h2><p class="muted" style="margin:0">${esc(r.product)} × ${r.qty_received ?? r.qty}${r.received_at && r.qty_received !== r.qty ? ` (התקבלו ${r.qty_received} מתוך ${r.qty})` : ''} · ${esc(r.s?.customer_name || '')}</p>${F[1]}<p class="err" id="xe"></p><div class="row"><button type="button" class="ghost" data-close>ביטול</button><button class="btn" id="xok">אישור</button></div></form>`);
  const q = id => d.querySelector('#' + id), v = id => q(id)?.value.trim() || null;
  q('xok').onclick = async e => { e.preventDefault(); const er = m => (q('xe').textContent = m);
    if (type === 'received' && v('xq') == null) return er('צריך לרשום כמה התקבלו');
    if (type === 'received' && +v('xq') !== r.qty_picked && !v('xn')) return er('הכמות שונה ממה שהשליח אסף – צריך הערה');
    if (q('xr') && !v('xr')) return er('חובה למלא');
    q('xok').disabled = true;
    const error = await retEvent(r.id, type, { p_qty: v('xq') == null ? null : +v('xq'), p_reason: v('xr'), p_note: v('xn'), p_courier: v('xc'), p_date: v('xd'), p_amount: v('xa') == null ? null : +v('xa'), p_ref: v('xf'), p_idem: idem });
    if (error) { q('xok').disabled = false; return er(error.message); }
    d.close(); toast('נשמר ✓'); renderView(); };
}

const isFuture = j => j.delivery_date && j.delivery_date > todayIL();
const jobLate = j => j.delivery_date && j.delivery_date < todayIL() && !['delivered', 'cancelled'].includes(j.status);
const ddm = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '';
const cashTag = j => +j.cash_due > 0 ? `<span class="cashbadge">💵 ${j.status === 'delivered' ? 'נגבה ₪' + (+j.cash_collected || 0) : 'לגבות ₪' + (+j.cash_due)}</span>` : '';
const jobCard = (j, n) => { const [ic, lb, cls] = DST[j.status];
  return `<button class="shipcard dcard" data-job="${j.id}">${n ? `<span class="stopn">${n}</span>` : ''}<span class="who"><b>${esc(j.customer_name || 'משלוח #' + j.shipment_id)}</b>
    <span>${esc(jobAddr(j)) || '⚠️ חסרה כתובת'}${j.packages ? ` · 📦 ${j.packages} חבילות` : ''}${j.delivery_date ? ` · 📅 ${ddm(j.delivery_date)}` : ''}</span>${cashTag(j)}${brTag(j)}${j.rets?.length ? '<span class="retbadge">↩️ גם איסוף מהלקוח</span>' : ''}${j.miss?.length ? '<span class="shortbadge">⏳ משלוח חלקי</span>' : ''}${jobLate(j) ? '<span class="note">⏰ באיחור – היה אמור להימסר ב-' + ddm(j.delivery_date) + '</span>' : ''}${j.notes ? `<span class="note">⚠️ ${esc(j.notes)}</span>` : ''}</span><span class="chip ${cls}">${ic} ${lb}</span></button>`; };

async function viewCourier(view) {
  const t0 = new Date(new Date().setHours(0, 0, 0, 0)).toISOString();
  const [ALL, { data: OR }, { data: D }] = await Promise.all([myJobs(), sb.from('returns').select('*, s:shipments(customer_name, phone, city, address)').eq('courier_id', me.id).eq('status', 'pending').order('id'), sb.from('delivery_jobs').select('id,customer_name,delivered_at,cash_collected,packages').eq('courier_id', me.id).eq('status', 'delivered').gte('delivered_at', t0).order('delivered_at', { ascending: false })]);
  if (currentRoute() !== 'home') return;
  ALL.sort((a, b) => !!jobLate(a) - !!jobLate(b));  // קודם המשלוחים של היום, אחריהם מה שנשאר מימים קודמים
  let skip = [];
  const nx0 = ALL.find(j => !isFuture(j) && j.status !== 'failed'); const urls = nx0?.photos?.length ? await photoUrls(nx0.photos) : {}; if (currentRoute() !== 'home') return; try { skip = JSON.parse(sessionStorage.getItem('skip-jobs') || '[]'); } catch {}
  const J0 = ALL.filter(j => !isFuture(j)), F = ALL.filter(isFuture).sort((a, b) => a.delivery_date.localeCompare(b.delivery_date));
  const J = [...J0.filter(j => j.status !== 'failed' && !skip.includes(j.id)), ...J0.filter(j => j.status !== 'failed' && skip.includes(j.id)), ...J0.filter(j => j.status === 'failed')];
  const loose = (OR || []).filter(r => !ALL.some(j => j.id === r.job_id));  // המשלוח כבר נמסר (או שהיה אצל שליח אחר), האיסוף עוד פתוח
  const DD = D || [], total = DD.length + J0.length, pk = L => L.reduce((t, j) => t + (j.packages || 0), 0);
  const cashLeft = J0.reduce((t, j) => t + (+j.cash_due || 0), 0), cashGot = DD.reduce((t, j) => t + (+j.cash_collected || 0), 0);
  const on = sharing(), nx = J[0]?.status !== 'failed' ? J[0] : null, rest = nx ? J.slice(1) : J;
  const nav = j => j.lat != null ? `https://waze.com/ul?ll=${j.lat},${j.lng}&navigate=yes` : `https://waze.com/ul?q=${encodeURIComponent(jobAddr(j))}&navigate=yes`;
  const row = (j, n) => `<button class="stoprow ${j.status === 'failed' ? 'fail' : ''}" data-job="${j.id}"><span class="stopn">${n}</span><span class="who"><b>${esc(j.customer_name || 'משלוח #' + j.shipment_id)}</b><span>${esc(jobAddr(j)) || '⚠️ חסרה כתובת'}${j.packages ? ' · 📦 ' + j.packages : ''}${+j.cash_due > 0 ? ' · 💵 ₪' + (+j.cash_due) : ''}${j.rets?.length ? ' · ↩️ איסוף' : ''}${j.miss?.length ? ' · ⏳ חלקי' : ''}${j.status === 'failed' ? ' · ❌ לא נמסר' : jobLate(j) ? ' · ⏰ באיחור' : ''}</span></span></button>`;
  view.innerHTML = `<section class="card"><div class="row"><h2>🛵 ${esc((me.full_name || '').split(' ')[0])}</h2><button class="${on ? 'ghost' : 'btn sun'}" id="cshift">${on ? '⏹ סיום משמרת' : '▶️ התחלת משמרת'}</button></div>
      <p class="${on ? 'att ok' : 'muted'}" style="margin:0;font-size:.9rem">${on ? '🟢 במשמרת · המיקום משותף כשהאפליקציה פתוחה' : 'המיקום לא משותף – "התחלת משמרת" כשיוצאים לעבודה'}</p>
      <div class="row" style="font-weight:700;margin-top:6px"><span>היום: ${DD.length} מתוך ${total} נמסרו</span>${cashLeft || cashGot ? `<span class="okt">💵 ₪${cashLeft} לגבות</span>` : ''}</div>
      <div class="pbar"><i style="width:${total ? Math.round(DD.length / total * 100) : 0}%"></i></div></section>
    ${nx ? `<section class="card nextstop"><div class="lbl">⏭️ העצירה הבאה · ${DD.length + 1} מתוך ${total}</div>
      <h2 style="margin:2px 0">${esc(nx.customer_name || 'משלוח #' + nx.shipment_id)}</h2>
      <p class="big" style="margin:0">📍 ${esc(jobAddr(nx)) || '<b class="bad">חסרה כתובת – לברר מול החנות</b>'}</p>
      <div class="tags">${brTag(nx)}${cashTag(nx)}${nx.packages ? `<span class="pkbadge">📦 ${nx.packages} חבילות</span>` : ''}${jobLate(nx) ? '<span class="latebadge">⏰ באיחור</span>' : ''}</div>
      ${shortNote(nx.miss, true)}${retNote(nx.rets)}
      ${(nx.photos || []).some(p => urls[p]) ? `<div class="rcpt"><b>🧾 הפתק – מה לספק</b><div class="rcptshots">${nx.photos.map(p => urls[p] ? `<button type="button" class="shotbtn" data-view="${esc(urls[p])}"><img src="${esc(urls[p])}" alt="צילום הפתק"></button>` : '').join('')}</div></div>` : ''}
      ${nx.routing ? `<div class="shipnote routenote"><b>🧭 ניתוב</b>${esc(nx.routing).replace(/\n/g, '<br>')}</div>` : ''}
      ${nx.notes ? `<div class="shipnote"><b>⚠️ הערה</b>${esc(nx.notes)}</div>` : ''}
      <div class="bigbtns"><a class="btn sun" href="${nav(nx)}" target="_blank" rel="noopener">🧭 ניווט</a>${nx.phone ? `<a class="btn sun" href="tel:${esc(nx.phone)}">📞 חיוג</a>` : '<span></span>'}
        <button class="btn okb" id="nxd">✅ נמסר</button><button class="ghost" id="nxf">❌ לא נמסר</button>${J.length > 1 ? '<button class="ghost" id="nxs">⏭️ דלג</button>' : ''}<button class="ghost" id="nxo">פרטים</button></div></section>`
    : `<section class="card"><p class="big" style="margin:0">${J0.length ? 'נשארו רק משלוחים שלא נמסרו – לפתוח ולנסות שוב' : 'אין משלוחים פתוחים להיום 🎉'}</p><p class="muted" style="margin:0">משלוח חדש יופיע כאן ברגע שהמחסן יסיים להכין.</p></section>`}
    ${loose.length ? `<section class="card"><div class="lbl">↩️ איסופים שנשארו</div><p class="muted" style="margin:0">המשלוח כבר נמסר. נשאר לאסוף מהלקוח.</p><div class="list">${loose.map(r => `<div class="item" style="cursor:default;flex-wrap:wrap"><span class="who"><b>${esc(r.s?.customer_name || 'לקוח')} · ${esc(r.product)} × ${r.qty}</b><span>${esc(jobAddr(r.s || {}))}${r.pickup_date ? ' · ' + dayLabel(r.pickup_date) : ''}</span></span>${r.s?.phone ? `<a class="ghost" href="tel:${esc(r.s.phone)}">חיוג</a>` : ''}<button class="btn" data-loose="${r.id}">עדכון</button></div>`).join('')}</div></section>` : ''}
    ${rest.length || DD.length ? `<section class="card"><div class="lbl">📋 אחר כך</div><div class="stops">${rest.map((j, i) => row(j, DD.length + (nx ? 2 : 1) + i)).join('')}
      ${DD.map(j => `<div class="stoprow done"><span class="stopn">✓</span><span class="who"><b>${esc(j.customer_name || '')}</b><span>נמסר ${fmtTime(j.delivered_at)}${+j.cash_collected ? ' · 💵 ₪' + (+j.cash_collected) : ''}</span></span></div>`).join('')}</div>
      <a class="btn ghost block" href="#route">🗺️ סידור המסלול</a></section>` : ''}
    ${F.length ? `<details class="card"><summary><b>📅 משלוחים עתידיים (${F.length} · ${pk(F)} חבילות)</b></summary><div class="shiplist">${F.map(j => jobCard(j)).join('')}</div></details>` : ''}`;
  const q = id => view.querySelector('#' + id);
  q('cshift').onclick = () => { try { localStorage.setItem('share-loc', on ? '0' : '1'); } catch {} on ? stopLoc() : startLoc(); renderView(); };
  view.querySelectorAll('[data-job]').forEach(b => b.onclick = () => openJob(+b.dataset.job));
  const shots = [...view.querySelectorAll('[data-view]')].map(b => b.dataset.view);
  view.querySelectorAll('[data-view]').forEach((b, i) => b.onclick = () => imageViewer(shots, i));
  view.querySelectorAll('[data-loose]').forEach(b => b.onclick = () => { const r = loose.find(x => x.id == b.dataset.loose); pickupDialog([r], r.s?.customer_name || '', renderView); });
  if (nx) { q('nxd').onclick = () => jobEvent(nx, 'delivered'); q('nxf').onclick = () => jobEvent(nx, 'failed'); q('nxo').onclick = () => openJob(nx.id);
    if (q('nxs')) q('nxs').onclick = () => { try { sessionStorage.setItem('skip-jobs', JSON.stringify([...skip.filter(x => x !== nx.id), nx.id])); } catch {} renderView(); }; }
  startLoc();
}

async function viewJob(view) {
  try { djobId ||= +sessionStorage.getItem('djob'); } catch {}
  const [{ data: j }, { data: ev }, N, { data: RT }] = await Promise.all([sb.from('delivery_jobs').select('*').eq('id', djobId).maybeSingle(),
    sb.from('delivery_events').select('*').eq('job_id', djobId).order('server_at'), names(), sb.from('returns').select('*').eq('job_id', djobId).order('id')]);
  const { data: miss } = j ? await sb.from('shipment_shortages').select('*').eq('shipment_id', j.shipment_id).neq('mode', 'wait').neq('status', 'cancelled').order('id') : {};
  const wait = (miss || []).filter(h => h.mode === 'job' && h.status === 'open');
  if (currentRoute() !== 'djob') return;
  if (!j) { view.innerHTML = '<section class="card"><p class="muted">המשלוח לא נמצא או שאין הרשאה</p></section>'; return; }
  const urls = await photoUrls(j.photos), [ic, lb, cls] = DST[j.status], open = !['delivered', 'cancelled'].includes(j.status), mine = j.courier_id === me.id, pendR = (RT || []).filter(r => r.status === 'pending' && (r.courier_id === me.id || me.role === 'manager'));
  const nav = j.lat != null ? `https://waze.com/ul?ll=${j.lat},${j.lng}&navigate=yes` : `https://waze.com/ul?q=${encodeURIComponent(jobAddr(j))}&navigate=yes`;
  view.innerHTML = `<section class="card shipview"><div class="row"><button class="ghost" id="jback">→ חזרה</button><span class="chip ${cls}">${ic} ${lb}</span></div>
    <h2>${esc(j.customer_name || 'משלוח #' + j.shipment_id)}</h2>
    ${brTag(j)}<p style="margin:0">${esc(jobAddr(j)) || '<b class="bad">⚠️ חסרה כתובת – לברר מול החנות</b>'}${j.phone ? ` · <a href="tel:${esc(j.phone)}">${esc(j.phone)}</a>` : ''}</p>
    <p class="muted" style="margin:0">🛵 ${esc(N[j.courier_id]?.full_name || 'לא שובץ')} · הוכן ${fmtTime(j.ready_at)}${j.delivery_date ? ` · 📅 אספקה ${ddm(j.delivery_date)}${jobLate(j) ? ' <b class="bad">⏰ באיחור</b>' : isFuture(j) ? ' (עתידי)' : ''}` : ''}${j.packages ? ` · <b>📦 ${j.packages} חבילות</b>` : ''}</p>
    ${+j.cash_due > 0 ? `<div class="shipnote cashnote"><b>💵 גבייה במזומן: ₪${+j.cash_due}</b>${j.status === 'delivered' ? 'נגבה ₪' + (+j.cash_collected || 0) : 'לגבות מהלקוח לפני המסירה'}</div>` : ''}
    ${j.notes ? `<div class="shipnote"><b>⚠️ הערה למשלוח</b>${esc(j.notes)}</div>` : ''}
    ${j.routing ? `<div class="shipnote routenote"><b>🧭 ניתוב – הוראות הגעה</b>${esc(j.routing).replace(/0\d[\d-]{7,10}/g, m => `<a href="tel:${m}">📞 ${m}</a>`).replace(/\n/g, '<br>')}</div>` : ''}
    ${shortNote((miss || []).filter(h => h.mode === 'partial'), true)}${shortNote(wait)}${retNote(RT)}${pendR.length ? '<button class="btn sun block" id="jpick">↩️ אישור איסוף מהלקוח</button>' : ''}
    ${open && (mine || me.role === 'manager') ? `<div class="jbtns">
      <a class="btn sun" href="${nav}" target="_blank" rel="noopener">🧭 ניווט</a>${j.phone ? `<a class="btn sun" href="tel:${esc(j.phone)}">📞 התקשרות</a>` : ''}
      ${j.status === 'ready' ? '<button class="btn" data-ev="out">🛵 יצאתי לדרך</button>' : ''}${j.status === 'out' ? '<button class="btn" data-ev="arrived">📍 הגעתי</button>' : ''}
      ${me.role === 'manager' ? '<button class="ghost" id="jre">🔀 שיוך לשליח אחר</button>' : ''}
      ${j.status === 'failed' ? '<button class="btn" data-ev="retry">🔁 ניסיון נוסף</button>' : '<button class="btn big" data-ev="delivered">נמסר ✅</button><button class="ghost danger" data-ev="failed">❌ לא נמסר / בעיה</button>'}</div>` : ''}
    ${me.role === 'manager' && j.status !== 'delivered' ? wait.length ? '<a class="btn ghost block" href="#short">⏳ למוצרים חסרים</a>' : `<button class="ghost block" id="jpost">${j.status === 'cancelled' ? 'החזרת המשלוח לשליח' : 'דחיית המשלוח'}</button>` : ''}
    ${me.role === 'manager' && j.status !== 'delivered' ? '<button class="ghost block" id="jdest">שינוי יעד</button>' : ''}
    <div class="bigshots">${j.photos.map(p => urls[p] ? `<button type="button" class="shotbtn" data-view="${esc(urls[p])}"><img src="${esc(urls[p])}" alt="פתק"></button>` : '').join('')}</div>
    <h3>ציר זמן</h3><div class="list">${(ev || []).map(e => `<div class="item" style="cursor:default"><span class="who"><b>${{ out: '🛵 יצא', arrived: '📍 הגיע', delivered: '✅ נמסר', failed: '❌ לא נמסר', retry: '🔁 ניסיון נוסף', cancelled: '⛔ בוטל', reassigned: '🔀 שיוך מחדש', postponed: '📅 יום האספקה השתנה', paused: '⏳ ממתין למוצר', resumed: '📦 חזר לשליח', destination: '📍 היעד השתנה' }[e.event_type] || e.event_type}${e.reason ? ' · ' + esc(e.reason) : ''}</b>
      <span>${esc(N[e.actor]?.full_name || '')} · ${fmtTime(e.server_at)}${e.lat != null ? ` · 📍 GPS ±${Math.round(e.acc)}מ׳` : e.event_type.match(/delivered|failed|arrived/) ? ' · ללא GPS' : ''}${e.note ? ' · ' + esc(e.note) : ''}</span></span></div>`).join('') || '<p class="muted" style="margin:0">עוד אין אירועים</p>'}</div></section>`;
  if (pendR.length) view.querySelector('#jpick').onclick = () => pickupDialog(pendR, j.customer_name || '', renderView);
  view.querySelector('#jback').onclick = () => history.length > 1 ? history.back() : goTo(me.role === 'courier' ? 'home' : 'deliv');
  const shots = [...view.querySelectorAll('[data-view]')].map(b => b.dataset.view);
  view.querySelectorAll('[data-view]').forEach((b, i) => b.onclick = () => imageViewer(shots, i));
  view.querySelectorAll('[data-ev]').forEach(b => b.onclick = () => jobEvent(j, b.dataset.ev));
  if (view.querySelector('#jdest')) view.querySelector('#jdest').onclick = () => destDialog(j, RT);
  if (view.querySelector('#jpost')) view.querySelector('#jpost').onclick = () => postponeDialog(j);
  const re = view.querySelector('#jre'); if (re) re.onclick = () => {
    const C = Object.entries(N).filter(([id, p]) => p.role === 'courier' && p.active && id !== j.courier_id);
    const d = openDialog(`<form class="card" method="dialog"><h2>🔀 שיוך לשליח אחר</h2><label for="rc">שליח<select id="rc">${C.map(([id, p]) => `<option value="${id}">${esc(p.full_name)}</option>`).join('')}</select></label>
      <label for="rr">סיבה (חובה)<input id="rr" required></label><p class="err" id="rer"></p><div class="row"><button type="button" class="ghost" data-close>ביטול</button><button class="btn" id="rok">שיוך</button></div></form>`);
    d.querySelector('#rok').onclick = async e => { e.preventDefault(); const r = d.querySelector('#rr').value.trim(); if (!r) return (d.querySelector('#rer').textContent = 'צריך סיבה');
      const { error } = await sb.rpc('delivery_reassign', { p_job: j.id, p_courier: d.querySelector('#rc').value, p_reason: r });
      if (error) return (d.querySelector('#rer').textContent = error.message); d.close(); toast('שויך ✓'); renderView(); }; };
}

function jobEvent(j, type) {
  const idem = crypto.randomUUID?.() || String(Date.now() + Math.random());
  const fin = type === 'delivered' || type === 'failed';
  const d = openDialog(`<form class="card" method="dialog"><h2>${{ out: '🛵 יוצא/ת לדרך?', arrived: '📍 הגעת ללקוח?', delivered: '✅ אישור מסירה', failed: '❌ לא נמסר', retry: '🔁 ניסיון נוסף?' }[type]}</h2>
    <p class="muted" style="margin:0">${esc(j.customer_name || '#' + j.shipment_id)} · ${esc(jobAddr(j))}</p>
    ${type === 'delivered' && +j.cash_due > 0 ? `<div class="shipnote cashnote"><b>💵 לגבות ₪${+j.cash_due} במזומן</b><label for="jc">סכום שנגבה בפועל<input id="jc" type="number" inputmode="decimal" min="0" step="0.01" value="${+j.cash_due}"></label></div>` : ''}
    ${type === 'failed' ? `<label for="jr">סיבה (חובה)<select id="jr" required><option value="">— לבחור —</option>${FAIL_REASONS.map(r => `<option>${r}</option>`).join('')}</select></label>` : ''}
    ${fin ? '<label for="jn">הערה (לא חובה)<textarea id="jn" rows="2"></textarea></label><label for="jp">📷 תמונת הוכחה (לא חובה, בלי אנשים ובלי כרטיס אשראי)<input id="jp" type="file" accept="image/*" capture="environment"></label>' : ''}
    <p class="err" id="je"></p><div class="row"><button type="button" class="ghost" data-close>ביטול</button><button class="btn" id="jok">אישור</button></div></form>`);
  d.querySelector('#jok').onclick = async e => { e.preventDefault();
    const q = id => d.querySelector('#' + id), btn = q('jok');
    if (type === 'failed' && !q('jr').value) return (q('je').textContent = 'צריך לבחור סיבה');
    const cash = q('jc') ? parseFloat(q('jc').value) : null;
    if (q('jc') && !(cash >= 0)) return (q('je').textContent = 'צריך לרשום כמה נגבה (0 אם לא שולם)');
    btn.disabled = true; btn.textContent = 'שומר…';
    try {
      const own = j.courier_id === me.id, g = own ? await gpsNow() : null; let proof = null;  // מנהל שסוגר בשביל שליח: בלי המיקום שלו
      if (fin && q('jp').files[0]) proof = await uploadShipPhoto(q('jp').files[0]);
      const { error } = await sb.rpc('delivery_event', { p_job: j.id, p_type: type, p_reason: q('jr')?.value || null, p_note: q('jn')?.value.trim() || null,
        p_lat: g?.lat ?? null, p_lng: g?.lng ?? null, p_acc: g?.acc ?? null, p_gps_at: g?.at ?? null, p_proof: proof, p_idem: idem, p_client_at: new Date().toISOString(), p_cash: cash });
      if (error) throw error;
      d.close(); toast(type === 'delivered' ? own ? 'נמסר ✅ ממשיכים לעצירה הבאה' : 'נרשם כנמסר ✅' : 'נשמר' + (g || !own ? '' : ' (ללא מיקום GPS)'));
      const next = () => fin && me.role === 'courier' ? goTo('home') : renderView();
      if (type !== 'delivered') return next();
      // המסירה כבר נשמרה. האיסוף מאושר בנפרד
      const { data: R } = await sb.from('returns').select('*').eq('job_id', j.id).eq('status', 'pending').order('id');
      R?.length ? pickupDialog(R, `${j.customer_name || ''} · המסירה נרשמה, עכשיו האיסוף`, next) : next();
    } catch (x) { btn.disabled = false; btn.textContent = 'אישור'; q('je').textContent = navigator.onLine ? (x.message || 'השמירה נכשלה') : 'אין אינטרנט – לא נשמר. נסו שוב כשיש קליטה.'; }
  };
}

async function viewHist(view) {
  const J = await myJobs(false); if (currentRoute() !== 'hist') return;
  view.innerHTML = `<section class="card"><h2>🕘 היסטוריה (30 יום)</h2><p class="muted" style="margin:0">נמסרו: <b>${J.filter(j => j.status === 'delivered').length}</b> משלוחים · <b>${J.filter(j => j.status === 'delivered').reduce((t, j) => t + (j.packages || 0), 0)}</b> חבילות</p></section><section class="shiplist">${J.sort((a, b) => b.updated_at.localeCompare(a.updated_at)).map(j => jobCard(j)).join('') || '<section class="card"><p class="muted" style="margin:0">אין עדיין משלוחים שהסתיימו</p></section>'}</section>`;
  view.querySelectorAll('[data-job]').forEach(b => b.onclick = () => openJob(+b.dataset.job));
}

let routeLate = false;  // ברירת מחדל: כל יום ליומו, רק המשלוחים של היום
async function viewRoute(view) {
  let [J, { data: R }] = await Promise.all([myJobs(), sb.from('courier_routes').select('*').eq('courier_id', me.id).maybeSingle()]);
  if (currentRoute() !== 'route') return;
  R ||= {}; J = J.filter(j => j.status !== 'failed' && !isFuture(j)); const late = J.filter(jobLate).length, rest = !routeLate && late < J.length ? J.filter(jobLate) : [];  // לא במסלול: נשמרים בסוף
  J = J.filter(j => !rest.includes(j));
  view.innerHTML = `<section class="card"><div class="row"><h2>🗺️ תכנון מסלול</h2><button class="ghost" id="rback">→ חזרה</button></div>
    ${['start', 'end'].map(k => `<label for="r${k}">${k === 'start' ? '🟢 נקודת יציאה' : '🏁 נקודת חזרה'}<div class="row"><input id="r${k}" style="flex:1" value="${esc(R[k + '_label'] || '')}" placeholder="כתובת או מיקום נוכחי"><button type="button" class="ghost" data-here="${k}">📍 כאן</button></div></label>`).join('')}
    ${late && late < J.length + rest.length ? `<label class="check" for="rlate"><input type="checkbox" id="rlate" ${routeLate ? 'checked' : ''}> לכלול גם ${late} משלוחים שנשארו פתוחים מימים קודמים</label>` : ''}
    <button class="btn block" id="rplan">✨ חישוב סדר עצירות</button><p class="muted" id="rinfo" style="margin:0">${R.distance_m ? `חישוב אחרון: ${(R.distance_m / 1000).toFixed(1)} ק״מ · כ-${Math.round(R.duration_s / 60)} דק׳ נסיעה (הערכה)` : ''}</p>
    <div id="rmap" class="rmap"></div></section>
    <section class="card"><h3>סדר העצירות</h3><div class="list" id="rlist">${J.map((j, i) => `<div class="item" style="cursor:default"><span class="stopn">${i + 1}</span><span class="who"><b>${esc(j.customer_name || '#' + j.shipment_id)}</b><span>${esc(jobAddr(j)) || '⚠️ חסרה כתובת'}${j.lat != null ? '' : cityPoint(j) ? ' · מיקום משוער לפי היישוב' : ' · עוד לא מוקם במפה'}${jobLate(j) ? ` · <b class="bad">מיום ${ddm(j.delivery_date)}</b>` : ''}</span></span>
      <button class="ghost" data-up="${i}" aria-label="למעלה" ${i ? '' : 'disabled'}>▲</button><button class="ghost" data-dn="${i}" aria-label="למטה" ${i < J.length - 1 ? '' : 'disabled'}>▼</button></div>`).join('') || '<p class="muted" style="margin:0">אין משלוחים פתוחים</p>'}</div></section>`;
  const q = id => view.querySelector('#' + id), info = m => (q('rinfo').textContent = m);
  q('rback').onclick = () => goTo('home');
  const pt = { start: R.start_lat != null ? { lat: R.start_lat, lng: R.start_lng } : null, end: R.end_lat != null ? { lat: R.end_lat, lng: R.end_lng } : null };
  view.querySelectorAll('[data-here]').forEach(b => b.onclick = async () => { info('מאתר מיקום…'); const g = await gpsNow(); if (!g) return info('לא התקבל מיקום – בדקו הרשאת מיקום');
    pt[b.dataset.here] = g; q('r' + b.dataset.here).value = 'מיקום נוכחי'; info('✓ נשמר'); });
  if (q('rlate')) q('rlate').onchange = () => { routeLate = q('rlate').checked; renderView(); };
  const save = order => Promise.all([...order, ...rest].map((j, i) => sb.rpc('delivery_patch', { p_job: j.id, p_order: i + 1 })));
  const move = async (i, d) => { const o = [...J]; [o[i], o[i + d]] = [o[i + d], o[i]]; await save(o); renderView(); };
  view.querySelectorAll('[data-up]').forEach(b => b.onclick = () => move(+b.dataset.up, -1));
  view.querySelectorAll('[data-dn]').forEach(b => b.onclick = () => move(+b.dataset.dn, 1));
  q('rplan').onclick = async () => {
    for (const k of ['start', 'end']) { const v = q('r' + k).value.trim(); if (v && v !== 'מיקום נוכחי' && v !== R[k + '_label']) pt[k] = await geocode(v); }
    if (!pt.start) return info('צריך נקודת יציאה (כתובת או 📍 כאן)'); pt.end ||= pt.start;
    q('rplan').disabled = true; const T = J, at = new Map(); let n = 0;
    for (const j of T) { info(`מאתר כתובות במפה… ${++n} מתוך ${T.length}`); const g = jobAddr(j) ? await locateJob(j) : null; if (!view.isConnected || !q('rplan')) return;
      if (g) at.set(j.id, g); if (g?.exact && j.lat == null) await sb.rpc('delivery_patch', { p_job: j.id, p_lat: g.lat, p_lng: g.lng }); }
    q('rplan').disabled = false;
    const S = T.filter(j => at.has(j.id)), miss = T.length - S.length, near = S.filter(j => !at.get(j.id).exact).length;
    if (!S.length) return info('אין כתובות שזוהו במפה – אפשר לסדר ידנית');
    info('מחשב מסלול לפי כבישים…');
    try {
      const c = [pt.start, ...S.map(j => at.get(j.id)), pt.end].map(p => `${p.lng},${p.lat}`).join(';');
      const r = await (await fetch(`https://router.project-osrm.org/trip/v1/driving/${c}?source=first&destination=last&roundtrip=false&overview=false`)).json();
      if (r.code !== 'Ok') throw 0;
      const order = S.map((j, i) => [j, r.waypoints[i + 1].waypoint_index]).sort((a, b) => a[1] - b[1]).map(x => x[0]);
      await save([...order, ...J.filter(j => !at.has(j.id))]);
      await sb.from('courier_routes').upsert({ courier_id: me.id, start_lat: pt.start.lat, start_lng: pt.start.lng, start_label: q('rstart').value, end_lat: pt.end.lat, end_lng: pt.end.lng, end_label: q('rend').value || q('rstart').value,
        distance_m: Math.round(r.trips[0].distance), duration_s: Math.round(r.trips[0].duration), updated_at: new Date().toISOString() });
      toast(`✓ מסלול מוצע: ${(r.trips[0].distance / 1000).toFixed(1)} ק״מ${near ? ` · ${near} לפי היישוב` : ''}${miss ? ` · ${miss} בלי מיקום, בסוף` : ''}`); renderView();
    } catch { info('שירות המסלולים לא זמין כרגע – אפשר לסדר ידנית עם ▲▼'); }
  };
  drawMap(q('rmap'), [...(pt.start ? [{ ...pt.start, label: '🟢', cls: 'st' }] : []), ...J.map((j, i) => ({ ...(j.lat != null ? { lat: j.lat, lng: j.lng } : cityPoint(j) || {}), label: String(i + 1) }))]);
}

// מנהל: שליחים לפי ימים. k = yest/today/tom/תאריך, או late (פתוחים מימים קודמים) / nocour (בלי שליח)
const dfil = { k: 'today', rd: '', st: '', open: new Set() };
const jobDay = j => j.delivery_date || todayIL(new Date(j.ready_at)), jobShut = j => ['delivered', 'cancelled'].includes(j.status);
async function viewDeliv(view) {
  const T = todayIL(), tabs = [['yest', 'אתמול', addDays(T, -1)], ['today', 'היום', T], ['tom', 'מחר', addDays(T, 1)]], k = dfil.k, spec = k === 'late' || k === 'nocour';
  const D = spec ? T : tabs.find(t => t[0] === k)?.[2] || k, from = addDays(D, -1) + 'T20:00:00Z', to = addDays(D, 1) + 'T00:00:00Z';
  const [N, br, { data: J, error }, { data: loc }] = await Promise.all([names(), branches(true),
    sb.from('delivery_jobs').select('*').or(`status.not.in.(delivered,cancelled),delivery_date.eq.${D},and(delivered_at.gte.${from},delivered_at.lt.${to}),and(delivery_date.is.null,ready_at.gte.${from},ready_at.lt.${to})`).order('stop_order', { nullsFirst: false }).order('id'),
    sb.from('courier_location').select('*')]);
  const ALL = J || [], ids = f => ALL.filter(f).map(j => j.id);
  const [{ data: RT }, { data: EV }, { data: SO }] = await Promise.all([
    sb.from('returns').select('job_id').eq('status', 'pending').in('job_id', ids(j => !jobShut(j))),
    sb.from('delivery_events').select('job_id, reason').eq('event_type', 'failed').in('job_id', ids(j => j.status === 'failed')).order('id'),
    sb.from('shipment_shortages').select('shipment_id').eq('mode', 'job').eq('status', 'open')]);
  if (currentRoute() !== 'deliv') return;
  const why = Object.fromEntries((EV || []).map(e => [e.job_id, e.reason])), hasR = new Set((RT || []).map(r => r.job_id)), waits = new Set((SO || []).map(h => h.shipment_id));
  const day = ALL.filter(j => jobDay(j) === D), gone = day.filter(j => j.status === 'cancelled'), L = k === 'late' ? ALL.filter(j => !jobShut(j) && jobDay(j) < T) : k === 'nocour' ? ALL.filter(j => !jobShut(j) && !j.courier_id) : day.filter(j => j.status !== 'cancelled');
  const wasOn = j => j.status === 'delivered' && todayIL(new Date(j.delivered_at)) === D, older = spec ? [] : ALL.filter(j => wasOn(j) && jobDay(j) !== D);
  const done = L.filter(j => j.status === 'delivered'), left = L.filter(j => !jobShut(j)), bad = left.filter(j => j.status === 'failed'), past = k === 'late' || (!spec && D < T), future = !spec && D > T;
  const sum = (X, f) => Math.round(X.reduce((t, j) => t + (+j[f] || 0), 0) * 100) / 100, got = sum(ALL.filter(wasOn), 'cash_collected'), owe = sum(left, 'cash_due');
  const lateN = ALL.filter(j => !jobShut(j) && jobDay(j) < T).length, noN = ALL.filter(j => !jobShut(j) && !j.courier_id).length;
  const one = (n, a, b) => n === 1 ? a : `${n} ${b}`, nm = j => esc(j.customer_name || 'משלוח #' + j.shipment_id), cn = j => esc(N[j.courier_id]?.full_name || 'בלי שליח');
  const dn = { yest: 'אתמול', today: 'היום', tom: 'מחר' }[k] || dayLabel(D);
  const C = Object.entries(N).filter(([id, p]) => p.role === 'courier' && (p.active || L.some(j => j.courier_id === id)));
  const ago = t => { const m = Math.round((Date.now() - new Date(t)) / 60000); return m < 1 ? 'עכשיו' : m < 60 ? `לפני ${m} דק׳` : m < 1440 ? `לפני ${Math.round(m / 60)} שע׳` : ''; };
  const TAG = { ready: ['📦', future ? '' : 'עוד לא יצא'], out: ['🛵', 'בדרך'], arrived: ['📍', 'אצל הלקוח'], failed: ['❌', 'לטיפול'], delivered: ['✅', ''], cancelled: ['⛔', ''] };
  const sub = (j, who) => [who && cn(j), who && jobDay(j) !== D ? 'אספקה ' + dayLabel(jobDay(j)) : '', j.to_branch ? '🏪 לסניף ' + esc(j.city || '') : esc(j.city || j.address || ''), j.status === 'failed' ? esc(why[j.id] || 'לא נמסר') : '', j.packages > 1 ? `${j.packages} חבילות` : '',
    j.status === 'delivered' ? (+j.cash_collected ? `נגבו ₪${+j.cash_collected}` : '') : +j.cash_due > 0 && j.status !== 'cancelled' ? `לגבות ₪${+j.cash_due}` : '', hasR.has(j.id) ? '↩️ גם איסוף' : '', j.status === 'cancelled' && waits.has(j.shipment_id) ? 'מחכה למוצר' : ''].filter(Boolean).join(' · ');
  const row = (j, who) => { const [ic, tg] = TAG[j.status]; return `<button class="drow ${j.status === 'failed' ? 'bad' : ''}" data-job="${j.id}"><i>${ic}</i><span class="who"><b>${nm(j)}</b><span>${sub(j, who)}</span></span>${tg ? `<em>${tg}</em>` : '<u>›</u>'}</button>`; };
  const fold = (id, title, body, cls = '') => `<details class="dfold ${cls}" data-fold="${id}" ${dfil.open.has(id) ? 'open' : ''}><summary>${title}</summary>${body}</details>`;
  const rank = { failed: 0, arrived: 1, out: 2, ready: 3 }, sorted = X => [...X].sort((a, b) => rank[a.status] - rank[b.status]);
  const some = (id, X, who) => X.slice(0, 5).map(j => row(j, who)).join('') + (X.length > 5 ? fold('m' + id, `עוד ${X.length - 5}`, X.slice(5).map(j => row(j, who)).join('')) : '');
  const closeBox = X => `<section class="card dred"><h3 style="margin:0">⚠️ ${one(X.length, 'משלוח אחד לא נסגר', 'משלוחים לא נסגרו')}</h3><p class="muted" style="margin:0">לא סומן שהם נמסרו. מה קרה איתם?</p>${X.map(j => `<div class="dq"><button class="drow" data-job="${j.id}"><span class="who"><b>${nm(j)}</b><span>${sub(j, true)}</span></span><u>›</u></button><div class="pkpair"><button class="btn" data-ok="${j.id}">נמסר</button><button class="ghost" data-mv="${j.id}">ליום אחר</button></div></div>`).join('')}</section>`;
  const courCard = ([id, p]) => { const M = L.filter(j => j.courier_id === id), dd = M.filter(j => j.status === 'delivered'), o = sorted(M.filter(j => !jobShut(j))), l = k === 'today' && (loc || []).find(x => x.courier_id === id), at = l && ago(l.received_at);
    return `<section class="card dcour" data-cour="${id}"><div class="row"><h3 style="margin:0">${esc(p.full_name)}</h3><span class="muted">${!M.length ? 'אין משלוחים' : future ? one(M.length, 'משלוח אחד', 'משלוחים') : `${dd.length} מתוך ${M.length}`}</span></div>${at ? `<small class="muted">📍 מיקום אחרון ${at}</small>` : ''}
      ${M.length && !future ? `<span class="pbar"><i style="width:${Math.round(dd.length / M.length * 100)}%"></i></span>` : ''}${past ? '' : some(id, o)}${dd.length ? fold('d' + id, '✅ ' + one(dd.length, 'אחד נמסר', 'נמסרו'), dd.map(j => row(j)).join(''), 'ok') : ''}</section>`; };
  const other = !spec && !tabs.some(t => t[0] === k);
  view.innerHTML = `<div class="row"><h2 style="margin:0">🛵 שליחים</h2><a class="btn ghost" href="#ship">📦 משלוחים</a></div>
    <div class="dtabs">${tabs.map(([id, lb, d]) => `<button data-k="${id}" class="${k === id ? 'on' : ''}" aria-pressed="${k === id}"><b>${lb}</b><small>${dayLabel(d)}</small></button>`).join('')}<label class="${other ? 'on' : ''}"><b>📅</b><small>${other ? dayLabel(D) : 'יום אחר'}</small><input type="date" id="dday" aria-label="יום אחר" value="${other ? D : ''}"></label></div>
    ${error ? '<section class="card"><p class="err" style="margin:0">הטעינה נכשלה. בדקו את האינטרנט ונסו שוב.</p></section>' : `
    ${k === 'today' && lateN ? `<button class="alertrow r" data-k="late">⚠️ ${one(lateN, 'משלוח אחד פתוח', 'פתוחים')} מימים קודמים<span>›</span></button>` : ''}
    ${k === 'today' && noN > L.filter(j => !jobShut(j) && !j.courier_id).length ? `<button class="alertrow y" data-k="nocour">⚠️ ${one(noN, 'משלוח אחד', 'משלוחים')} בלי שליח<span>›</span></button>` : ''}
    ${k === 'nocour' ? `<section class="card"><h3 style="margin:0">${noN ? 'משלוחים בלי שליח' : '✓ לכל המשלוחים יש שליח'}</h3>${noN ? '<p class="muted" style="margin:0">לוחצים על משלוח ובוחרים "שיוך לשליח אחר".</p>' : ''}${L.map(j => row(j, true)).join('')}</section>`
    : k === 'late' ? left.length ? closeBox(left) : '<section class="card"><p class="att ok" style="margin:0">✓ אין משלוחים פתוחים מימים קודמים</p></section>'
    : `<section class="card dsum"><strong>${!L.length ? `אין משלוחים ל${dn === 'אתמול' || dn === 'היום' || dn === 'מחר' ? dn : 'יום ' + dn}` : future ? `${one(L.length, 'משלוח אחד מוכן', 'משלוחים מוכנים')} ל${k === 'tom' ? 'מחר' : 'יום ' + dn}` : `${done.length} מתוך ${L.length} נמסרו`}</strong>
      ${L.length && k === 'today' ? `<div class="dk"><span class="ok"><b>${done.length}</b>נמסרו</span><span class="wa"><b>${left.length - bad.length}</b>נשארו</span><span class="no"><b>${bad.length}</b>לא נמסרו</span></div>` : ''}
      ${future ? L.length ? `<span>📦 ${one(sum(L, 'packages'), 'חבילה אחת', 'חבילות')}${owe ? ` · 💵 לגבות ₪${owe}` : ''}</span>` : '' : got || owe ? `<span>💵 ${[got && `נגבו ₪${got}`, owe && `נשאר לגבות ₪${owe}`].filter(Boolean).join(' · ')}</span>` : ''}</section>
    ${past && left.length ? closeBox(sorted(left)) : ''}
    ${!past && L.some(j => !j.courier_id) ? `<section class="card dred"><h3 style="margin:0">⚠️ בלי שליח</h3>${some('no', sorted(L.filter(j => !j.courier_id && !jobShut(j))))}</section>` : ''}
    ${L.length ? C.filter(([id]) => !past || L.some(j => j.courier_id === id)).map(courCard).join('') : ''}
    ${older.length || gone.length ? `<section class="card">${older.length ? fold('old', `✅ ${one(older.length, 'אחד נמסר', 'נמסרו')} ${k === 'today' ? 'היום' : 'ביום הזה'} מתאריכים אחרים`, older.map(j => row(j, true)).join(''), 'ok') : ''}${gone.length ? fold('gone', '⛔ ' + one(gone.length, 'אחד ירד מהרשימה', 'ירדו מהרשימה'), gone.map(j => row(j, true)).join('')) : ''}</section>` : ''}`}
    <section class="card">${k === 'today' ? fold('map', '🗺️ מפה', '<div id="dmap" class="rmap small"></div>') : ''}
      ${fold('find', '🔎 חיפוש לפי יום הכנה או מצב', `<div class="grid2"><label for="frd">יום הכנה<input id="frd" type="date" value="${dfil.rd}"></label><label for="fst">מצב<select id="fst"><option value="">הכול</option>${Object.entries(DST).map(([v, x]) => `<option value="${v}" ${dfil.st === v ? 'selected' : ''}>${x[1]}</option>`).join('')}</select></label></div><div id="ffound"></div>`)}
      ${fold('def', '⚙️ שליח קבוע לכל סניף', br.map(b => `<label for="dc${b.id}">${esc(b.name)}<select id="dc${b.id}" data-br="${b.id}"><option value="">— ללא —</option>${C.filter(([, p]) => p.active).map(([id, p]) => `<option value="${id}" ${b.default_courier === id ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select></label>`).join(''))}</section>`}`;
  const bind = el => el.querySelectorAll('[data-job]').forEach(b => b.onclick = () => openJob(+b.dataset.job)), byId = id => ALL.find(j => j.id === +id);
  bind(view);
  view.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { dfil.k = b.dataset.k; renderView(); scrollTo(0, 0); });
  view.querySelector('#dday').onchange = e => { const v = e.target.value; if (!v) return; dfil.k = tabs.find(t => t[2] === v)?.[0] || v; renderView(); };
  view.querySelectorAll('[data-ok]').forEach(b => b.onclick = () => jobEvent(byId(b.dataset.ok), 'delivered'));
  view.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => postponeDialog(byId(b.dataset.mv)));
  if (error) return;
  const map = () => { const el = view.querySelector('#dmap'); if (!el || el.dataset.on) return; el.dataset.on = 1;
    drawMap(el, [...(loc || []).map(l => ({ lat: l.lat, lng: l.lng, label: '🛵 ' + (N[l.courier_id]?.full_name || ''), cls: Date.now() - new Date(l.received_at) > 10 * 60000 ? 'stale' : 'cour' })), ...left.map(j => ({ lat: j.lat, lng: j.lng, label: '📦' }))]).catch(() => { el.textContent = 'המפה לא נטענה'; }); };
  const find = async () => { const box = view.querySelector('#ffound'), rd = dfil.rd, st = dfil.st; if (!rd && !st) return (box.innerHTML = '');
    let q = sb.from('delivery_jobs').select('*').order('id', { ascending: false }).limit(200); if (st) q = q.eq('status', st); if (rd) q = q.gte('ready_at', addDays(rd, -1) + 'T20:00:00Z').lt('ready_at', addDays(rd, 1) + 'T00:00:00Z');
    const { data } = await q; if (!box.isConnected || rd !== dfil.rd || st !== dfil.st) return;
    const F = (data || []).filter(j => !rd || todayIL(new Date(j.ready_at)) === rd); box.innerHTML = F.map(j => row(j, true)).join('') || '<p class="muted">לא נמצאו משלוחים</p>'; bind(box); };
  view.querySelectorAll('[data-fold]').forEach(d => d.ontoggle = () => { dfil.open[d.open ? 'add' : 'delete'](d.dataset.fold); if (d.open && d.dataset.fold === 'map') map(); });
  if (dfil.open.has('map')) map();
  view.querySelector('#frd').onchange = e => { dfil.rd = e.target.value; find(); }; view.querySelector('#fst').onchange = e => { dfil.st = e.target.value; find(); }; find();
  view.querySelectorAll('[data-br]').forEach(s => s.onchange = async () => { const { error } = await sb.from('branches').update({ default_courier: s.value || null }).eq('id', +s.dataset.br); toast(error ? 'השמירה נכשלה' : 'נשמר ✓'); branches(true); });
}

// סיום הכנה: שליח (פנימי) + מספר חבילות → shipment_mark_ready (אטומי בשרת)
async function readyDialog(x) {
  const N = await names(), br = await branches(), C = Object.entries(N).filter(([, p]) => p.role === 'courier' && p.active);
  const { data: RT } = await sb.from('returns').select('*').eq('shipment_id', x.id).order('id');
  const def = br.find(b => b.id === x.branch_id)?.default_courier;
  const d = openDialog(`<form class="card" method="dialog"><h2>✅ הוכן במחסן</h2><p class="muted" style="margin:0">${esc(x.customer_name || 'משלוח #' + x.id)}</p>
    ${x.external ? '<p class="extbadge big">🚚 משלוח חיצוני – בלי שליח פנימי</p>' : `<label for="rdc">🛵 שליח (חובה)<select id="rdc" required><option value="">— לבחור שליח —</option>${C.map(([id, p]) => `<option value="${id}" ${id === def ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select></label>`}
    ${retNote(RT, '↩️ השליח צריך גם לאסוף מהלקוח')}
    ${x.external ? '' : '<label for="rdp">📦 מספר חבילות שהוכנו בפועל (חובה)<input id="rdp" type="number" inputmode="numeric" min="1" max="999" required></label>'}
    <p class="err" id="rde"></p><div class="row"><button type="button" class="ghost" data-close>ביטול</button><button class="btn" id="rdok">${x.external ? 'אישור הכנה' : 'אישור הכנה והעברה לשליח'}</button></div></form>`);
  const q = id => d.querySelector('#' + id), e = m => (q('rde').textContent = m);
  q('rdok').onclick = async ev => { ev.preventDefault();
    const n = x.external ? null : +q('rdp').value, c = q('rdc')?.value || null;
    if (!x.external && !c) return e('צריך לבחור שליח');
    if (!x.external && (!Number.isInteger(n) || n < 1 || n > 999)) return e('צריך מספר חבילות תקין (1–999)');
    q('rdok').disabled = true;
    const { error } = await sb.rpc('shipment_mark_ready', { p_id: x.id, p_courier: c, p_packages: n });
    if (error) { q('rdok').disabled = false; return e(error.message); }
    d.close(); toast(x.external ? 'הוכן במחסן ✅' : `הוכן ✅ הועבר ל${N[c]?.full_name || 'שליח'}`); renderView();
  };
}

// ---------- מוצרים חסרים ----------
const shortState = h => h.status === 'arrived' ? ['הגיע', 'ok'] : h.status === 'cancelled' ? ['בוטל', 'bad'] : !h.expected ? ['בלי תאריך', 'warnc'] : h.expected < todayIL() ? ['היה צפוי ' + dayLabel(h.expected), 'bad'] : ['צפוי ' + dayLabel(h.expected), 'warnc'];
// לשליח (cour): מה לא נמצא בחבילה, כדי שלא יחפש
const shortNote = (L, cour) => L?.length ? `<div class="shipnote"><b>${cour ? '⏳ משלוח חלקי. לא נמצא בחבילה:' : '⏳ מוצר חסר'}</b>${L.map(h => `<span>${esc(h.product)}${cour ? '' : ` <span class="chip ${shortState(h)[1]}">${shortState(h)[0]}</span>${h.followup_id ? ` <a href="#" data-goto="${h.followup_id}">השלמה #${h.followup_id}</a>` : ''}`}</span>`).join('')}${cour ? '<span>יגיע ללקוח במשלוח נפרד.</span>' : ''}</div>` : '';
const openWa = (phone, text) => { const d = (phone || '').replace(/\D/g, ''), n = d.startsWith('0') ? '972' + d.slice(1) : d; location.href = `https://wa.me/${n}?text=${encodeURIComponent(text)}`; };
function tellBox(x, L, map) {
  const told = L.every(h => h.told_at), names = L.map(h => h.product).join(', '), part = L[0].mode === 'partial', dates = L.map(h => h.expected).filter(d => d && d >= todayIL()).sort();
  const text = `שלום${x.customer_name ? ' ' + x.customer_name : ''}, חסר לנו כרגע: ${names}. ${part ? 'שאר ההזמנה יוצאת אליך, והחסר יגיע במשלוח נפרד.' : 'ההזמנה תצא אליך כשהכול יהיה מוכן.'} ${dates.length === L.length ? `אנחנו מצפים לקבל את זה ב${dayLabel(dates.at(-1))}.` : 'נעדכן כשיהיה תאריך.'} פידבק`;
  return `<details class="tellbox" ${told ? '' : 'open'}><summary>${told ? `✓ הלקוח עודכן ע״י ${esc(nameOf(map, L[0].told_by))}` : 'לעדכן את הלקוח'}</summary>
    <label for="stxt">הודעה ללקוח<textarea id="stxt" rows="4">${esc(text)}</textarea></label>${x.phone ? '' : '<p class="muted" style="margin:0">אין טלפון במשלוח. בוואטסאפ בוחרים את איש הקשר.</p>'}
    <button class="btn sun block" id="swa">שליחה בוואטסאפ</button>${told ? '' : '<button class="ghost block" id="stold">הלקוח עודכן</button>'}</details>`;
}
async function shortDialog(x, openReq) {
  const [N, br, { data: O }] = await Promise.all([names(), branches(), sb.from('shipment_shortages').select('product').eq('status', 'open')]);
  const C = Object.entries(N).filter(([, p]) => p.role === 'courier' && p.active), def = br.find(b => b.id === x.branch_id)?.default_courier, due = +x.cash_due || 0, known = [...new Set((O || []).map(h => h.product))].slice(0, 6);
  let mode = null, rows = 1;
  const line = i => `<div class="retrow"><label for="shp${i}">מה חסר? (חובה)<input id="shp${i}" maxlength="120" placeholder="שם מלא וגודל, למשל מזון לכלב 12 ק״ג"></label><label for="shl${i}" class="shl" hidden>כמה הוא עולה בפתק? (₪)<input id="shl${i}" type="number" inputmode="decimal" min="0" step="0.01"></label></div>`;
  const d = openDialog(`<form class="card" method="dialog"><h2>⏳ חסר מוצר</h2><p class="muted" style="margin:0">${esc(x.customer_name || 'משלוח #' + x.id)}</p>
    <div class="list" id="shrows">${line(0)}</div>${known.length ? `<div class="tags"><span class="muted">כבר ברשימה:</span>${known.map(k => `<button type="button" class="ghost" data-known="${esc(k)}">${esc(k)}</button>`).join('')}</div>` : ''}
    <button type="button" class="ghost" id="shmore">+ עוד מוצר חסר</button>
    <label for="shd">מתי הוא צפוי להגיע? (לא חובה)<input id="shd" type="date" min="${todayIL()}"></label>
    <fieldset class="retrow"><legend>מה עושים עם השאר?</legend><div class="pkpair"><button type="button" class="ghost" data-md="wait" aria-pressed="false">לחכות עם הכול</button><button type="button" class="ghost" data-md="partial" aria-pressed="false">לשלוח מה שיש</button></div>
      <div class="list" id="shpart" hidden>${openReq ? '<p class="att bad" style="margin:0">קודם לסמן את הערות החובה במשלוח</p>' : ''}${x.external ? '' : `<label for="shc">🛵 שליח (חובה)<select id="shc"><option value="">— לבחור שליח —</option>${C.map(([id, p]) => `<option value="${id}" ${id === def ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select></label>
      <label for="shk">📦 מספר חבילות שיוצאות עכשיו (חובה)<input id="shk" type="number" inputmode="numeric" min="1" max="999"></label>`}${due ? '<p class="att ok" style="margin:0" id="shsum"></p>' : ''}</div></fieldset>
    <p class="err" id="she"></p><div class="row"><button type="button" class="ghost" data-close>ביטול</button><button class="btn" id="shok">אישור</button></div></form>`);
  const q = id => d.querySelector('#' + id), er = m => (q('she').textContent = m), later = () => [...Array(rows).keys()].reduce((t, i) => t + (+q('shl' + i).value || 0), 0);
  const sync = () => { q('shpart').hidden = mode !== 'partial'; d.querySelectorAll('.shl').forEach(l => l.hidden = !(mode === 'partial' && due)); if (due) { const l = Math.round(later() * 100) / 100; q('shsum').textContent = l > due ? `הסכום גדול מ-₪${due} שרשום לגבייה` : `לגבות עכשיו ₪${Math.round((due - l) * 100) / 100} · עם המוצר החסר ₪${l}`; } };
  d.addEventListener('input', () => { er(''); sync(); });
  const more = () => { q('shrows').insertAdjacentHTML('beforeend', line(rows++)); if (rows >= 20) q('shmore').hidden = true; sync(); };
  q('shmore').onclick = () => { more(); q('shp' + (rows - 1)).focus(); };
  d.querySelectorAll('[data-known]').forEach(b => b.onclick = () => { const V = [...Array(rows).keys()]; if (V.some(i => q('shp' + i).value.trim() === b.dataset.known)) return; let i = V.find(i => !q('shp' + i).value.trim()); if (i == null) { more(); i = rows - 1; } q('shp' + i).value = b.dataset.known; });
  d.querySelectorAll('[data-md]').forEach(b => b.onclick = () => { mode = b.dataset.md; er(''); d.querySelectorAll('[data-md]').forEach(z => { z.classList.toggle('sel', z === b); z.setAttribute('aria-pressed', z === b); }); sync(); });
  q('shok').onclick = async ev => { ev.preventDefault();
    const items = [...Array(rows).keys()].map(i => ({ product: q('shp' + i).value.trim(), later: q('shl' + i).value })).filter(r => r.product);
    if (!items.length || items.some(r => r.product.length < 2)) return er('צריך לכתוב מה חסר');
    if (!mode) return er('צריך לבחור מה עושים עם השאר');
    const part = mode === 'partial', c = part ? q('shc')?.value || null : null, k = part && !x.external ? +q('shk').value : null;
    if (part && openReq) return er('קודם לסמן את הערות החובה במשלוח');
    if (part && due && items.some(r => r.later === '' || +r.later < 0)) return er('צריך לכתוב כמה המוצר החסר עולה בפתק (אפשר 0)');
    if (part && due && later() > due) return er('הסכום של המוצרים החסרים גדול מהסכום לגבייה');
    if (part && !x.external && !c) return er('צריך לבחור שליח');
    if (part && !x.external && (!Number.isInteger(k) || k < 1 || k > 999)) return er('צריך מספר חבילות תקין (1–999)');
    q('shok').disabled = true;
    const { error } = await sb.rpc('shortage_open', { p_ship: x.id, p_items: items.map(r => ({ product: r.product, later: +r.later || 0 })), p_mode: mode, p_expected: q('shd').value || null, p_courier: c, p_packages: k });
    if (error) { q('shok').disabled = false; return er(error.message); }
    d.close(); toast(part ? 'המשלוח החלקי הוכן ✅' : 'המשלוח מחכה למוצר ⏳'); renderView(); };
}
// שינוי יעד – מנהל בלבד, לפני או אחרי "הוכן": סניף או כתובת אחרת
async function destDialog(j, RT) {
  const br = await branches(), due = +j.cash_due || 0, pick = (RT || []).some(r => r.status === 'pending'); let mode = j.to_branch ? 'addr' : 'br';
  const d = openDialog(`<form class="card" method="dialog"><h2>שינוי יעד</h2><p class="muted" style="margin:0">${esc(j.customer_name || 'משלוח #' + j.shipment_id)} · עכשיו: ${esc(jobAddr(j)) || 'בלי כתובת'}</p>
    <div class="retrow"><div class="pkpair"><button type="button" class="ghost" data-md="br">🏪 לסניף</button><button type="button" class="ghost" data-md="addr">כתובת אחרת</button></div>
      <label for="dsb" id="dsbr">לאיזה סניף?<select id="dsb">${br.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select></label>
      <div class="list" id="dsad"><label for="dsc">יישוב (חובה)<input id="dsc" maxlength="100" value="${j.to_branch ? '' : esc(j.city || '')}"></label><label for="dsa">רחוב ומספר<input id="dsa" maxlength="200" value="${j.to_branch ? '' : esc(j.address || '')}"></label></div></div>
    ${due ? `<label for="dsm">💵 כמה השליח גובה במזומן?<input id="dsm" type="number" inputmode="decimal" min="0" max="${due}" step="0.01" value="${due}"></label><p class="muted" style="margin:0">אם הלקוח משלם בסניף, לכתוב 0.</p>` : ''}
    ${pick ? '<p class="att warn" style="margin:0">יש במשלוח הזה גם איסוף מוצר מהלקוח. האיסוף נשאר אצל השליח, וצריך לתאם אותו בנפרד.</p>' : ''}
    <p class="err" id="dsx"></p><div class="row"><button type="button" class="ghost" data-close>ביטול</button><button class="btn" id="dsok">שינוי היעד</button></div></form>`);
  const q = id => d.querySelector('#' + id), er = m => (q('dsx').textContent = m);
  const paint = () => { d.querySelectorAll('[data-md]').forEach(b => { const on = b.dataset.md === mode; b.classList.toggle('sel', on); b.setAttribute('aria-pressed', on); }); q('dsbr').hidden = mode !== 'br'; q('dsad').hidden = mode !== 'addr'; };
  d.querySelectorAll('[data-md]').forEach(b => b.onclick = () => { mode = b.dataset.md; er(''); paint(); }); paint();
  d.addEventListener('input', () => er(''));
  q('dsok').onclick = async e => { e.preventDefault(); const cash = due ? parseFloat(q('dsm').value) : null;
    if (mode === 'addr' && !q('dsc').value.trim()) return er('צריך לכתוב יישוב');
    if (due && !(cash >= 0 && cash <= due)) return er(`הסכום צריך להיות בין 0 ל-${due}`);
    q('dsok').disabled = true;
    const { error } = await sb.rpc('shipment_destination', { p_ship: j.shipment_id, p_branch: mode === 'br' ? +q('dsb').value : null, p_address: mode === 'addr' ? q('dsa').value.trim() : null, p_city: mode === 'addr' ? q('dsc').value.trim() : null, p_cash: cash });
    if (error) { q('dsok').disabled = false; return er(navigator.onLine ? error.message : 'אין אינטרנט, לא נשמר'); }
    d.close(); toast('היעד השתנה ✓'); renderView(); };
}
// דחייה אחרי "הוכן" – מנהל בלבד
function postponeDialog(j) {
  let mode = 'date', rows = 1;
  const back = j.status === 'cancelled', line = i => `<label for="ppp${i}">מה חסר? (חובה)<input id="ppp${i}" maxlength="120" placeholder="שם מלא וגודל, למשל מזון לכלב 12 ק״ג"></label>`;
  const d = openDialog(`<form class="card" method="dialog"><h2>${back ? 'החזרת המשלוח לשליח' : 'דחיית המשלוח'}</h2><p class="muted" style="margin:0">${esc(j.customer_name || 'משלוח #' + j.shipment_id)}${j.delivery_date ? ' · אספקה ' + dayLabel(j.delivery_date) : ''}</p>
    <div class="retrow"><div class="pkpair"><button type="button" class="ghost sel" data-md="date" aria-pressed="true">${back ? 'קביעת יום' : 'ליום אחר'}</button><button type="button" class="ghost" data-md="short" aria-pressed="false">חסר מוצר</button></div>
      <label for="ppd" id="ppdate">📅 יום אספקה חדש<input id="ppd" type="date" min="${todayIL()}" value="${nextWorkDay()}"></label>
      <div class="list" id="ppshort" hidden><div class="list" id="pprows">${line(0)}</div><button type="button" class="ghost" id="ppmore">+ עוד מוצר חסר</button><label for="ppe">מתי הוא צפוי להגיע? (לא חובה)<input id="ppe" type="date" min="${todayIL()}"></label>
        <p class="muted" style="margin:0">המשלוח ירד מהרשימה של השליח, ויחזור כשתסמנו שהמוצר הגיע.</p></div></div>
    <label for="ppr">סיבה (חובה)<input id="ppr" maxlength="200"></label><p class="err" id="ppx"></p><div class="row"><button type="button" class="ghost" data-close>ביטול</button><button class="btn" id="ppok">אישור</button></div></form>`);
  const q = id => d.querySelector('#' + id), er = m => (q('ppx').textContent = m);
  d.addEventListener('input', () => er(''));
  q('ppmore').onclick = () => { q('pprows').insertAdjacentHTML('beforeend', line(rows++)); if (rows >= 20) q('ppmore').hidden = true; q('ppp' + (rows - 1)).focus(); };
  d.querySelectorAll('[data-md]').forEach(b => b.onclick = () => { mode = b.dataset.md; er(''); d.querySelectorAll('[data-md]').forEach(z => { z.classList.toggle('sel', z === b); z.setAttribute('aria-pressed', z === b); }); q('ppdate').hidden = mode !== 'date'; q('ppshort').hidden = mode !== 'short'; if (mode === 'short' && !q('ppr').value) q('ppr').value = 'המוצר לא במחסן'; });
  q('ppok').onclick = async ev => { ev.preventDefault();
    const P = [...Array(rows).keys()].map(i => q('ppp' + i).value.trim()).filter(Boolean), sh = mode === 'short';
    if (sh && (!P.length || P.some(v => v.length < 2))) return er('צריך לכתוב מה חסר');
    if (!sh && !q('ppd').value) return er('צריך לבחור יום אספקה');
    if (!q('ppr').value.trim()) return er('צריך לכתוב סיבה');
    q('ppok').disabled = true;
    const { error } = await sb.rpc('delivery_postpone', { p_job: j.id, p_reason: q('ppr').value.trim(), p_date: sh ? null : q('ppd').value, p_products: sh ? P : null, p_expected: sh ? q('ppe').value || null : null });
    if (error) { q('ppok').disabled = false; return er(error.message); }
    d.close(); toast(sh ? 'המשלוח מחכה למוצר ⏳' : `נקבע ל${dayLabel(q('ppd').value)}`); renderView(); };
}
function arrivedDialog(L) {
  const P = [...new Set(L.map(h => h.product))].join(', ');
  const d = openDialog(`<form class="card" method="dialog"><h2>המוצר הגיע</h2><p style="margin:0"><b>${esc(P)}</b></p><p class="muted" style="margin:0">למי להכין עכשיו? לסמן רק את מי שיש מספיק בשבילו.</p>
    <div class="list">${L.map(h => `<label class="ckrow"><input type="checkbox" value="${h.id}" checked><span><b>${esc(h.s?.customer_name || 'משלוח #' + h.shipment_id)}</b> #${h.shipment_id}${new Set(L.map(z => z.product)).size > 1 ? ' · ' + esc(h.product) : ''}${h.mode === 'partial' ? ' · השלמה' : ''}</span></label>`).join('')}
      ${[...new Set(L.filter(h => h.mode === 'job').map(h => h.shipment_id))].map(id => `<label for="apk${id}">📦 כמה חבילות יוצאות ל${esc(L.find(h => h.shipment_id === id).s?.customer_name || '#' + id)}? (כולל המוצר שהגיע)<input id="apk${id}" data-apk="${id}" type="number" inputmode="numeric" min="1" max="999"></label>`).join('')}</div>
    <label for="ard">📅 יום אספקה<input id="ard" type="date" min="${todayIL()}" value="${nextWorkDay()}" required></label>
    <p class="err" id="are"></p><div class="row"><button type="button" class="ghost" data-close>ביטול</button><button class="btn" id="arok">${L.every(h => h.mode === 'job') ? 'החזרה לשליח' : 'אישור'}</button></div></form>`);
  const q = id => d.querySelector('#' + id);
  d.addEventListener('input', () => (q('are').textContent = ''));
  q('arok').onclick = async ev => { ev.preventDefault(); const ids = [...d.querySelectorAll('input:checked')].map(i => +i.value);
    if (!ids.length) return (q('are').textContent = 'צריך לסמן לפחות לקוח אחד'); if (!q('ard').value) return (q('are').textContent = 'צריך לבחור יום אספקה');
    const pk = {}; for (const i of d.querySelectorAll('[data-apk]')) { if (!L.some(h => ids.includes(h.id) && h.mode === 'job' && h.shipment_id === +i.dataset.apk)) continue; const n = +i.value; if (!Number.isInteger(n) || n < 1 || n > 999) return (q('are').textContent = 'צריך מספר חבילות תקין (1–999)'); pk[i.dataset.apk] = n; }
    q('arok').disabled = true; const { data, error } = await sb.rpc('shortage_arrived', { p_ids: ids, p_date: q('ard').value, ...(Object.keys(pk).length ? { p_packages: pk } : {}) });
    if (error) { q('arok').disabled = false; return (q('are').textContent = error.message); }
    d.close(); toast(!data ? 'נרשם. המשלוח עוד מחכה למוצר אחר' : data === 1 ? 'נקבע יום אספקה למשלוח אחד' : `נקבע יום אספקה ל-${data} משלוחים`); renderView(); };
}
function shortDateDialog(L) {
  const d = openDialog(`<form class="card" method="dialog"><h2>מתי המוצר צפוי?</h2><p style="margin:0"><b>${esc(L[0].product)}</b></p><label for="sdd">תאריך<input id="sdd" type="date" min="${todayIL()}" value="${L[0].expected >= todayIL() ? L[0].expected : ''}"></label><p class="muted" style="margin:0">אם לא יודעים, משאירים ריק.</p>
    <p class="err" id="sde"></p><div class="row"><button type="button" class="ghost" data-close>ביטול</button><button class="btn" id="sdok">שמירה</button></div></form>`);
  d.querySelector('#sdok').onclick = async ev => { ev.preventDefault(); const { error } = await sb.rpc('shortage_date', { p_ids: L.map(h => h.id), p_date: d.querySelector('#sdd').value || null });
    if (error) return (d.querySelector('#sde').textContent = error.message); d.close(); toast('התאריך עודכן'); renderView(); };
}
function shortCancelDialog(h) {
  const due = +h.s?.cash_due || 0, w = h.mode !== 'partial';
  const d = openDialog(`<form class="card" method="dialog"><h2>הלקוח ויתר על המוצר</h2><p style="margin:0"><b>${esc(h.product)}</b> · ${esc(h.s?.customer_name || '#' + h.shipment_id)}</p>
    <label for="scr">סיבה (חובה)<input id="scr" maxlength="200"></label>${w ? `<label for="scd">📅 יום אספקה לשאר ההזמנה<input id="scd" type="date" min="${todayIL()}" value="${nextWorkDay()}"></label>${due ? `<label for="scc">💵 כמה לגבות בלי המוצר? (רשום ₪${due})<input id="scc" type="number" inputmode="decimal" min="0" max="${due}" step="0.01"></label>` : ''}` : ''}
    <p class="muted" style="margin:0">זיכוי או תיקון חשבונית עושים בקופה.</p><p class="err" id="sce"></p><div class="row"><button type="button" class="ghost" data-close>חזרה</button><button class="btn" id="scok">ביטול המוצר</button></div></form>`);
  const q = id => d.querySelector('#' + id), er = m => (q('sce').textContent = m);
  q('scok').onclick = async ev => { ev.preventDefault(); if (!q('scr').value.trim()) return er('צריך לכתוב סיבה'); if (q('scc') && q('scc').value === '') return er('צריך לכתוב כמה לגבות בלי המוצר');
    const { error } = await sb.rpc('shortage_cancel', { p_id: h.id, p_reason: q('scr').value.trim(), p_date: q('scd')?.value || null, p_cash: q('scc') ? +q('scc').value : null });
    if (error) return er(error.message); d.close(); toast('המוצר בוטל'); renderView(); };
}
async function viewShort(view) {
  const { data, error } = await sb.from('shipment_shortages').select('*, s:shipments!shipment_shortages_shipment_id_fkey(customer_name, phone, cash_due, branch_id)').eq('status', 'open').order('id');
  if (currentRoute() !== 'short') return;
  const G = new Map(); for (const h of data || []) { const k = h.product.replace(/["'׳״\s.-]/g, '').toLowerCase(); G.has(k) ? G.get(k).push(h) : G.set(k, [h]); }
  const first = L => L.map(h => h.expected || '9999').sort()[0], groups = [...G.values()].sort((a, b) => first(a).localeCompare(first(b)));
  view.innerHTML = `<section class="card"><div class="row"><button class="ghost" id="stback">→ משלוחים</button></div><h2>⏳ מוצרים חסרים</h2><p class="muted" style="margin:0">לקוחות שמחכים למוצר שלא היה במחסן.</p></section>
    ${error ? '<section class="card"><p class="err">הרשימה לא נטענה. נסו שוב.</p></section>' : groups.map((L, i) => { const m = L.find(h => (h.expected || '9999') === first(L)), [t, c] = shortState(m);
      return `<section class="card"><div class="row"><h3 style="margin:0">${esc(L[0].product)}</h3><span class="chip ${c}">${t}</span></div><p class="muted" style="margin:0">${L.length === 1 ? 'לקוח אחד מחכה' : L.length + ' לקוחות מחכים'}</p>
        <div class="list">${L.map(h => `<div class="shortrow"><button class="ghost" data-ship="${h.shipment_id}"><b>${esc(h.s?.customer_name || 'משלוח')}</b> #${h.shipment_id}${h.mode === 'partial' ? ' · השאר נשלח' : h.mode === 'job' ? ' · כבר הוכן' : ''}<span class="chip ${h.told_at ? 'ok' : 'bad'}">${h.told_at ? 'עודכן' : 'לעדכן לקוח'}</span></button>${me.role === 'manager' ? `<button class="ghost danger" data-canc="${h.id}">הלקוח ויתר</button>` : ''}</div>`).join('')}</div>
        ${isWh() ? `<div class="pkpair"><button class="btn" data-arr="${i}">הגיע</button><button class="ghost" data-date="${i}">${m.expected ? 'שינוי תאריך' : 'קביעת תאריך'}</button></div>` : ''}</section>`; }).join('') || '<section class="card"><p class="att ok" style="margin:0">✓ אין מוצרים חסרים</p></section>'}`;
  view.querySelector('#stback').onclick = () => goTo('ship');
  view.querySelectorAll('[data-ship]').forEach(b => b.onclick = () => openShip(+b.dataset.ship));
  view.querySelectorAll('[data-arr]').forEach(b => b.onclick = () => arrivedDialog(groups[b.dataset.arr]));
  view.querySelectorAll('[data-date]').forEach(b => b.onclick = () => shortDateDialog(groups[b.dataset.date]));
  view.querySelectorAll('[data-canc]').forEach(b => b.onclick = () => shortCancelDialog(data.find(h => h.id == b.dataset.canc)));
}

async function ocrKeyCard(view) {
  const { data: has } = await sb.rpc('ocr_key_kind'); if (!view.isConnected) return;
  const sec = document.createElement('section'); sec.className = 'card';
  sec.innerHTML = `<h3>🔍 קריאת פתקים חכמה</h3><p class="muted" style="margin:0">${has === 'claude' ? '✓ פעיל – הפתקים נקראים ב-Claude (Anthropic, בתשלום לפי שימוש).' : has ? '✓ פעיל – הפתקים נקראים במודל של Google.' : 'לא פעיל – הפתקים נקראים בקורא הבסיסי בטלפון.'}</p>
    <label for="okey">מפתח API – Claude (console.anthropic.com, מתחיל ב-sk-ant-) או Gemini<input id="okey" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" dir="ltr" placeholder="${has ? 'שמור – להחלפה הדביקו מפתח חדש' : 'sk-ant-…'}"></label>
    <div class="row"><button class="btn" id="okeys">שמירה</button>${has ? '<button class="ghost danger" id="okeyd">הסרה</button>' : ''}</div>`;
  view.append(sec);
  const save = async v => { const { error } = await sb.rpc('set_ocr_key', { p_key: v }); toast(error ? error.message : 'נשמר ✓'); if (!error) renderView(); };
  sec.querySelector('#okeys').onclick = () => { const v = sec.querySelector('#okey').value.trim(); if (!v) return toast('השדה ריק – הדביקו את המפתח (לחיצה ארוכה ← הדבק)'); toast('שומר…'); save(v); };
  const d = sec.querySelector('#okeyd'); if (d) d.onclick = () => save('');
}
