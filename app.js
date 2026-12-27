'use strict';
// The publishable key is meant to be public. Row level security in the database decides who sees what.
// Read the address before the sign-in library clears it.
let recovering = location.hash.includes('type=recovery');
const linkError = new URLSearchParams(location.hash.slice(1)).get('error_description');
const db = withOffline(window.supabase.createClient('https://atlguqzaewavwgsmopxf.supabase.co', 'sb_publishable_7R-0jRhDntY_IqBk9QquzQ_IAd12I6M'));

const $app = document.getElementById('app');
const state = { user: null, me: null, members: [], spaces: [], items: [], view: 'Today', filter: 'all', list: null, day: null, month: null, showDone: false, draft: '', type: '', who: '', billMonth: null, moneyView: false, moneyAll: false, recipes: [], chores: [], spending: [], budgets: [], bill_paid: [], settlements: [], paydays: [], goals: [], households: [], mealWeek: 0, mealType: 'Quick', favorites: [], meals: [], prices: [], packing: [], gift_ideas: [] };

// ---------- small helpers ----------
function h(tag, props, ...kids) {
  const el = tag === 'svg' || tag === 'circle' ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? 'true' : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
  return el;
}
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => iso(new Date());
const fromIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const niceDay = (s, opts) => fromIso(s).toLocaleDateString(undefined, opts || { month: 'short', day: 'numeric' });
const niceTime = (t) => { const [hh, mm] = t.split(':').map(Number); return new Date(2000, 0, 1, hh, mm).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); };

function toast(text) {
  document.querySelector('.toast')?.remove();
  const el = h('div', { class: 'toast', role: 'status' }, text);
  document.body.append(el);
  setTimeout(() => el.remove(), 3500);
}
async function run(query) {
  const { data, error } = await query;
  if (error) { toast(error.message); throw error; }
  return data;
}

