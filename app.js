'use strict';
// The publishable key is meant to be public. Row level security in the database decides who sees what.
const db = window.supabase.createClient('https://atlguqzaewavwgsmopxf.supabase.co', 'sb_publishable_7R-0jRhDntY_IqBk9QquzQ_IAd12I6M');

const $app = document.getElementById('app');
const state = { user: null, me: null, members: [], spaces: [], items: [], view: 'Today', filter: 'all', list: null, day: null, month: null, showDone: false, draft: '' };

// ---------- small helpers ----------
function h(tag, props, ...kids) {
  const el = tag === 'svg' || tag === 'circle' ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? 'true' : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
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
    ['Sign out', 'secondary', () => db.auth.signOut()],
  ]);
}

// ---------- data ----------
let loadSeq = 0;
async function load() {
  const seq = ++loadSeq;
  const [members, spaces, items] = await Promise.all([
    run(db.from('members').select('user_id,display_name')),
    run(db.from('spaces').select('*').order('created_at')),
    // Open items plus anything finished in the last 60 days.
    run(db.from('items').select('*').or(`done_at.is.null,done_at.gte.${new Date(Date.now() - 60 * 864e5).toISOString()}`).order('created_at', { ascending: false }).limit(1000)),
  ]);
  if (seq !== loadSeq || !state.user) return;
  state.members = members; state.spaces = spaces; state.items = items;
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
  for (const table of ['items', 'spaces', 'members']) channel.on('postgres_changes', { event: '*', schema: 'public', table }, reload);
  channel.subscribe((s) => { if (s === 'SUBSCRIBED') reload(); });
}

async function start() {
  await load();
  if (!state.me) return showSetup();
  state.day ||= today();
  state.month ||= today().slice(0, 7);
  listen();
  render();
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
  const before = item.done_at;
  item.done_at = before ? null : new Date().toISOString();
  item.done_by = before ? null : state.user.id;
  render();
  try { await run(db.from('items').update({ done_at: item.done_at }).eq('id', item.id)); }
  catch { item.done_at = before; render(); }
  reload();
}

// Understands "#work", "today", "tomorrow" and times like "3pm" or "3:30 pm".
function parse(text) {
  const out = { title: text, space: null, date: null, time: null, starred: false };
  out.title = out.title.replace(/(^|\s)!(?=\s|$)/, (m, sp) => { out.starred = true; return sp; });
  for (const s of taskSpaces().filter((x) => x.owner_id === state.user.id || x.shared)) {
    const re = new RegExp(`(^|\\s)#${s.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s|$)`, 'i');
    if (!out.space && re.test(out.title)) { out.space = s; out.title = out.title.replace(re, ' '); }
  }
  out.title = out.title.replace(/(^|\s)(today|tomorrow)(?=\s|$)/i, (m, sp, word) => {
    const d = new Date(); if (word.toLowerCase() === 'tomorrow') d.setDate(d.getDate() + 1);
    out.date = iso(d); return sp;
  });
  out.title = out.title.replace(/(^|\s)(?:at\s+)?(1[0-2]|0?[1-9])(?::([0-5]\d))?\s?(am|pm)(?=\s|$)/i, (m, sp, hr, min, ap) => {
    out.time = `${pad((Number(hr) % 12) + (ap.toLowerCase() === 'pm' ? 12 : 0))}:${min || '00'}`; return sp;
  });
  out.title = out.title.replace(/\s+/g, ' ').trim();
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
    row = { space_id: space.id, title: p.title, due_date: p.date || (state.view === 'Calendar' ? state.day : today()), due_time: p.time, starred: p.starred };
    if (state.view === 'Today' && state.filter !== 'all') state.filter = space.id;
    if (p.date && state.view === 'Today' && p.date > today()) toast(`Added for ${niceDay(p.date)}. See it in Calendar.`);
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
  const saved = sub ? (await db.from('push_subscriptions').select('on_partner,on_due').eq('endpoint', sub.endpoint)).data?.[0] : null;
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
    option('on_due', 'When a task with a time is due'),
    h('button', { type: 'button', class: 'secondary', onclick: act(disablePush) }, 'Turn off'));
}
async function signOut() {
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
  const d = sheet(h('form', { onsubmit: async (e) => {
    e.preventDefault();
    if (!title.value.trim()) return;
    const change = { title: title.value.trim(), space_id: where.value };
    if (isTask) Object.assign(change, { due_date: date.value || null, due_time: time.value || null });
    await run(db.from('items').update(change).eq('id', item.id));
    d.close(); reload();
  } },
    h('h2', {}, isTask ? 'Edit task' : 'Edit item'),
    h('label', { class: 'field' }, 'Title', title),
    h('label', { class: 'field' }, 'List', where),
    isTask && h('label', { class: 'field' }, 'Date', date),
    isTask && h('label', { class: 'field' }, 'Time', time),
    h('button', { type: 'submit', class: 'primary' }, 'Save'),
    h('button', { type: 'button', class: 'secondary', onclick: () => d.close() }, 'Cancel'),
    h('button', { type: 'button', class: 'danger', onclick: async () => {
      if (!confirm(`Delete "${item.title}"?`)) return;
      await run(db.from('items').delete().eq('id', item.id));
      state.items = state.items.filter((x) => x.id !== item.id);
      d.close(); render();
    } }, 'Delete')));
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
    h('div', { class: 'muted' }, 'Household: ' + state.members.map((m) => m.display_name).join(', ')),
    h('label', { class: 'field' }, 'Appearance', theme),
    shares,
    push,
    h('button', { type: 'button', class: 'secondary', onclick: async () => {
      code.textContent = await run(db.rpc('create_invite'));
    } }, 'Create invite code'),
    code,
    h('div', { class: 'muted' }, 'A code works once and expires in 7 days.'),
    h('button', { class: 'primary' }, 'Close'),
    h('button', { type: 'button', class: 'danger', onclick: () => { d.close(); signOut(); } }, 'Sign out')));
}

