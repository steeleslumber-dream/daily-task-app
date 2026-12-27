// Password reset, search, snooze, favorites, meals, bills, packing lists and gift ideas.

// ---------- password ----------
const APP_URL = location.origin + location.pathname;

function showForgot() {
  formScreen('Reset password', 'Enter your email and we will send you a link.', [
    field('Email', { name: 'email', type: 'email', autocomplete: 'email', required: true }),
  ], [
    ['Send reset link', 'primary', async (f, msg) => {
      const { error } = await db.auth.resetPasswordForEmail(f.get('email'), { redirectTo: APP_URL });
      if (error) throw error;
      // Same answer whether or not the address has an account.
      msg.textContent = 'If that email has an account, a link is on its way.';
    }],
    ['Back to sign in', 'secondary', () => showSignIn()],
  ]);
}

const newPasswordFields = () => [
  field('New password', { name: 'password', type: 'password', autocomplete: 'new-password', minlength: 8, required: true }),
  field('Type it again', { name: 'again', type: 'password', autocomplete: 'new-password', minlength: 8, required: true }),
];
async function savePassword(f) {
  if (f.get('password') !== f.get('again')) throw new Error('The two passwords do not match.');
  const { error } = await db.auth.updateUser({ password: f.get('password') });
  if (error) throw error;
}
function showNewPassword() {
  formScreen('New password', 'Choose a new password of at least 8 characters.', newPasswordFields(), [
    ['Save password', 'primary', async (f) => { await savePassword(f); recovering = false; toast('Password changed'); await start(); }],
  ]);
}
function changePassword() {
  const msg = h('div', { class: 'msg', role: 'alert' });
  const d = sheet(h('form', { onsubmit: async (e) => {
    e.preventDefault();
    msg.textContent = '';
    try { await savePassword(new FormData(e.target)); d.close(); toast('Password changed'); } catch (err) { msg.textContent = err.message; }
  } }, h('h2', {}, 'Change password'), newPasswordFields(), msg,
    h('button', { class: 'primary' }, 'Save password'),
    h('button', { type: 'button', class: 'secondary', onclick: () => d.close() }, 'Cancel')));
}

// ---------- snooze and search ----------
const addDays = (day, n) => { const d = fromIso(day); d.setDate(d.getDate() + n); return iso(d); };
// A snoozed task keeps its due date (so repeats stay put) and hides until the chosen day.
const dueOn = (i) => i.snoozed_until || i.due_date;

async function snooze(item, days) {
  const before = item.snoozed_until;
  item.snoozed_until = addDays(today(), days);
  render();
  try { await run(db.from('items').update({ snoozed_until: item.snoozed_until }).eq('id', item.id)); toast(days === 1 ? 'Moved to tomorrow' : 'Moved to next week'); }
  catch { item.snoozed_until = before; render(); }
  reload();
}

function search() {
  const results = h('div', { class: 'results', role: 'status' });
  let timer, seq = 0;
  const box = h('input', { type: 'search', placeholder: 'Search tasks, events and lists', 'aria-label': 'Search', oninput: () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const q = box.value.trim(), mine = ++seq;
      if (q.length < 2) return results.replaceChildren();
      const found = await run(db.from('items').select('*').ilike('title', `%${q.replace(/[\\%_]/g, '\\$&')}%`).order('created_at', { ascending: false }).limit(30));
      if (mine !== seq) return;
      results.replaceChildren(...found.filter(spaceOf).map((i) => h('button', { type: 'button', class: 'ahead', onclick: () => { d.close(); editItem(i); } },
        h('span', {}, i.title, h('span', { class: 'muted block' }, [spaceLabel(spaceOf(i)), i.due_date && niceDay(i.due_date, { month: 'short', day: 'numeric', year: 'numeric' }), i.done_at && 'Done'].filter(Boolean).join(' · '))))));
      if (!found.length) results.replaceChildren(h('div', { class: 'muted' }, 'No matches.'));
    }, 250);
  } });
  const d = sheet(h('div', { class: 'push' }, h('h2', {}, 'Search'), h('label', { class: 'field' }, box), results,
    h('button', { type: 'button', class: 'secondary', onclick: () => d.close() }, 'Close')));
}