// ---------- repeating dates ----------
// Types with an icon are events: shown on their day, never checked off. Bills are still tasks.
const KINDS = {
  birthday: { label: 'Birthday', plural: 'Birthdays', icon: '🎂' },
  anniversary: { label: 'Anniversary', plural: 'Anniversaries', icon: '♥' },
  vacation: { label: 'Vacation', plural: 'Vacations', icon: '🌴' },
  holiday: { label: 'Holiday', plural: 'Holidays', icon: '🎉' },
  appointment: { label: 'Appointment', plural: 'Appointments', icon: '📍' },
  bill: { label: 'Bill', plural: 'Bills' },
};
// An event covers its repeat dates, or every day from its start to its end.
const onDay = (i, day) => i.repeat ? occursOn(i, day) : day >= i.due_date && day <= (i.end_date || i.due_date);
const REPEATS = { daily: 'Daily', weekly: 'Weekly', biweekly: 'Every 2 weeks', monthly: 'Monthly', yearly: 'Yearly' };
// Count from the original date, so the 31st stays the 31st after a short month.
function nthDate(anchor, rep, n) {
  const d = fromIso(anchor);
  const days = { daily: 1, weekly: 7, biweekly: 14 }[rep];
  if (days) { d.setDate(d.getDate() + n * days); return iso(d); }
  const target = new Date(d.getFullYear(), d.getMonth() + n * (rep === 'monthly' ? 1 : 12), 1);
  target.setDate(Math.min(d.getDate(), new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()));
  return iso(target);
}
function occursOn(item, day) {
  const anchor = item.repeat_anchor || item.due_date;
  if (!item.repeat || day < anchor) return false;
  const a = fromIso(anchor), b = fromIso(day);
  if (item.repeat === 'daily') return true;
  if (item.repeat === 'weekly') return Math.round((b - a) / 864e5) % 7 === 0;
  if (item.repeat === 'biweekly') return Math.round((b - a) / 864e5) % 14 === 0;
  const n = item.repeat === 'monthly' ? (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth() : b.getFullYear() - a.getFullYear();
  return nthDate(anchor, item.repeat, n) === day;
}
function nextAfter(item, day) {
  const d = fromIso(item.repeat_anchor > day ? item.repeat_anchor : day);
  if (item.repeat_anchor > day) d.setDate(d.getDate() - 1);
  for (let i = 0; i < 800; i++) {
    d.setDate(d.getDate() + 1);
    if (occursOn(item, iso(d))) return iso(d);
  }
  return null;
}

// ---------- US holidays (worked out here, so they are right every year) ----------
function usHolidays(year) {
  const on = (m, d) => iso(new Date(year, m - 1, d));
  const nth = (m, weekday, n) => on(m, 1 + (weekday - new Date(year, m - 1, 1).getDay() + 7) % 7 + 7 * (n - 1));
  const lastMonday = (m) => { const d = new Date(year, m, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return iso(d); };
  const easter = () => { // Gregorian computus
    const a = year % 19, b = Math.floor(year / 100), c = year % 100;
    const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
    const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7;
    const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
    return on(Math.floor(n / 31), n % 31 + 1);
  };
  return [
    [on(1, 1), "New Year's Day"], [nth(1, 1, 3), 'Martin Luther King Jr. Day'], [on(2, 14), "Valentine's Day"],
    [nth(2, 1, 3), "Presidents' Day"], [on(3, 17), "St. Patrick's Day"], [easter(), 'Easter'],
    [nth(5, 0, 2), "Mother's Day"], [lastMonday(5), 'Memorial Day'], [on(6, 19), 'Juneteenth'],
    [nth(6, 0, 3), "Father's Day"], [on(7, 4), 'Independence Day'], [nth(9, 1, 1), 'Labor Day'],
    [nth(10, 1, 2), "Columbus / Indigenous Peoples' Day"], [on(10, 31), 'Halloween'], [on(11, 11), 'Veterans Day'],
    [nth(11, 4, 4), 'Thanksgiving'], [on(12, 24), 'Christmas Eve'], [on(12, 25), 'Christmas Day'], [on(12, 31), "New Year's Eve"],
  ].map(([day, title]) => ({ day, title }));
}
const holidaysOn = (day) => usHolidays(Number(day.slice(0, 4))).filter((x) => x.day === day);
function holidayRow(x) {
  return h('div', { class: 'row holiday', style: '--c:var(--accent)' },
    h('div', { class: 'check mark', 'aria-hidden': 'true' }, '🎉'),
    h('div', { class: 'body' }, h('span', { class: 'title' }, x.title), h('span', { class: 'meta' }, 'US holiday')));
}

// ---------- theme ----------
const media = matchMedia('(prefers-color-scheme: dark)');
function themeChoice() { try { return localStorage.getItem('theme') || 'auto'; } catch { return 'auto'; } }
function applyTheme(choice = themeChoice()) {
  const dark = choice === 'dark' || (choice === 'auto' && media.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]').content = dark ? '#0b0a16' : '#e0e7ff';
}
media.addEventListener('change', () => applyTheme());

// ---------- sign in and household ----------
function formScreen(title, sub, fields, actions) {
  const msg = h('div', { class: 'msg', role: 'alert' });
  const form = h('form', { class: 'center', onsubmit: (e) => e.preventDefault() }, h('h1', {}, title), h('div', { class: 'muted' }, sub), fields);
  for (const [label, cls, fn] of actions) {
    form.append(h('button', { type: cls === 'primary' ? 'submit' : 'button', class: cls, onclick: async (e) => {
      e.preventDefault();
      if (!form.reportValidity()) return;
      e.target.disabled = true; msg.textContent = '';
      try { await fn(new FormData(form), msg); } catch (err) { msg.textContent = err.message; }
      e.target.disabled = false;
    } }, label));
  }
  form.append(msg);
  $app.replaceChildren(form);
}
const field = (label, attrs) => h('label', { class: 'field' }, label, h('input', attrs));

function showSignIn() {
  formScreen('Daily', 'Sign in to your tasks and lists.', [
    field('Email', { name: 'email', type: 'email', autocomplete: 'email', required: true }),
    field('Password', { name: 'password', type: 'password', autocomplete: 'current-password', minlength: 8, required: true }),
  ], [
    ['Sign in', 'primary', async (f) => {
      const { error } = await db.auth.signInWithPassword({ email: f.get('email'), password: f.get('password') });
      if (error) throw error;
    }],
    ['Create account', 'secondary', async (f, msg) => {
      const { data, error } = await db.auth.signUp({ email: f.get('email'), password: f.get('password'), options: { emailRedirectTo: location.origin + location.pathname } });
      if (error) throw error;
      if (!data.session) msg.textContent = 'Check your email to confirm, then sign in.';
    }],
  ]);
  $app.querySelector('form').append(h('button', { type: 'button', class: 'textbtn center-text', onclick: showForgot }, 'Forgot password?'));
  if (linkError) $app.querySelector('.msg').textContent = linkError;
}

function showSetup() {
  formScreen('Welcome', 'Start your household, or join with an invite code.', [
    field('Your first name', { name: 'name', maxlength: 40, required: true, autocomplete: 'given-name' }),
    field('Invite code (only if you were given one)', { name: 'code', autocomplete: 'off', autocapitalize: 'characters' }),
  ], [
    ['Continue', 'primary', async (f) => {
      const name = f.get('name').trim(), code = f.get('code').trim();
      if (!name) throw new Error('Enter your name');
      const { error } = code
        ? await db.rpc('join_household', { invite_code: code, my_name: name })
        : await db.rpc('create_household', { my_name: name });
      if (error) throw error;
      await start();
    }],
    ['Sign out', 'secondary', () => signOut()],
  ]);
}

// ---------- data ----------
let loadSeq = 0;
async function load() {
  const seq = ++loadSeq;
  const [members, spaces, items, favorites, meals, packing, gift_ideas, prices, recipes, chores, spending, budgets, bill_paid, settlements, paydays, goals, households] = await Promise.all([
    run(db.from('members').select('user_id,display_name,share_money')),
    run(db.from('spaces').select('*').order('created_at')),
    // Open items plus anything finished in the last 60 days.
    run(db.from('items').select('*').or(`done_at.is.null,done_at.gte.${new Date(Date.now() - 60 * 864e5).toISOString()},kind.eq.bill`).order('created_at', { ascending: false }).limit(1000)),
    run(db.from('favorites').select('*').order('title')),
    run(db.from('meals').select('*')),
    run(db.from('packing').select('*').order('created_at')),
    run(db.from('gift_ideas').select('*').order('created_at')),
    run(db.from('prices').select('*')),
    run(db.from('recipes').select('*').order('title')),
    run(db.from('chores').select('*').order('created_at')),
    run(db.from('spending').select('*').order('created_at')),
    run(db.from('budgets').select('*')),
    run(db.from('bill_paid').select('*')),
    run(db.from('settlements').select('*')),
    run(db.from('paydays').select('*')),
    run(db.from('goals').select('*').order('created_at')),
    run(db.from('households').select('*')),
  ]);
  if (seq !== loadSeq || !state.user) return;
  Object.assign(state, { members, spaces, items, favorites, meals, packing, gift_ideas, prices, recipes, chores, spending, budgets, bill_paid, settlements, paydays, goals, households });
  state.me = members.find((m) => m.user_id === state.user.id) || null;
}
let reloadTimer;
function reload() {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(async () => { if (state.me) { await load(); render(); } }, 250);
}

let channel;
function listen() {
  if (channel) return;
  channel = db.channel('household');
  for (const table of ['items', 'spaces', 'members', 'favorites', 'meals', 'packing', 'gift_ideas', 'prices', 'recipes', 'chores', 'spending', 'budgets', 'bill_paid', 'settlements', 'paydays', 'goals', 'households']) channel.on('postgres_changes', { event: '*', schema: 'public', table }, reload);
  channel.subscribe((s) => { if (s === 'SUBSCRIBED') reload(); });
}

async function start() {
  useOfflineStore(state.user.id);
  await load();
  if (!state.me) return showSetup();
  state.day ||= today();
  state.month ||= today().slice(0, 7);
  listen();
  render();
  resumeBank();
}

const spaceOf = (item) => state.spaces.find((s) => s.id === item.space_id);
const nameOf = (id) => state.members.find((m) => m.user_id === id)?.display_name || 'someone';
const spaceLabel = (s) => (s.owner_id !== state.user.id && ['Work', 'Errands'].includes(s.name) ? `${s.name} (${nameOf(s.owner_id)})` : s.name);
const taskSpaces = () => state.spaces.filter((s) => s.kind === 'tasks').sort((a, b) => (b.name === 'Home') - (a.name === 'Home'));
const listSpaces = () => state.spaces.filter((s) => s.kind !== 'tasks');
// Colors chosen to stay readable in both themes.
const colorOf = (s) => {
  const dark = document.documentElement.dataset.theme === 'dark';
  const map = { '#4338ca': '#9aa8ff', '#b42350': '#ff7eb6', '#0f6b63': '#5ef2e0' };
  return dark ? map[s.color] || '#9aa8ff' : /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : '#4338ca';
};

async function toggleStar(item) {
  item.starred = !item.starred;
  render();
  try { await run(db.from('items').update({ starred: item.starred }).eq('id', item.id)); }
  catch { item.starred = !item.starred; render(); }
  reload();
}

async function toggle(item) {
  // A split bill asks whose part was paid.
  if (!item.done_at && item.split) return splitSheet(item);
  const before = item.done_at;
  item.done_at = before ? null : new Date().toISOString();
  item.done_by = before ? null : state.user.id;
  render();
  try {
    // Marking a split bill unpaid clears everyone's marks too.
    if (before && item.split) { await run(db.from('bill_paid').delete().eq('item_id', item.id)); state.bill_paid = state.bill_paid.filter((p) => p.item_id !== item.id); }
    await run(db.from('items').update({ done_at: item.done_at }).eq('id', item.id));
    if (!item.done_at) item.paid_by = null;
  }
  catch { item.done_at = before; render(); }
  reload();
}

// Understands "#work", "today", "tomorrow" and times like "3pm" or "3:30 pm".
function parse(text) {
  const out = { title: text, space: null, date: null, time: null, starred: false, repeat: null, kind: null, end: null, amount: null };
  out.title = out.title.replace(/(^|\s)!(?=\s|$)/, (m, sp) => { out.starred = true; return sp; });
  for (const s of taskSpaces().filter((x) => x.owner_id === state.user.id || x.shared)) {
    const re = new RegExp(`(^|\\s)#${s.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s|$)`, 'i');
    if (!out.space && re.test(out.title)) { out.space = s; out.title = out.title.replace(re, ' '); }
  }
  // "Mar 3" means the next March 3rd. "Jun 10-17" or "Dec 28 to Jan 2" is a range.
  const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
  const range = new RegExp(`(^|\\s)(?:on\\s+)?${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*(?:-|–|to|through)\\s*(?:${MONTH}\\s+)?(\\d{1,2})(?:st|nd|rd|th)?)?(?=\\s|$)`, 'i');
  out.title = out.title.replace(range, (m, sp, mon, num, endMon, endNum) => {
    const monthOf = (x) => 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(x.slice(0, 3).toLowerCase()) / 3;
    const make = (year, month, day) => { const d = new Date(year, month, day); return d.getMonth() === month % 12 ? d : null; };
    const month = monthOf(mon), last = endMon ? monthOf(endMon) : month, now = new Date().getFullYear();
    const span = (year) => [make(year, month, Number(num)), endNum ? make(last < month ? year + 1 : year, last, Number(endNum)) : null];
    let [from, to] = span(now);
    if (from && iso(to || from) < today()) [from, to] = span(now + 1);
    if (!from || (endNum && (!to || to < from))) return m;
    out.date = iso(from); out.end = to && iso(to); return sp;
  });
  out.title = out.title.replace(/(^|\s)(today|tomorrow)(?=\s|$)/i, (m, sp, word) => {
    const d = new Date(); if (word.toLowerCase() === 'tomorrow') d.setDate(d.getDate() + 1);
    out.date = iso(d); return sp;
  });
  out.title = out.title.replace(/(^|\s)(?:at\s+)?(1[0-2]|0?[1-9])(?::([0-5]\d))?\s?(am|pm)(?=\s|$)/i, (m, sp, hr, min, ap) => {
    out.time = `${pad((Number(hr) % 12) + (ap.toLowerCase() === 'pm' ? 12 : 0))}:${min || '00'}`; return sp;
  });
  out.title = out.title.replace(/\s+/g, ' ').trim();
  // Only at the end, so "buy daily vitamins" keeps its name.
  out.title = out.title.replace(/\s+(?:every\s+(2\s+weeks|other\s+week|day|week|month|year)|(daily|weekly|bi-?weekly|monthly|yearly|annually))$/i, (m, unit, word) => {
    const k = (unit || word).toLowerCase().replace(/^(2\s+weeks|other\s+week|bi-?weekly)$/, 'biweekly');
    out.repeat = { day: 'daily', week: 'weekly', month: 'monthly', year: 'yearly', annually: 'yearly' }[k] || k;
    return '';
  });
  // Guess the type from the words. "Buy a ... for his birthday" stays an ordinary task.
  if (!/^(buy|get|order|plan|send|make|wrap|pick|shop|book|schedule|call|cancel|pack)\b/i.test(out.title)) {
    if (/(birthday|anniversary)$/i.test(out.title)) { out.kind = out.title.match(/(birthday|anniversary)$/i)[1].toLowerCase(); out.repeat ||= 'yearly'; }
    else if (/\bvacation\b/i.test(out.title)) out.kind = 'vacation';
    else if (/\b(appointment|appt)\b/i.test(out.title)) out.kind = 'appointment';
    else if (/\bbill$/i.test(out.title)) out.kind = 'bill';
  }
  // Anything typed on the Bills tab is a bill. Elsewhere "$1,200" counts if it reads like one.
  if (state.view === 'Bills') { out.kind = 'bill'; out.event = false; }
  if (!out.kind || out.kind === 'bill') {
    const price = out.title.match(/(^|\s)\$(\d{1,3}(?:,\d{3})+|\d{1,7})(\.\d{1,2})?(?=\s|$)/);
    if (price && (out.kind === 'bill' || /\b(rent|mortgage|payment|insurance|bill)\b/i.test(out.title))) {
      out.kind = 'bill';
      out.amount = Number(price[2].replace(/,/g, '') + (price[3] || ''));
      out.title = out.title.replace(price[0], ' ').replace(/\s+/g, ' ').trim();
    }
  }
  return out;
}

// "milk, eggs, bread" or a pasted list becomes one item each. Commas inside numbers (1,000) stay put.
function splitList(text) {
  return text.split(/[\n;]+|,(?!\d{3}(?!\d))/)
    .map((t) => t.replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+|\[[ x]?\]\s*)/i, '').trim().slice(0, 500))
    .filter(Boolean);
}
async function addMany(spaceId, titles) {
  const now = Date.now();
  // Staggered times keep the items in the order they were typed.
  const rows = titles.map((title, i) => ({ space_id: spaceId, title, created_at: new Date(now - i).toISOString() }));
  const saved = await run(db.from('items').insert(rows).select());
  state.items.unshift(...saved.sort((a, b) => b.created_at.localeCompare(a.created_at)));
  render();
  if (saved.length > 1) toast(`Added ${saved.length} items`);
}

