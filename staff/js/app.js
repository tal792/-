import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';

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

// ---------- התקנה למסך הבית ----------
let installEvent = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; });
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);

if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
  $app.innerHTML = `<div class="login"><div class="card"><h1>כמעט מוכן</h1>
    <p class="muted">חסרים פרטי החיבור ל-Supabase בקובץ <b>staff/config.js</b>. ההוראות נמצאות ב-staff/README.md.</p></div></div>`;
  throw new Error('missing config');
}

const sb = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
let me = null;

// ---------- ניתוב ----------
const ROUTES = {
  manager: [
    ['home', '📊', 'לוח בקרה'], ['schedule', '🗓️', 'סידור'], ['tasks', '✅', 'משימות'],
    ['employees', '👥', 'עובדים'], ['reports', '📈', 'דוחות'],
  ],
  employee: [
    ['home', '🏠', 'בית'], ['tasks', '✅', 'משימות'], ['shifts', '🗓️', 'משמרות'],
    ['report', '📣', 'דיווח'], ['messages', '💬', 'הודעות'],
  ],
};
const COMING = { schedule: 4, shifts: 4, tasks: 2, report: 2, reports: 5, messages: 3 };

function currentRoute() {
  const r = location.hash.slice(1);
  return ROUTES[me.role].some(([k]) => k === r) ? r : 'home';
}

addEventListener('hashchange', () => me && renderShell());

sb.auth.onAuthStateChange((event, session) => {
  // לא מריצים קריאות Supabase בתוך הקולבק עצמו
  setTimeout(() => onSession(session), 0);
});

async function onSession(session) {
  if (!session) { me = null; return renderLogin(); }
  if (me?.id === session.user.id) return;
  const { data, error } = await sb.from('profiles').select('*').eq('id', session.user.id).single();
  if (error || !data) { await sb.auth.signOut(); return renderLogin('לא נמצא פרופיל עובד למשתמש הזה. פנו למנהל.'); }
  if (!data.active) { await sb.auth.signOut(); return renderLogin('החשבון הושבת. פנו למנהל.'); }
  me = data;
  renderShell();
}

// ---------- כניסה ----------
function renderLogin(msg = '') {
  document.body.classList.remove('has-nav');
  $app.innerHTML = `<div class="login"><div class="card">
    <img class="logo" src="icon-192.png" alt="">
    <h1>פידבק – ממלכת החיות</h1>
    <p class="muted">כניסה לעובדים ולמנהל</p>
    <form id="loginForm">
      <label for="u">שם משתמש<input id="u" dir="ltr" autocomplete="username" autocapitalize="none" required></label>
      <label for="p">סיסמה<input id="p" type="password" dir="ltr" autocomplete="current-password" required></label>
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
      <button class="ghost" id="logout">יציאה</button>
    </header>
    <main id="view"></main>
    <nav class="nav">${ROUTES[me.role].map(([k, i, t]) =>
      `<a href="#${k}" class="${k === route ? 'on' : ''}" ${k === route ? 'aria-current="page"' : ''}><span>${i}</span>${t}</a>`).join('')}</nav>`;
  document.getElementById('logout').onclick = () => sb.auth.signOut();
  const view = document.getElementById('view');
  if (route === 'home') return viewHome(view);
  if (route === 'employees') return viewEmployees(view);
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

const ACTIONS = { 'employee.created': 'הוסיף עובד', 'employee.updated': 'עדכן פרטי עובד' };

async function viewHome(view) {
  view.innerHTML = installCard() + (me.role === 'manager'
    ? `<section class="card"><div class="row"><h2>פעילות אחרונה</h2><a class="chip brand" href="#employees">ניהול עובדים</a></div><div id="feed" class="muted">טוען…</div></section>`
    : `<section class="card"><h2>ברוכים הבאים</h2><p class="muted" style="margin:0">כאן יופיעו המשמרת, המשימות וההודעות שלך. המסכים נבנים בשלבים הבאים.</p></section>`);
  const ib = document.getElementById('install');
  if (ib) ib.onclick = async () => {
    if (!installEvent) return toast('פתחו את תפריט הדפדפן ובחרו "התקנת אפליקציה"');
    installEvent.prompt(); installEvent = null;
  };
  if (me.role !== 'manager') return;
  const { data } = await sb.from('activity_log').select('action, created_at, details, actor:profiles(full_name)')
    .order('created_at', { ascending: false }).limit(10);
  const feed = document.getElementById('feed');
  if (!feed) return;
  feed.innerHTML = data?.length
    ? data.map(a => `<div class="row" style="justify-content:flex-start"><span class="chip brand">${fmtTime(a.created_at)}</span>
        <span>${esc(a.actor?.full_name || '—')} ${ACTIONS[a.action] || esc(a.action)}${a.details?.full_name ? ': ' + esc(a.details.full_name) : ''}</span></div>`).join('')
    : 'עדיין אין פעילות. התחילו בהוספת עובדים.';
}

// ---------- ניהול עובדים (מנהל) ----------
async function callAdmin(body) {
  const { data, error } = await sb.functions.invoke('admin-users', { body });
  if (error) {
    let msg = 'הפעולה נכשלה. בדקו את החיבור ונסו שוב.';
    try { msg = (await error.context.json()).error || msg; } catch {}
    throw new Error(msg);
  }
  return data;
}

async function viewEmployees(view) {
  view.innerHTML = `<section class="card"><div class="row"><h2>עובדים</h2><button class="btn sun" id="add">+ עובד חדש</button></div>
    <div class="list" id="list"><p class="muted">טוען…</p></div></section>`;
  document.getElementById('add').onclick = () => employeeDialog(null, () => viewEmployees(view));
  const { data, error } = await sb.from('profiles').select('*').order('active', { ascending: false }).order('full_name');
  const list = document.getElementById('list');
  if (error) return (list.innerHTML = `<p class="err">לא הצלחנו לטעון את העובדים</p>`);
  list.innerHTML = data.map(p => `<button class="item" data-id="${p.id}">
      <span class="avatar">${esc(initials(p.full_name))}</span>
      <span class="who"><b>${esc(p.full_name)}</b><span dir="ltr">${esc(p.username || '')}${p.phone ? ' · ' + esc(p.phone) : ''}</span></span>
      ${p.role === 'manager' ? '<span class="chip brand">מנהל</span>' : ''}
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
        <option value="manager" ${p?.role === 'manager' ? 'selected' : ''}>מנהל</option></select></label>
    </div>
    ${isNew ? '' : `<label class="check" for="eactive"><input type="checkbox" id="eactive" ${p.active ? 'checked' : ''}> חשבון פעיל</label>`}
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
      close();
      toast(isNew ? `${body.full_name} נוסף/ה. שם משתמש: ${body.username}` : 'הפרטים נשמרו');
      done();
    } catch (err) {
      d.querySelector('#eerr').textContent = err.message;
      btn.disabled = false;
    }
  };
}