// ---------- shared checklist (packing lists and gift ideas) ----------
function checklist(table, key, item, { title, note, hint, sharing }) {
  const rows = h('div', { class: 'push' });
  const list = () => state[table].filter((r) => r[key] === item.id);
  const change = async (query) => { await run(query); state[table] = await run(db.from(table).select('*').order('created_at')); draw(); render(); };
  const add = (titles) => titles.length && change(db.from(table).insert(titles.map((t) => ({ [key]: item.id, title: t.slice(0, 200), ...(sharing && { shared: who.value === 'shared' }) }))));
  const who = h('select', {}, h('option', { value: 'private' }, 'Only me'), h('option', { value: 'shared' }, 'Shared with household'));
  const input = h('input', { placeholder: hint, 'aria-label': 'Add', maxlength: 1000 });
  function draw() {
    const now = list();
    rows.replaceChildren(...now.map((r) => {
      const box = h('input', { type: 'checkbox', onchange: () => change(db.from(table).update({ checked: box.checked }).eq('id', r.id)) });
      box.checked = r.checked;
      const mine = !sharing || r.user_id === state.user.id;
      return h('div', { class: r.checked ? 'check-line done' : 'check-line' }, h('label', {}, box, h('span', { class: 'title' }, r.title)),
        sharing && (mine
          ? h('button', { type: 'button', class: r.shared ? 'tag on' : 'tag', 'aria-label': `${r.title} is ${r.shared ? 'shared' : 'private'}. Change`, onclick: () => change(db.from(table).update({ shared: !r.shared }).eq('id', r.id)) }, r.shared ? 'Shared' : 'Private')
          : h('span', { class: 'tag' }, `From ${nameOf(r.user_id)}`)),
        mine && h('button', { type: 'button', class: 'icon', 'aria-label': 'Remove ' + r.title, onclick: () => change(db.from(table).delete().eq('id', r.id)) }, '×'));
    }));
    if (!now.length) rows.append(h('div', { class: 'muted' }, 'Nothing here yet.'));
  }
  draw();
  // Earlier trips with a list can be copied, so packing is only typed once.
  const earlier = table === 'packing' ? state.items.filter((i) => i.id !== item.id && state.packing.some((r) => r.trip_id === i.id)) : [];
  const copy = h('select', { onchange: () => {
    const have = new Set(list().map((r) => r.title.toLowerCase()));
    add(state.packing.filter((r) => r.trip_id === copy.value && !have.has(r.title.toLowerCase())).map((r) => r.title));
    copy.value = '';
  } }, h('option', { value: '' }, 'Choose a trip…'), earlier.map((i) => h('option', { value: i.id }, i.title)));
  const d = sheet(h('form', { onsubmit: (e) => { e.preventDefault(); add(splitList(input.value)); input.value = ''; } },
    h('h2', {}, title), note && h('div', { class: 'muted' }, note), rows,
    sharing && h('label', { class: 'field' }, 'Who sees new ideas', who),
    h('div', { class: 'find' }, input, h('button', { class: 'secondary' }, 'Add')),
    earlier.length > 0 && h('label', { class: 'field' }, 'Copy from another trip', copy),
    h('button', { type: 'button', class: 'primary', onclick: () => d.close() }, 'Done')));
}
const packingList = (item) => checklist('packing', 'trip_id', item, { title: `🧳 ${item.title}`, hint: 'Socks, charger, sunscreen' });
const giftIdeas = (item) => checklist('gift_ideas', 'item_id', item, { title: `🎁 ${item.title}`, note: 'Private ideas are only visible to you in the app. Tap a label to change it.', hint: 'Gift idea', sharing: true });
const packedCount = (item) => {
  const rows = state.packing.filter((r) => r.trip_id === item.id);
  return rows.length ? `${rows.filter((r) => r.checked).length}/${rows.length} packed` : null;
};

// ---------- grocery favorites ----------
const favoriteOf = (spaceId, title) => state.favorites.find((f) => f.space_id === spaceId && f.title.toLowerCase() === title.toLowerCase());
async function reloadFavorites() { state.favorites = await run(db.from('favorites').select('*').order('title')); render(); }
async function toggleFavorite(item) {
  const fav = favoriteOf(item.space_id, item.title);
  await run(fav ? db.from('favorites').delete().eq('id', fav.id) : db.from('favorites').insert({ space_id: item.space_id, title: item.title }));
  await reloadFavorites();
}
function favoriteBar(list) {
  if (list.kind !== 'grocery') return null;
  const open = new Set(state.items.filter((i) => i.space_id === list.id && !i.done_at).map((i) => i.title.toLowerCase()));
  const all = state.favorites.filter((f) => f.space_id === list.id);
  if (!all.length) return h('div', { class: 'muted' }, 'Tap ☆ on an item to keep it as a favorite.');
  return h('div', { class: 'chips', 'aria-label': 'Add a favorite' },
    all.filter((f) => !open.has(f.title.toLowerCase())).map((f) => h('button', { class: 'pill', onclick: () => addMany(list.id, [f.title]) }, `+ ${f.title}`)),
    h('button', { class: 'textbtn', onclick: () => {
      const d = sheet(h('div', { class: 'push' }, h('h2', {}, 'Favorites'),
        all.map((f) => h('button', { type: 'button', class: 'secondary', onclick: async (e) => {
          e.target.remove();
          await run(db.from('favorites').delete().eq('id', f.id));
          await reloadFavorites();
        } }, `Remove ${f.title}`)),
        h('button', { type: 'button', class: 'primary', onclick: () => d.close() }, 'Done')));
    } }, 'Edit'));
}