async function addItem(text) {
  let row;
  if (state.view === 'Lists') {
    const titles = splitList(text);
    if (state.list && titles.length) await addMany(state.list, titles);
    return;
  } else {
    const p = parse(text);
    const mine = (n) => taskSpaces().find((s) => s.name === n && s.owner_id === state.user.id);
    const space = p.space || state.spaces.find((s) => s.id === state.filter && state.view === 'Today') || taskSpaces().find((s) => s.name === 'Home') || mine('Work') || taskSpaces()[0];
    if (!space) return;
    row = { space_id: space.id, title: p.title, due_date: p.date || (state.view === 'Calendar' ? state.day : today()), due_time: p.time, starred: p.starred, repeat: p.repeat, kind: p.kind, is_event: !!KINDS[p.kind]?.icon, end_date: p.end, amount: p.amount };
    if (state.view === 'Today' && state.filter !== 'all') state.filter = space.id;
    if (p.date && state.view === 'Bills') state.billMonth = p.date.slice(0, 7);
    if (p.date && state.view === 'Today' && p.date > today()) toast(`Added for ${niceDay(p.date)}. See it in Calendar.`);
    else if (p.repeat) toast(`Repeats ${p.repeat}. Tap it to change.`);
  }
  row.title = row.title.slice(0, 500);
  if (!row.title) return;
  const saved = await run(db.from('items').insert(row).select().single());
  state.items.unshift(saved);
  render();
}