// ---------- screens ----------
function row(item, extra) {
  const s = spaceOf(item);
  const done = !!item.done_at;
  const meta = [s.kind === 'tasks' && spaceLabel(s), extra,
    item.due_time && niceTime(item.due_time),
    done && item.done_by && item.done_by !== state.user.id && `Done by ${nameOf(item.done_by)}`,
    !done && item.created_by && item.created_by !== state.user.id && `Added by ${nameOf(item.created_by)}`].filter(Boolean).join(' · ');
  return h('div', { class: done ? 'row done' : 'row', style: `--c:${colorOf(s)}` },
    h('button', { class: 'check', 'aria-label': (done ? 'Undo ' : 'Complete ') + item.title, onclick: () => toggle(item) }, h('span', {}, done ? '✓' : '')),
    h('button', { class: 'body', 'aria-label': 'Edit ' + item.title, onclick: () => editItem(item) },
      h('span', { class: 'title' }, item.title), meta && h('span', { class: 'meta' }, meta)),
    s.kind === 'tasks' && h('button', { class: item.starred ? 'star on' : 'star', 'aria-pressed': String(!!item.starred),
      'aria-label': 'High priority: ' + item.title, onclick: () => toggleStar(item) }, item.starred ? '★' : '☆'));
}
const pill = (label, on, onclick) => h('button', { class: 'pill', 'aria-pressed': String(on), onclick }, label);
const isTaskItem = (i) => spaceOf(i)?.kind === 'tasks';
const byWhen = (a, b) => (a.due_date || '9').localeCompare(b.due_date || '9') || (a.due_time || '9').localeCompare(b.due_time || '9');
const byStarThenWhen = (a, b) => !!b.starred - !!a.starred || byWhen(a, b);
const byDayThenStar = (a, b) => a.due_date.localeCompare(b.due_date) || byStarThenWhen(a, b);

function todayView() {
  const t = today();
  if (state.filter !== 'all' && !taskSpaces().some((s) => s.id === state.filter)) state.filter = 'all';
  const current = state.items.filter((i) => isTaskItem(i) && (i.done_at ? iso(new Date(i.done_at)) === t : !i.due_date || i.due_date <= t));
  const shown = current.filter((i) => state.filter === 'all' || i.space_id === state.filter);
  const open = shown.filter((i) => !i.done_at).sort(byStarThenWhen);
  const done = shown.filter((i) => i.done_at);
  const pct = shown.length ? done.length / shown.length : 0;
  const c = 2 * Math.PI * 36;
  const ring = h('div', { class: 'ring' },
    h('svg', { width: 88, height: 88, viewBox: '0 0 88 88', 'aria-hidden': 'true' },
      h('circle', { class: 'track', cx: 44, cy: 44, r: 36 }),
      h('circle', { class: 'fill', cx: 44, cy: 44, r: 36, 'stroke-dasharray': `${pct * c} ${c}`, transform: 'rotate(-90 44 44)', opacity: pct ? 1 : 0 })),
    h('b', {}, Math.round(pct * 100) + '%'));
  const count = (id) => current.filter((i) => !i.done_at && (id === 'all' || i.space_id === id)).length;
  return {
    title: 'Today', sub: `${done.length} of ${shown.length} done`, ring,
    body: [
      h('nav', { class: 'pills', 'aria-label': 'Filter tasks' },
        [{ id: 'all', label: 'All' }, ...taskSpaces().map((s) => ({ id: s.id, label: spaceLabel(s) }))]
          .map((p) => pill(`${p.label} ${count(p.id)}`, state.filter === p.id, () => { state.filter = p.id; render(); }))),
      h('div', { class: 'scroll' },
        open.map((i) => row(i, i.due_date && i.due_date < t ? `From ${niceDay(i.due_date)}` : null)),
        !open.length && h('div', { class: 'empty' }, done.length ? 'All clear. Nice work.' : 'Nothing yet. Add your first task below.'),
        done.length > 0 && h('button', { class: 'textbtn', 'aria-expanded': String(state.showDone), onclick: () => { state.showDone = !state.showDone; render(); } },
          `${state.showDone ? 'Hide' : 'Show'} done today (${done.length})`),
        state.showDone && done.map((i) => row(i))),
    ],
    placeholder: 'Add a task… try #work',
  };
}