// ---------- meal planner ----------
const mealOn = (day) => state.meals.find((m) => m.day === day);

async function addToGroceries(text, people = prefs.people) {
  const list = listSpaces().find((s) => s.kind === 'grocery');
  if (!list) return toast('No grocery list found.');
  const base = (t) => t.toLowerCase().replace(/ ×\d+$/, '');
  const have = new Set(state.items.filter((i) => i.space_id === list.id && !i.done_at).map((i) => base(i.title)));
  const titles = shoppingList(text, people).filter((t) => !have.has(base(t)) && have.add(base(t)));
  if (!titles.length) return toast('Those are already on the list.');
  await addMany(list.id, titles);
  toast(`Added ${titles.length} to ${list.name}`);
}

function editMeal(day) {
  const meal = mealOn(day);
  const name = h('input', { value: meal?.name || '', maxlength: 200, required: true, placeholder: 'Tacos' });
  const ingredients = h('textarea', { rows: 6, maxlength: 3000, placeholder: 'One per line, or separated by commas' });
  ingredients.value = meal?.ingredients || '';
  let people = meal?.people || prefs.people;
  const prices = priceBox(() => ingredients.value, () => people);
  ingredients.addEventListener('change', prices.draw);
  const reloadMeals = async () => { state.meals = await run(db.from('meals').select('*')); render(); };
  const save = async () => {
    await run(db.from('meals').upsert({ day, name: name.value.trim(), ingredients: ingredients.value.trim(), people }));
    await reloadMeals();
  };
  const form = h('form', { onsubmit: async (e) => { e.preventDefault(); await save(); d.close(); } },
    h('h2', {}, niceDay(day, { weekday: 'long', month: 'short', day: 'numeric' })),
    h('label', { class: 'field' }, 'Dinner', name),
    h('label', { class: 'field' }, 'People eating', peopleInput(people, (n) => { people = n; prices.draw(); })),
    h('label', { class: 'field' }, 'Ingredients', ingredients),
    prices.box,
    h('button', { class: 'primary' }, 'Save'),
    h('button', { type: 'button', class: 'secondary', onclick: async () => {
      if (!form.reportValidity()) return;
      await save(); await addToGroceries(ingredients.value, people); d.close();
    } }, 'Save and add ingredients to Groceries'),
    h('button', { type: 'button', class: 'secondary', onclick: () => { d.close(); browseIdeas(day); } }, 'Browse meal ideas'),
    h('button', { type: 'button', class: 'secondary', onclick: () => d.close() }, 'Cancel'),
    meal && h('button', { type: 'button', class: 'danger', onclick: async () => {
      await run(db.from('meals').delete().eq('day', day)); d.close(); await reloadMeals();
    } }, 'Remove'));
  const d = sheet(form);
}

const mealLine = (day, label) => {
  const meal = mealOn(day);
  return h('button', { class: 'ahead', onclick: () => editMeal(day) }, h('b', {}, label), h('span', { class: meal ? '' : 'muted' }, meal ? meal.name : 'Plan dinner'));
};

// ---------- bills ----------
const money = (n) => Number(n).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

// What is due in the month on screen, counting repeats that have not been created yet.
function billSummary(month) {
  const bills = state.items.filter((i) => isTaskItem(i) && i.kind === 'bill' && i.due_date);
  const due = bills.filter((i) => i.due_date.startsWith(month)).map((i) => ({ amount: i.amount, paid: !!i.done_at }));
  const [y, m] = month.split('-').map(Number);
  for (const b of bills.filter((i) => i.repeat && !i.done_at)) {
    for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) {
      const day = `${month}-${pad(d)}`;
      if (day > b.due_date && occursOn(b, day)) due.push({ amount: b.amount, paid: false });
    }
  }
  if (!due.length) return null;
  const sum = (list) => list.reduce((t, x) => t + Number(x.amount || 0), 0);
  const unknown = due.filter((x) => x.amount == null).length;
  return h('section', { class: 'card' },
    h('b', {}, `Bills in ${niceDay(month + '-01', { month: 'long' })}: ${money(sum(due))}`),
    h('div', { class: 'muted' }, `Paid ${money(sum(due.filter((x) => x.paid)))} · Still due ${money(sum(due.filter((x) => !x.paid)))}`
      + (unknown ? ` · ${unknown} without an amount` : '')));
}