// ---------- notifications ----------
const PUSH_URL = 'https://atlguqzaewavwgsmopxf.supabase.co/functions/v1/push';
const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const currentSub = async () => (await navigator.serviceWorker.ready).pushManager.getSubscription();
const keyBytes = (k) => Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function enablePush() {
  // Must be the first thing after the tap, or iPhone refuses to ask.
  if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked. Allow them in your phone settings.');
  const res = await fetch(PUSH_URL);
  if (!res.ok) throw new Error('Could not reach the notification service.');
  const { publicKey } = await res.json();
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  const { endpoint, keys } = sub.toJSON();
  const { error } = await db.from('push_subscriptions').upsert({ endpoint, p256dh: keys.p256dh, auth: keys.auth, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  if (error) { await sub.unsubscribe(); throw new Error('Could not turn on notifications. Try again.'); }
}
async function disablePush() {
  const sub = canPush && await currentSub();
  if (!sub) return;
  await db.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
  await sub.unsubscribe();
}
async function drawPush(box) {
  if (!canPush) {
    box.replaceChildren(h('div', { class: 'muted' }, 'For notifications on iPhone, add Daily to your Home Screen and open it from there.'));
    return;
  }
  const sub = await currentSub();
  const saved = sub ? (await db.from('push_subscriptions').select('on_partner,on_due,summary_time,on_weather').eq('endpoint', sub.endpoint)).data?.[0] : null;
  const act = (fn) => async (e) => {
    e.target.disabled = true;
    try { await fn(); } catch (err) { toast(err.message); }
    await drawPush(box);
  };
  if (!saved) {
    box.replaceChildren(h('button', { type: 'button', class: 'secondary', onclick: act(enablePush) }, 'Turn on notifications'));
    return;
  }
  const option = (column, label) => {
    const input = h('input', { type: 'checkbox', onchange: async (e) => {
      try { await run(db.from('push_subscriptions').update({ [column]: e.target.checked }).eq('endpoint', sub.endpoint)); }
      catch { e.target.checked = !e.target.checked; }
    } });
    input.checked = saved[column];
    return h('label', {}, input, ' ' + label);
  };
  box.replaceChildren(
    h('div', { class: 'muted' }, 'Notifications on this device'),
    option('on_partner', 'When someone adds something shared'),
    option('on_due', 'Tasks, events and bills that are due'),
    weatherOption(saved, sub.endpoint),
    summaryOption(saved, sub.endpoint),
    h('button', { type: 'button', class: 'secondary', onclick: act(disablePush) }, 'Turn off'));
}
// The saved location is only kept on the server while the summary or weather warnings need it.
const summaryPlace = () => ({ lat: weather.place?.lat ?? null, lon: weather.place?.lon ?? null });
function weatherOption(saved, endpoint) {
  const box = h('input', { type: 'checkbox', onchange: async () => {
    if (box.checked && !weather.place) { box.checked = false; return toast('Set your weather location on the Today screen first.'); }
    saved.on_weather = box.checked;
    const change = { on_weather: box.checked, ...(box.checked ? summaryPlace() : saved.summary_time ? {} : { lat: null, lon: null }) };
    try { await run(db.from('push_subscriptions').update(change).eq('endpoint', endpoint)); }
    catch { box.checked = saved.on_weather = !box.checked; }
  } });
  box.checked = saved.on_weather;
  return h('label', {}, box, ' Severe weather warnings for your saved location');
}
function summaryOption(saved, endpoint) {
  const on = h('input', { type: 'checkbox' });
  on.checked = !!saved.summary_time;
  const at = h('input', { type: 'time', 'aria-label': 'Summary time', value: (saved.summary_time || '07:00').slice(0, 5) });
  const save = async () => {
    saved.summary_time = on.checked && at.value ? at.value : null;
    const change = { summary_time: saved.summary_time, ...(saved.summary_time ? summaryPlace() : saved.on_weather ? {} : { lat: null, lon: null }) };
    try { await run(db.from('push_subscriptions').update(change).eq('endpoint', endpoint)); } catch {}
  };
  on.addEventListener('change', save);
  at.addEventListener('change', save);
  return h('div', { class: 'push' }, h('label', {}, on, ' Morning summary at'), h('label', { class: 'field' }, at),
    h('div', { class: 'muted' }, 'Warnings and the forecast use your rounded weather location, saved with these settings.'));
}
async function signOut() {
  if (sync.outbox.length && !confirm(`${sync.outbox.length} change(s) have not synced and will be lost. Sign out anyway?`)) return;
  try { await disablePush(); } catch {}
  await db.auth.signOut();
}

// ---------- dialogs ----------
function sheet(...content) {
  const d = h('dialog', {}, content);
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
  return d;
}

function editItem(item) {
  const space = spaceOf(item);
  const isTask = space.kind === 'tasks';
  const choices = (isTask ? taskSpaces() : listSpaces()).map((s) => h('option', { value: s.id }, spaceLabel(s)));
  const title = h('input', { value: item.title, maxlength: 500, required: true });
  const where = h('select', {}, choices); where.value = item.space_id;
  const date = h('input', { type: 'date', value: item.due_date || '' });
  const time = h('input', { type: 'time', value: (item.due_time || '').slice(0, 5) });
  const repeat = h('select', { onchange: () => sync() },
    h('option', { value: '' }, 'Never'), Object.entries(REPEATS).map(([value, label]) => h('option', { value }, label)));
  repeat.value = item.repeat || '';
  const kind = h('select', { onchange: () => {
    if (['birthday', 'anniversary'].includes(kind.value) && !repeat.value) repeat.value = 'yearly';
    sync();
  } }, h('option', { value: '' }, 'Task'), Object.entries(KINDS).map(([value, k]) => h('option', { value }, k.label)));
  kind.value = item.kind || '';
  const end = h('input', { type: 'date', value: item.end_date || '' });
  const endField = h('label', { class: 'field' }, 'Ends', end);
  const amount = h('input', { type: 'number', min: 0, max: 99999999, step: '0.01', inputmode: 'decimal', value: item.amount ?? '' });
  const amountField = h('label', { class: 'field' }, 'Amount ($)', amount);
  const who = h('select', {});
  const whoField = h('label', { class: 'field' }, 'Who', who);
  function syncWho() {
    const s = state.spaces.find((x) => x.id === where.value), before = who.value || item.assigned_to || '';
    whoField.hidden = !s.shared || state.members.length < 2;
    who.replaceChildren(h('option', { value: '' }, 'Anyone'), ...state.members.map((m) => h('option', { value: m.user_id }, m.display_name)));
    who.value = before;
  }
  where.addEventListener('change', syncWho);
  syncWho();
  const splitter = isTask ? splitFields(item, where, amount, whoField) : null;
  const category = h('select', {}, h('option', { value: '' }, 'None'), CATEGORIES.map((c) => h('option', { value: c }, c)));
  category.value = item.category || '';
  const autopay = h('input', { type: 'checkbox' });
  autopay.checked = !!item.autopay;
  const remind = h('select', {}, [[0, 'On the day only'], [1, '1 day before'], [3, '3 days before'], [7, '1 week before']].map(([v, label]) => h('option', { value: v }, label)));
  remind.value = String(item.remind_days || 0);
  const payUrl = h('input', { type: 'url', pattern: 'https://.*', maxlength: 500, placeholder: 'https://', value: item.pay_url || '' });
  const note = h('input', { maxlength: 500, placeholder: 'No account or card numbers', value: item.note || '' });
  const billFields = h('div', { class: 'push' },
    splitter?.el,
    h('label', { class: 'field' }, 'Category', category),
    h('label', {}, autopay, ' Paid automatically (autopay)'),
    h('label', { class: 'field' }, 'Remind me', remind),
    h('label', { class: 'field' }, 'Payment website', payUrl),
    h('label', { class: 'field' }, 'Note', note));
  function sync() {
    billFields.hidden = amountField.hidden = kind.value !== 'bill';
    splitter?.sync();
    payUrl.disabled = kind.value !== 'bill';
    date.required = !!repeat.value || !!KINDS[kind.value]?.icon;
    endField.hidden = kind.value !== 'vacation';
    end.min = date.value;
  }
  date.addEventListener('input', sync);
  sync();
  const d = sheet(h('form', { onsubmit: async (e) => {
    e.preventDefault();
    if (!title.value.trim()) return;
    const change = { title: title.value.trim(), space_id: where.value };
    if (isTask) Object.assign(change, { due_date: date.value || null, due_time: time.value || null, repeat: repeat.value || null, kind: kind.value || null, is_event: !!KINDS[kind.value]?.icon, end_date: kind.value === 'vacation' && date.value && end.value >= date.value ? end.value : null,
      amount: kind.value === 'bill' && amount.value !== '' ? Number(amount.value) : null, assigned_to: whoField.hidden ? null : who.value || null });
    if (isTask) {
      const bill = change.kind === 'bill';
      Object.assign(change, { category: bill ? category.value || null : null, autopay: bill && autopay.checked, remind_days: bill ? Number(remind.value) : 0,
        pay_url: bill ? safeUrl(payUrl.value.trim()) : null, note: bill ? note.value.trim() || null : null });
    }
    if (change.is_event) change.done_at = null;
    if (splitter) {
      const split = change.kind === 'bill' ? splitter.value() : null;
      if (split?.error) return toast(split.error);
      change.split = split;
      if (split) change.assigned_to = null;
    }
    await run(item.id ? db.from('items').update(change).eq('id', item.id) : db.from('items').insert(change));
    d.close(); reload();
  } },
    h('h2', {}, !item.id ? 'New bill' : item.kind === 'bill' ? 'Edit bill' : isTask ? 'Edit task' : 'Edit item'),
    h('label', { class: 'field' }, 'Title', title),
    h('label', { class: 'field' }, 'List', where),
    isTask && h('label', { class: 'field' }, 'Type', kind),
    isTask && amountField,
    isTask && whoField,
    isTask && h('label', { class: 'field' }, 'Date', date),
    isTask && endField,
    isTask && h('label', { class: 'field' }, 'Time', time),
    isTask && h('label', { class: 'field' }, 'Repeats', repeat),
    isTask && billFields,
    isTask && item.id && !item.is_event && !item.done_at && h('div', { class: 'find' },
      h('button', { type: 'button', class: 'secondary', onclick: () => { d.close(); snooze(item, 1); } }, 'Snooze to tomorrow'),
      h('button', { type: 'button', class: 'secondary', onclick: () => { d.close(); snooze(item, 7); } }, 'Next week')),
    item.kind === 'vacation' && h('button', { type: 'button', class: 'secondary', onclick: () => packingList(item) }, '🧳 Packing list'),
    ['birthday', 'anniversary'].includes(item.kind) && h('button', { type: 'button', class: 'secondary', onclick: () => giftIdeas(item) }, '🎁 Gift ideas'),
    h('button', { type: 'submit', class: 'primary' }, 'Save'),
    h('button', { type: 'button', class: 'secondary', onclick: () => d.close() }, 'Cancel'),
    item.id && h('button', { type: 'button', class: 'danger', onclick: async () => {
      if (!confirm(`Delete "${item.title}"?`)) return;
      await run(db.from('items').delete().eq('id', item.id));
      state.items = state.items.filter((x) => x.id !== item.id);
      d.close(); render();
    } }, 'Delete')));
}

const householdName = () => state.households[0]?.name || '';
function householdNameField() {
  const home = state.households[0];
  if (!home) return null;
  const name = h('input', { maxlength: 40, value: home.name || '', placeholder: 'Our home', enterkeyhint: 'done',
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); name.blur(); } },
    // Saved as soon as you leave the box.
    onchange: async () => {
      const value = name.value.trim() || null;
      try {
        await run(db.from('households').update({ name: value }).eq('id', home.id));
        home.name = value; render(); toast('Household name saved');
      } catch { name.value = home.name || ''; }
    } });
  return h('label', { class: 'field' }, 'Household name', name);
}