function calendarView() {
  const [y, m] = state.month.split('-').map(Number);
  const lead = new Date(y, m - 1, 1).getDay(), len = new Date(y, m, 0).getDate();
  const tasks = state.items.filter((i) => isTaskItem(i) && i.due_date);
  const busy = new Set(tasks.filter((i) => !i.done_at).map((i) => i.due_date));
  const shift = (by) => () => { state.month = iso(new Date(y, m - 1 + by, 1)).slice(0, 7); render(); };
  const cells = Array.from({ length: lead }, () => h('span'));
  for (let d = 1; d <= len; d++) {
    const k = `${state.month}-${pad(d)}`;
    cells.push(h('button', { class: [busy.has(k) && 'has', k === today() && 'today'].filter(Boolean).join(' '), 'aria-pressed': String(k === state.day),
      'aria-label': niceDay(k, { month: 'long', day: 'numeric' }) + (busy.has(k) ? ', has tasks' : ''), onclick: () => { state.day = k; render(); } }, String(d), h('i')));
  }
  const day = tasks.filter((i) => i.due_date === state.day).sort(byStarThenWhen);
  const upcoming = tasks.filter((i) => !i.done_at && i.due_date > today() && i.due_date !== state.day).sort(byDayThenStar).slice(0, 50);
  const upcomingRows = [];
  upcoming.forEach((i, n) => {
    if (i.due_date !== upcoming[n - 1]?.due_date) upcomingRows.push(h('div', { class: 'muted' }, niceDay(i.due_date, { weekday: 'short', month: 'short', day: 'numeric' })));
    upcomingRows.push(row(i));
  });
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
      h('div', { class: 'muted' }, niceDay(state.day, { weekday: 'long', month: 'long', day: 'numeric' })),
      day.map((i) => row(i)),
      !day.length && h('div', { class: 'muted' }, 'Nothing planned. Add something below.'),
      h('h2', {}, 'Upcoming'),
      upcomingRows,
      !upcoming.length && h('div', { class: 'muted' }, 'Nothing else coming up.'))],
    placeholder: 'Add on this day…',
  };
}

function listsView() {
  const lists = listSpaces();
  if (!lists.some((s) => s.id === state.list)) state.list = lists[0]?.id || null;
  const items = state.items.filter((i) => i.space_id === state.list);
  const open = items.filter((i) => !i.done_at), got = items.filter((i) => i.done_at);
  const list = lists.find((s) => s.id === state.list);
  return {
    title: 'Lists', sub: 'For the house',
    body: [
      h('nav', { class: 'pills' }, lists.map((s) => pill(`${s.name} ${state.items.filter((i) => i.space_id === s.id && !i.done_at).length}`, s.id === state.list, () => { state.list = s.id; render(); }))),
      h('div', { class: 'scroll' },
        open.map((i) => row(i)),
        !items.length && h('div', { class: 'empty' }, 'This list is empty.'),
        got.map((i) => row(i)),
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
  const v = { Today: todayView, Calendar: calendarView, Lists: listsView }[state.view]();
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
  $app.replaceChildren(
    h('header', {},
      h('div', {}, h('div', { class: 'muted' }, niceDay(today(), { weekday: 'long', month: 'long', day: 'numeric' })), h('h1', {}, v.title), h('div', { class: 'muted' }, v.sub)),
      h('div', { class: 'head-right' }, v.ring, h('button', { class: 'icon', 'aria-label': 'Settings', onclick: settings }, '⚙︎'))),
    ...v.body,
    h('form', { class: 'dock', onsubmit: async (e) => {
      e.preventDefault();
      const text = state.draft;
      if (!text.trim()) return;
      state.draft = ''; document.getElementById('new').value = '';
      try { await addItem(text); } catch { state.draft = text; render(); }
    } }, input, h('button', { class: 'add', type: 'submit', 'aria-label': 'Add' }, '+')),
    h('nav', { class: 'tabs', 'aria-label': 'Sections' }, ['Today', 'Calendar', 'Lists'].map((n) =>
      h('button', { class: 'tab', 'aria-pressed': String(state.view === n), onclick: () => { state.view = n; state.draft = ''; render(); } }, n))));
  if (focused) { input.focus(); input.setSelectionRange(caret, caret); }
  if (sameView) { const s = $app.querySelector('.scroll'); if (s) s.scrollTop = scrollTop; }
}

// ---------- boot ----------
applyTheme();
db.auth.onAuthStateChange((event, session) => {
  const user = session?.user || null;
  const changed = user?.id !== state.user?.id;
  state.user = user;
  if (!changed && event !== 'INITIAL_SESSION') return;
  // Defer: calling the database inside this callback can deadlock the auth client.
  setTimeout(() => {
    if (user) return start().catch(() => toast('Could not load. Check your connection.'));
    if (channel) { db.removeChannel(channel); channel = null; }
    Object.assign(state, { me: null, members: [], spaces: [], items: [], filter: 'all', list: null, view: 'Today', draft: '' });
    document.querySelectorAll('dialog').forEach((d) => d.close());
    showSignIn();
  });
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && state.me) { render(); reload(); } });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
