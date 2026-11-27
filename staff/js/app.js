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
let loginNotice = ''; // הודעה שתוצג במסך הכניסה אחרי התנתקות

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
const COMING = { schedule: 4, shifts: 4, reports: 5 };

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
  if (!session) { me = null; sb.removeAllChannels(); const m = loginNotice; loginNotice = ''; return renderLogin(m); }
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
  updateBadge();
  renderView();
}

function renderView() {
  const route = currentRoute();
  const view = document.getElementById('view');
  clearInterval(clockTimer);
  if (route === 'home') return viewHome(view);
  if (route === 'employees') return viewEmployees(view);
  if (route === 'tasks') return me.role === 'manager' ? viewManagerTasks(view) : viewMyTasks(view);
  if (route === 'report') return viewReport(view);
  if (route === 'messages') return viewMessages(view);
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
};

async function viewHome(view) {
  view.innerHTML = '<section class="card clock" id="clock"><p class="muted">טוען…</p></section>' + installCard() + (me.role === 'manager'
    ? `<section class="card"><div class="row"><h2>פעילות אחרונה</h2><a class="chip brand" href="#employees">ניהול עובדים</a></div><div id="feed" class="muted">טוען…</div></section>`
    : `<section class="card" id="mytasks"><h2>המשימות שלי היום</h2><p class="muted">טוען…</p></section>`);
  const ib = document.getElementById('install');
  if (ib) ib.onclick = async () => {
    if (!installEvent) return toast('פתחו את תפריט הדפדפן ובחרו "התקנת אפליקציה"');
    installEvent.prompt(); installEvent = null;
  };
  renderClock(document.getElementById('clock'));
  if (me.role !== 'manager') return renderTodayTasks(document.getElementById('mytasks'));
  await managerSummary(view);
  await managerLive(view);
  const { data } = await sb.from('activity_log').select('action, created_at, details, actor:profiles(full_name)')
    .order('created_at', { ascending: false }).limit(10);
  const feed = document.getElementById('feed');
  if (!feed) return;
  feed.innerHTML = data?.length
    ? data.map(a => `<div class="row" style="justify-content:flex-start"><span class="chip brand">${fmtTime(a.created_at)}</span>
        <span>${actorLine(a)}</span></div>`).join('')
    : 'עדיין אין פעילות. התחילו בהוספת עובדים.';
}
const actorLine = a => `${esc(a.actor?.full_name || '—')} ${ACTIONS[a.action] || esc(a.action)}${a.details?.full_name || a.details?.title ? ': ' + esc(a.details.full_name || a.details.title) : ''}${a.details?.minutes ? ` (${fmtDur(a.details.minutes)})` : ''}${a.details?.photo ? ' 📷' : ''}`;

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
      if (!isNew && p.id === me.id && body.password) {
        loginNotice = 'הסיסמה הוחלפה. התחברו עם הסיסמה החדשה.';
        return sb.auth.signOut();
      }
      toast(isNew ? `${body.full_name} נוסף/ה. שם משתמש: ${body.username}` : 'הפרטים נשמרו');
      done();
    } catch (err) {
      d.querySelector('#eerr').textContent = err.message;
      btn.disabled = false;
    }
  };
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
async function uploadPhoto(file) {
  const blob = await compressImage(file);
  const path = `${me.id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;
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
  } catch { box.innerHTML = '<p class="err">לא הצלחנו לטעון את המשימות</p>'; }
}

function viewMyTasks(view) {
  view.innerHTML = '<section class="card" id="mytasks"><p class="muted">טוען…</p></section>';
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
    ${me.role === 'manager' ? '<button class="ghost danger" id="tdel" type="button">מחיקת המשימה</button>' : ''}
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
      <div class="list" id="tlist"><p class="muted">טוען…</p></div></section>
    <section class="card"><h2>משימות חוזרות</h2><div class="list" id="tpl"><p class="muted">טוען…</p></div></section>`;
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

async function managerSummary(view) {
  const [tasks, reps, map] = await Promise.all([
    fetchTasks(todayIL()).catch(() => []),
    sb.from('reports').select('*').eq('status', 'open').order('created_at', { ascending: false }).limit(20).then(r => r.data || []),
    names(),
  ]);
  const done = tasks.filter(t => t.status === 'done').length;
  const pct = tasks.length ? Math.round(done / tasks.length * 100) : 0;
  const urls = await photoUrls(reps.map(r => r.photo_path));
  view.insertAdjacentHTML('afterbegin', `
    <section class="kpis">
      <a class="kpi" href="#tasks"><b>${pct}%</b><span>ביצוע משימות היום (${done}/${tasks.length})</span></a>
      <a class="kpi" href="#tasks"><b class="${tasks.some(isLate) ? 't-bad' : ''}">${tasks.filter(isLate).length}</b><span>משימות באיחור</span></a>
      <div class="kpi"><b class="${reps.length ? 't-warn' : ''}">${reps.length}</b><span>דיווחים פתוחים</span></div>
    </section>
    <section class="card"><h2>דיווחים פתוחים</h2><div class="list" id="openreps">${reps.length ? reps.map(r => reportRow(r, map, urls, true)).join('') : '<p class="muted">אין דיווחים פתוחים</p>'}</div></section>`);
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
      <label for="rtitle">מה קרה / איזה מוצר?<input id="rtitle" required placeholder="למשל: חול לחתולים 10 ק״ג"></label>
      <label for="rqty">כמות (לא חובה)<input id="rqty" placeholder="למשל: 3 שקים"></label>
      <label for="rdet">פירוט (לא חובה)<textarea id="rdet" rows="2"></textarea></label>
      ${photoField('rphoto', 'תמונה (לא חובה)')}
      <p class="err" id="rerr"></p>
      <button class="btn sun block" id="rsave">שליחת הדיווח</button>
    </form>
    <section class="card"><h2>הדיווחים האחרונים שלי</h2><div class="list" id="myreps"><p class="muted">טוען…</p></div></section>`;
  bindPreview(view, 'rphoto');
  document.getElementById('rf').onsubmit = async e => {
    e.preventDefault();
    const q = id => document.getElementById(id), btn = q('rsave');
    btn.disabled = true; q('rerr').textContent = '';
    try {
      const file = q('rphoto').files[0];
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
    box.querySelector('#clockbtn').onclick = async e => {
      e.target.disabled = true;
      const { error } = open
        ? await sb.from('attendance').update({ clock_out: new Date().toISOString() }).eq('id', open.id)
        : await sb.from('attendance').insert({ user_id: me.id });
      if (error) { e.target.disabled = false; return toast('הפעולה נכשלה. נסו שוב.'); }
      toast(open ? `יציאה נרשמה. משמרת של ${fmtDur(minsSince(open.clock_in))}` : 'כניסה למשמרת נרשמה. משמרת טובה! 🐾');
      renderClock(box);
    };
  };
  paint();
  clearInterval(clockTimer);
  if (open) clockTimer = setInterval(() => document.body.contains(box) ? paint() : clearInterval(clockTimer), 60000);
}

// ---------- לוח בקרה: מי במשמרת, פעולות מהירות והודעות ----------
async function managerLive(view) {
  const [{ data: onShift }, { data: msgs }, map] = await Promise.all([
    sb.from('attendance').select('user_id, clock_in').is('clock_out', null).order('clock_in'),
    sb.from('messages').select('*').order('created_at', { ascending: false }).limit(5),
    names(),
  ]);
  const anchor = view.querySelector('.kpis');
  if (!anchor) return;
  anchor.insertAdjacentHTML('afterend', `
    <div class="actions"><button class="btn sun" id="qtask">+ משימה לעובד</button><button class="btn" id="qmsg">✉️ הודעה לעובדים</button></div>
    <section class="card"><div class="row"><h2>במשמרת עכשיו</h2><span class="chip ${onShift?.length ? 'ok' : 'brand'}">${onShift?.length || 0}</span></div>
      <div class="list">${onShift?.length ? onShift.map(a => `<div class="item" style="cursor:default">
        <span class="avatar">${esc(initials(nameOf(map, a.user_id)))}</span>
        <span class="who"><b>${esc(nameOf(map, a.user_id))}</b><span>מ-${hm(a.clock_in)} · ${fmtDur(minsSince(a.clock_in))}</span></span>
        <span class="chip ok">במשמרת</span></div>`).join('') : '<p class="muted">אף אחד לא במשמרת כרגע</p>'}</div></section>
    <section class="card"><h2>הודעות אחרונות שנשלחו</h2><div class="list">${msgs?.length ? msgs.map(m => msgRow(m, map)).join('') : '<p class="muted">עדיין לא נשלחו הודעות</p>'}</div></section>`);
  view.querySelector('#qtask').onclick = async () => newTaskDialog(await names(), await shiftTypes(), renderView);
  view.querySelector('#qmsg').onclick = () => messageDialog(map);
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
  const a = document.querySelector('.nav a[href="#messages"]');
  if (!a) return;
  a.querySelector('.badge')?.remove();
  if (count && currentRoute() !== 'messages') a.insertAdjacentHTML('beforeend', `<b class="badge">${count}</b>`);
}
async function viewMessages(view) {
  view.innerHTML = '<section class="card"><h2>הודעות מהמנהל</h2><div class="list" id="msgs"><p class="muted">טוען…</p></div></section>';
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
  ['tasks', 'reports', 'attendance', 'messages', 'activity_log'].forEach(table =>
    ch.on('postgres_changes', { event: '*', schema: 'public', table }, p => onLive(table, p)));
  ch.subscribe();
}
function onLive(table, { eventType, new: row }) {
  if (eventType === 'INSERT') {
    if (me.role !== 'manager' && table === 'messages') toast('💬 הודעה חדשה מהמנהל');
    if (me.role !== 'manager' && table === 'tasks' && !row.template_id) toast('✅ משימה חדשה: ' + row.title);
    if (me.role === 'manager' && table === 'activity_log' && row.actor_id !== me.id) {
      names().then(map => toast(actorLine({ ...row, actor: map[row.actor_id] }).replace(/<[^>]+>/g, '')));
    }
  }
  if (table === 'messages') updateBadge();
  // רענון המסך הפתוח (לא באמצע מילוי טופס)
  clearTimeout(liveTimer);
  liveTimer = setTimeout(() => {
    if (document.querySelector('dialog[open]') || document.activeElement?.matches('input, textarea, select')) return;
    if (['home', 'tasks', 'messages'].includes(currentRoute())) { const y = scrollY; renderView(); requestAnimationFrame(() => scrollTo(0, y)); }
  }, 700);
}