function settings() {
  const theme = h('select', { onchange: (e) => { try { localStorage.setItem('theme', e.target.value); } catch {} applyTheme(e.target.value); render(); } },
    h('option', { value: 'auto' }, 'Match my device'), h('option', { value: 'light' }, 'Light glass'), h('option', { value: 'dark' }, 'Dark neon'));
  theme.value = themeChoice();
  const code = h('div', { class: 'code' });
  const shares = state.spaces.filter((s) => s.owner_id === state.user.id && ['Work', 'Errands'].includes(s.name)).map((s) => {
    const box = h('input', { type: 'checkbox', onchange: async (e) => {
      try { await run(db.from('spaces').update({ shared: e.target.checked }).eq('id', s.id)); reload(); }
      catch { e.target.checked = !e.target.checked; }
    } });
    box.checked = s.shared;
    return h('label', {}, box, ` Share my ${s.name}`);
  });
  const push = h('div', { class: 'push' });
  drawPush(push).catch(() => push.replaceChildren(h('div', { class: 'muted' }, 'Notifications are unavailable right now.')));
  const d = sheet(h('form', { method: 'dialog' },
    h('h2', {}, 'Settings'),
    householdNameField(),
    h('div', { class: 'muted' }, 'Members: ' + state.members.map((m) => m.display_name).join(', ')),
    h('label', { class: 'field' }, 'Appearance', theme),
    shares,
    push,
    h('button', { type: 'button', class: 'secondary', onclick: async () => {
      code.textContent = await run(db.rpc('create_invite'));
    } }, 'Create invite code'),
    code,
    h('button', { type: 'button', class: 'secondary', onclick: () => { d.close(); backup(); } }, 'Download a backup'),
    h('div', { class: 'muted' }, 'A code works once and expires in 7 days.'),
    h('button', { type: 'button', class: 'secondary', onclick: () => { d.close(); changePassword(); } }, 'Change password'),
    h('button', { class: 'primary' }, 'Close'),
    h('button', { type: 'button', class: 'danger', onclick: () => { d.close(); signOut(); } }, 'Sign out')));
}

// ---------- screens ----------
// "preview" is a future repeat: shown on the calendar, not yet something to check off.
function row(item, extra, preview, canSnooze) {
  const s = spaceOf(item);
  const done = !!item.done_at && !preview;
  const fixed = preview || item.is_event;
  const meta = [s.kind === 'tasks' && spaceLabel(s), KINDS[item.kind]?.label, item.end_date && `${niceDay(item.due_date, { month: 'short', day: 'numeric' })} – ${niceDay(item.end_date, { month: 'short', day: 'numeric' })}`, extra, item.repeat && `↻ ${REPEATS[item.repeat]}`,
    item.due_time && niceTime(item.due_time),
    item.amount != null && money(item.amount),
    item.assigned_to && (item.assigned_to === state.user.id ? 'For you' : `For ${nameOf(item.assigned_to)}`),
    !done && item.snoozed_until > today() && `Snoozed to ${niceDay(item.snoozed_until)}`,
    item.kind === 'vacation' && packedCount(item),
    done && item.done_by && item.done_by !== state.user.id && `Done by ${nameOf(item.done_by)}`,
    !done && item.created_by && item.created_by !== state.user.id && `Added by ${nameOf(item.created_by)}`].filter(Boolean).join(' · ');
  return h('div', { class: done ? 'row done' : 'row', style: `--c:${colorOf(s)}` },
    fixed ? h('div', { class: 'check mark', 'aria-hidden': 'true' }, item.is_event ? KINDS[item.kind]?.icon || '♥' : '↻')
      : h('button', { class: 'check', 'aria-label': (done ? 'Undo ' : 'Complete ') + item.title, onclick: () => toggle(item) }, h('span', {}, done ? '✓' : '')),
    h('button', { class: 'body', 'aria-label': 'Edit ' + item.title, onclick: () => editItem(item) },
      h('span', { class: 'title' }, item.title), meta && h('span', { class: 'meta' }, meta)),
    canSnooze && !done && h('button', { class: 'star', 'aria-label': 'Snooze to tomorrow: ' + item.title, onclick: () => snooze(item, 1) }, '⏭︎'),
    s.kind === 'grocery' && h('button', { class: favoriteOf(s.id, item.title) ? 'star on' : 'star', 'aria-pressed': String(!!favoriteOf(s.id, item.title)),
      'aria-label': 'Favorite: ' + item.title, onclick: () => toggleFavorite(item) }, favoriteOf(s.id, item.title) ? '★' : '☆'),
    s.kind === 'tasks' && !preview && h('button', { class: item.starred ? 'star on' : 'star', 'aria-pressed': String(!!item.starred),
      'aria-label': 'High priority: ' + item.title, onclick: () => toggleStar(item) }, item.starred ? '★' : '☆'));
}
const pill = (label, on, onclick) => h('button', { class: 'pill', 'aria-pressed': String(on), onclick }, label);
const isTaskItem = (i) => spaceOf(i)?.kind === 'tasks';
const byWhen = (a, b) => (a.due_date || '9').localeCompare(b.due_date || '9') || (a.due_time || '9').localeCompare(b.due_time || '9');
const byStarThenWhen = (a, b) => !!b.starred - !!a.starred || byWhen(a, b);

// ---------- dashboard ----------
function alertCard(icon, title, detail, onclick, severe) {
  return h(onclick ? 'button' : 'div', { class: severe ? 'alert severe' : 'alert', onclick },
    h('span', { class: 'alert-icon', 'aria-hidden': 'true' }, icon),
    h('span', { class: 'body' }, h('span', { class: 'title' }, title), detail && h('span', { class: 'muted' }, detail)));
}

function dashboardAlerts(tasks, events) {
  const t = today(), out = [];
  const goTo = (day) => () => { Object.assign(state, { view: 'Calendar', day, month: day.slice(0, 7), draft: '' }); render(); };
  const names = (list) => list.slice(0, 3).map((i) => i.title).join(', ') + (list.length > 3 ? ` +${list.length - 3} more` : '');
  for (const a of weather.alerts) {
    out.push(alertCard('⚠️', a.event, a.headline, () => sheet(h('div', { class: 'push' }, h('h2', {}, a.event),
      h('div', { class: 'long' }, [a.description, a.instruction].filter(Boolean).join('\n\n')),
      h('div', { class: 'muted' }, 'From the National Weather Service'))), true));
  }
  const late = tasks.filter((i) => !i.done_at && dueOn(i) && dueOn(i) < t);
  if (late.length) out.push(alertCard('⏰', `${late.length} overdue`, names(late), null, true));
  const bills = tasks.filter((i) => !i.done_at && i.kind === 'bill' && dueOn(i) >= t && dueOn(i) <= addDays(t, 3)).sort(byStarThenWhen);
  for (const i of bills) out.push(alertCard('💵', i.title, [dueOn(i) === t ? 'Due today' : `Due ${niceDay(dueOn(i))}`, i.amount != null && money(i.amount)].filter(Boolean).join(' · '), goTo(i.due_date)));
  const tomorrow = addDays(t, 1);
  for (const i of events) {
    if (['birthday', 'anniversary'].includes(i.kind) && onDay(i, tomorrow)) out.push(alertCard(KINDS[i.kind].icon, i.title, 'Tomorrow', goTo(tomorrow)));
    if (i.kind === 'vacation' && i.due_date > t && i.due_date <= addDays(t, 3)) out.push(alertCard('🧳', i.title, [`Starts ${niceDay(i.due_date)}`, packedCount(i)].filter(Boolean).join(' · '), () => packingList(i)));
  }
  const d = weather.data?.daily;
  if (d) {
    if (d.precipitation_probability_max[0] >= 50) out.push(alertCard('☔', 'Rain likely today', 'Take an umbrella'));
    if (d.temperature_2m_min[0] <= 32) out.push(alertCard('🥶', 'Freezing temperatures', `Low of ${Math.round(d.temperature_2m_min[0])}°`));
    if (d.temperature_2m_max[0] >= 95) out.push(alertCard('🥵', 'Very hot today', `High of ${Math.round(d.temperature_2m_max[0])}°`));
  }
  return out;
}

// The next seven days, one tappable line each.
function weekAhead(tasks, events) {
  const out = [];
  for (let n = 1; n <= 7; n++) {
    const day = addDays(today(), n);
    const names = [
      ...holidaysOn(day).map((x) => `🎉 ${x.title}`),
      // A vacation is listed on the day it starts, not on every day of the trip.
      ...events.filter((i) => onDay(i, day) && (i.repeat || i.due_date === day)).map((i) => `${KINDS[i.kind]?.icon || '♥'} ${i.title}`),
      ...tasks.filter((i) => !i.done_at && (dueOn(i) === day || (i.repeat && day > i.due_date && occursOn(i, day)))).map((i) => i.title),
    ];
    if (names.length) out.push(h('button', { class: 'ahead', onclick: () => { Object.assign(state, { view: 'Calendar', day, month: day.slice(0, 7), draft: '' }); render(); } },
      h('b', {}, niceDay(day, { weekday: 'short', day: 'numeric' })), h('span', {}, names.join(' · '))));
  }
  return out;
}

function todayView() {
  const t = today();
  if (state.filter !== 'all' && !taskSpaces().some((s) => s.id === state.filter)) state.filter = 'all';
  const all = state.items.filter(isTaskItem);
  const tasks = all.filter((i) => !i.is_event), events = all.filter((i) => i.is_event);
  const current = tasks.filter((i) => i.done_at ? iso(new Date(i.done_at)) === t : !dueOn(i) || dueOn(i) <= t);
  if (state.who && !state.members.some((m) => m.user_id === state.who)) state.who = '';
  const shown = current.filter((i) => (state.filter === 'all' || i.space_id === state.filter) && (!state.who || i.assigned_to === state.who));
  const open = shown.filter((i) => !i.done_at).sort(byStarThenWhen);
  const done = shown.filter((i) => i.done_at);
  // The ring and the plans cover the whole day, whichever task filter is picked.
  const finished = current.filter((i) => i.done_at).length;
  const pct = current.length ? finished / current.length : 0;
  const plans = [...holidaysOn(t).map(holidayRow), ...events.filter((i) => onDay(i, t)).sort(byStarThenWhen).map((i) => row(i))];
  const c = 2 * Math.PI * 36;
  const ring = h('div', { class: 'ring' },
    h('svg', { width: 88, height: 88, viewBox: '0 0 88 88', 'aria-hidden': 'true' },
      h('circle', { class: 'track', cx: 44, cy: 44, r: 36 }),
      h('circle', { class: 'fill', cx: 44, cy: 44, r: 36, 'stroke-dasharray': `${pct * c} ${c}`, transform: 'rotate(-90 44 44)', opacity: pct ? 1 : 0 })),
    h('b', {}, Math.round(pct * 100) + '%'));
  const count = (id) => current.filter((i) => !i.done_at && (id === 'all' || i.space_id === id)).length;
  const alerts = dashboardAlerts(tasks, events);
  const week = weekAhead(tasks, events);
  const lists = listSpaces();
  const whoSelect = h('select', { 'aria-label': 'Show tasks for', onchange: () => { state.who = whoSelect.value; render(); } },
    h('option', { value: '' }, 'Everyone'), state.members.map((m) => h('option', { value: m.user_id }, m.user_id === state.user.id ? 'Mine' : `${m.display_name}’s`)));
  whoSelect.value = state.who;
  return {
    title: 'Today', sub: `${finished} of ${current.length} tasks done`, ring,
    body: [h('div', { class: 'scroll' },
      // Official weather warnings stay on top; everything else sits under the forecast.
      alerts.slice(0, weather.alerts.length),
      weatherCard(),
      alerts.slice(weather.alerts.length),
      h('h2', {}, 'Today’s plans'),
      plans,
      !plans.length && h('div', { class: 'muted' }, 'No events today.'),
      h('h2', {}, 'Tasks'),
      h('nav', { class: 'pills', 'aria-label': 'Filter tasks' },
        [{ id: 'all', label: 'All' }, ...taskSpaces().map((s) => ({ id: s.id, label: spaceLabel(s) }))]
          .map((p) => pill(`${p.label} ${count(p.id)}`, state.filter === p.id, () => { state.filter = p.id; render(); }))),
      state.members.length > 1 && h('label', { class: 'field' }, whoSelect),
      open.map((i) => row(i, i.due_date && i.due_date < t ? `From ${niceDay(i.due_date)}` : null, false, true)),
      !open.length && h('div', { class: 'muted' }, done.length ? 'All clear. Nice work.' : 'Nothing to do yet. Add a task below.'),
      done.length > 0 && h('button', { class: 'textbtn', 'aria-expanded': String(state.showDone), onclick: () => { state.showDone = !state.showDone; render(); } },
        `${state.showDone ? 'Hide' : 'Show'} done today (${done.length})`),
      state.showDone && done.map((i) => row(i)),
      activityBlock(),
      h('h2', {}, 'Dinner'),
      mealLine(t, 'Tonight'),
      choresDue().length > 0 && [h('h2', {}, 'Chores'), choresDue().map(choreRow)],
      h('h2', {}, 'Coming up this week'),
      week,
      !week.length && h('div', { class: 'muted' }, 'A quiet week.'),
      lists.length > 0 && h('h2', {}, 'Lists'),
      lists.length > 0 && h('div', { class: 'pills' }, lists.map((s) => h('button', { class: 'pill', onclick: () => { state.view = 'Lists'; state.list = s.id; state.draft = ''; render(); } },
        `${s.name} ${state.items.filter((i) => i.space_id === s.id && !i.done_at).length}`))))],
    placeholder: 'Add a task… try #work',
  };
}

function calendarView() {
  const [y, m] = state.month.split('-').map(Number);
  const lead = new Date(y, m - 1, 1).getDay(), len = new Date(y, m, 0).getDate();
  const tasks = state.items.filter((i) => isTaskItem(i) && i.due_date && !i.is_event);
  const events = state.items.filter((i) => isTaskItem(i) && i.is_event);
  const series = tasks.filter((i) => i.repeat && !i.done_at);
  const eventsOn = (k) => events.filter((i) => onDay(i, k));
  const previewsOn = (k) => series.filter((i) => k > i.due_date && k > today() && occursOn(i, k));
  const busy = (k) => tasks.some((i) => !i.done_at && i.due_date === k) || eventsOn(k).length > 0 || previewsOn(k).length > 0 || holidaysOn(k).length > 0;
  const shift = (by) => () => { state.month = iso(new Date(y, m - 1 + by, 1)).slice(0, 7); render(); };
  const cells = Array.from({ length: lead }, () => h('span'));
  for (let d = 1; d <= len; d++) {
    const k = `${state.month}-${pad(d)}`;
    const marked = busy(k);
    cells.push(h('button', { class: [marked && 'has', k === today() && 'today'].filter(Boolean).join(' '), 'aria-pressed': String(k === state.day),
      'aria-label': niceDay(k, { month: 'long', day: 'numeric' }) + (marked ? ', has entries' : '') + holidaysOn(k).map((x) => `, ${x.title}`).join(''), onclick: () => { state.day = k; render(); } }, String(d), h('i')));
  }
  const day = tasks.filter((i) => i.due_date === state.day).sort(byStarThenWhen);
  // Upcoming: every dated task, plus the next time each birthday or repeating item comes around.
  const later = [
    ...tasks.filter((i) => !i.done_at && i.due_date > today()).map((item) => ({ item, day: item.due_date })),
    ...events.map((item) => ({ item, day: item.repeat ? nextAfter(item, today()) : item.due_date > today() ? item.due_date : null })),
    ...series.filter((i) => i.due_date <= today()).map((item) => ({ item, day: nextAfter(item, today()), preview: true })),
    ...[0, 1].flatMap((n) => usHolidays(Number(today().slice(0, 4)) + n))
      .filter((x) => x.day > today() && x.day <= nthDate(today(), 'yearly', 1))
      .map((x) => ({ item: { kind: 'holiday' }, day: x.day, holiday: x })),
  ].filter((u) => u.day && u.day !== state.day && (!state.type || (u.item.kind || 'task') === state.type))
    .sort((a, b) => a.day.localeCompare(b.day) || !!b.item.starred - !!a.item.starred).slice(0, 80);
  const upcomingRows = [];
  later.forEach((u, n) => {
    if (u.day !== later[n - 1]?.day) upcomingRows.push(h('div', { class: 'muted' }, niceDay(u.day, { weekday: 'short', month: 'short', day: 'numeric', year: u.day.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric' })));
    upcomingRows.push(u.holiday ? holidayRow(u.holiday) : row(u.item, null, u.preview));
  });
  const dayRows = [...holidaysOn(state.day).map(holidayRow), ...eventsOn(state.day).map((i) => row(i)), ...day.map((i) => row(i)), ...previewsOn(state.day).map((i) => row(i, null, true))];
  const types = [['', 'All'], ...Object.entries(KINDS).map(([id, k]) => [id, k.plural]), ['task', 'Tasks']];
  const typeSelect = h('select', { onchange: () => { state.type = typeSelect.value; render(); } },
    types.map(([id, label]) => h('option', { value: id }, id ? label : 'All types')));
  typeSelect.value = state.type;
  const typeBar = h('label', { class: 'field' }, 'Show', typeSelect);
  return {
    title: 'Calendar', sub: 'Everything at a glance',
    body: [h('div', { class: 'scroll' },
      h('section', { class: 'cal' },
        h('div', { class: 'month' },
          h('button', { class: 'icon', 'aria-label': 'Previous month', onclick: shift(-1) }, '‹'),
          h('b', {}, niceDay(state.month + '-01', { month: 'long', year: 'numeric' })),
          h('button', { class: 'icon', 'aria-label': 'Next month', onclick: shift(1) }, '›')),
        h('div', { class: 'grid muted' }, ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => h('span', {}, d))),
        h('div', { class: 'grid' }, cells)),
      billSummary(state.month),
      h('div', { class: 'muted' }, niceDay(state.day, { weekday: 'long', month: 'long', day: 'numeric' })),
      dayRows,
      !dayRows.length && h('div', { class: 'muted' }, 'Nothing planned. Add something below.'),
      h('h2', {}, 'Upcoming'),
      typeBar,
      upcomingRows,
      !later.length && h('div', { class: 'muted' }, state.type ? 'Nothing of this type coming up.' : 'Nothing else coming up.'))],
    placeholder: 'Add on this day…',
  };
}

function listsView() {
  const lists = listSpaces();
  if (state.list !== 'chores' && !lists.some((s) => s.id === state.list)) state.list = lists[0]?.id || null;
  const chorePill = pill(`Chores ${choresDue().length}`, state.list === 'chores', () => { state.list = 'chores'; render(); });
  const items = state.items.filter((i) => i.space_id === state.list);
  const open = items.filter((i) => !i.done_at), got = items.filter((i) => i.done_at);
  const list = lists.find((s) => s.id === state.list);
  const tabs = h('nav', { class: 'pills' }, lists.map((s) => pill(`${s.name} ${state.items.filter((i) => i.space_id === s.id && !i.done_at).length}`, s.id === state.list, () => { state.list = s.id; render(); })), chorePill);
  if (state.list === 'chores') return { title: 'Lists', sub: 'Whose turn is it?', nodock: true, body: [tabs, h('div', { class: 'scroll' }, choresBody())] };
  return {
    title: 'Lists', sub: householdName() || 'For the house',
    body: [
      tabs,
      h('div', { class: 'scroll' },
        list && favoriteBar(list),
        list?.kind === 'grocery' ? groceryRows(open) : open.map((i) => row(i)),
        !items.length && h('div', { class: 'empty' }, 'This list is empty.'),
        list?.kind === 'grocery' && got.length > 0 && h('h2', {}, 'In the cart'),
        got.map((i) => row(i)),
        list?.kind === 'grocery' && h('button', { class: 'textbtn', onclick: () => addSpending('Groceries') }, 'Log what you spent'),
        got.length > 0 && h('button', { class: 'textbtn', onclick: async () => {
          if (!confirm(`Remove ${got.length} checked item(s) for everyone?`)) return;
          await run(db.from('items').delete().in('id', got.map((i) => i.id)));
          reload();
        } }, 'Clear checked items')),
    ],
    placeholder: 'Milk, eggs, bread…',
  };
}

function render() {
  if (!state.me) return;
  // Keep what is being typed when a partner's change redraws the screen.
  const old = document.getElementById('new');
  const focused = old && document.activeElement === old;
  const caret = old?.selectionStart;
  const scrollTop = $app.querySelector('.scroll')?.scrollTop || 0;
  const sameView = $app.dataset.view === state.view;
  $app.dataset.view = state.view;
  loadWeather();
  const v = { Today: todayView, Calendar: calendarView, Bills: billsView, Lists: listsView, Meals: mealsView }[state.view]();
  const input = h('input', { id: 'new', 'aria-label': 'New entry', placeholder: v.placeholder, value: state.draft, maxlength: state.view === 'Lists' ? 5000 : 500, autocomplete: 'off', enterkeyhint: 'done',
    oninput: (e) => { state.draft = e.target.value; },
    // A one-line box drops line breaks, so turn a pasted list's lines into commas first.
    onpaste: (e) => {
      const pasted = e.clipboardData.getData('text');
      if (state.view !== 'Lists' || !/[\r\n]/.test(pasted.trim())) return;
      e.preventDefault();
      const box = e.target;
      box.setRangeText(pasted.split(/[\r\n]+/).map((l) => l.trim().replace(/[,;]+$/, '')).filter(Boolean)
        .map((l) => l.replace(/^(?:[-*•]|\d+[.)])\s+/, '')).join(', '), box.selectionStart, box.selectionEnd, 'end');
      state.draft = box.value;
    } });
  $app.replaceChildren(...[
    h('header', {},
      h('div', {}, h('div', { class: 'muted' }, niceDay(today(), { weekday: 'long', month: 'long', day: 'numeric' })), h('h1', {}, v.title), h('div', { class: 'muted' }, v.sub),
        (!navigator.onLine || sync.down || sync.outbox.length > 0) && h('div', { class: 'offline', role: 'status' },
          [!navigator.onLine || sync.down ? 'Offline' : 'Syncing', sync.outbox.length && `${sync.outbox.length} change${sync.outbox.length > 1 ? 's' : ''} waiting`].filter(Boolean).join(' · '))),
      h('div', { class: 'head-right' }, v.ring, h('button', { class: 'icon', 'aria-label': 'Search', onclick: search }, '🔍'), h('button', { class: 'icon', 'aria-label': 'Settings', onclick: settings }, '⚙︎'))),
    ...v.body,
    state.view !== 'Meals' && !v.nodock && h('form', { class: 'dock', onsubmit: async (e) => {
      e.preventDefault();
      const text = state.draft;
      if (!text.trim()) return;
      state.draft = ''; document.getElementById('new').value = '';
      try { await addItem(text); } catch { state.draft = text; render(); }
    } }, input, h('button', { class: 'add', type: 'submit', 'aria-label': 'Add' }, '+')),
    h('nav', { class: 'tabs', 'aria-label': 'Sections' }, ['Today', 'Calendar', 'Bills', 'Lists', 'Meals'].map((n) =>
      h('button', { class: 'tab', 'aria-pressed': String(state.view === n), onclick: () => { state.view = n; state.draft = ''; render(); } }, n)))].filter(Boolean));
  if (focused && input.isConnected) { input.focus(); input.setSelectionRange(caret, caret); }
  if (sameView) { const s = $app.querySelector('.scroll'); if (s) s.scrollTop = scrollTop; }
}

// ---------- boot ----------
applyTheme();
sync.onchange = () => { if (state.me) render(); };
sync.onsynced = () => reload();
sync.onfail = (error) => toast(`A change could not be saved: ${error.message}`);
db.auth.onAuthStateChange((event, session) => {
  // With no connection the sign-in cannot be renewed, but the saved copy can still be opened.
  const user = session?.user || storedUser();
  if (event === 'SIGNED_OUT') { forgetOffline(); forgetBank(); localStorage.removeItem('plaidLink'); }
  const changed = user?.id !== state.user?.id;
  state.user = user;
  if (event === 'PASSWORD_RECOVERY') recovering = true;
  else if (!changed && event !== 'INITIAL_SESSION') return;
  // Defer: calling the database inside this callback can deadlock the auth client.
  setTimeout(() => {
    if (user && recovering) return showNewPassword();
    if (user) return start().catch(() => toast('Could not load. Check your connection.'));
    if (channel) { db.removeChannel(channel); channel = null; }
    Object.assign(state, { me: null, members: [], spaces: [], items: [], favorites: [], meals: [], prices: [], packing: [], gift_ideas: [], recipes: [], chores: [], spending: [], budgets: [], who: '', filter: 'all', list: null, view: 'Today', draft: '' });
    document.querySelectorAll('dialog').forEach((d) => d.close());
    showSignIn();
  });
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && state.me) { render(); reload(); loadWeather(); } });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
