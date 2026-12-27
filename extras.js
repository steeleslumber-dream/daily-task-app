// Payday countdown, who owes whom, savings goals, grocery sections, recent activity and backup.

// ---------- payday ----------
const FREQUENCY = { weekly: 'Every week', biweekly: 'Every 2 weeks', semimonthly: 'Twice a month', monthly: 'Once a month' };
const myPayday = () => state.paydays.find((p) => p.user_id === state.user.id);

// The first payday after today, counting forward from the date that was entered.
function nextPayday(p) {
  if (p.frequency === 'semimonthly') {
    const days = [fromIso(p.next_day).getDate(), p.second_day || 1];
    const now = fromIso(today());
    const options = [0, 1].flatMap((n) => days.map((d) => iso(new Date(now.getFullYear(), now.getMonth() + n, Math.min(d, new Date(now.getFullYear(), now.getMonth() + n + 1, 0).getDate())))));
    return options.filter((d) => d > today() && d >= p.next_day).sort()[0] || p.next_day;
  }
  let day = p.next_day;
  for (let n = 1; day <= today(); n++) day = nthDate(p.next_day, p.frequency, n);
  return day;
}

// Your own unpaid bills that fall before a date, and shared ones that nobody is set to pay.
function dueBefore(end) {
  const month = today().slice(0, 7);
  const months = [...new Set([month, addDays(today(), 31).slice(0, 7), end.slice(0, 7)])];
  const earlier = allBills().filter((b) => !b.done_at && (!b.due_date || b.due_date < `${month}-01`)).map((b) => ({ bill: b, day: b.due_date || today() }));
  const open = [...earlier, ...months.flatMap(monthBills)].filter((x) => x.day < end && (x.expected || !isPaid(x.bill)));
  const out = { list: [], mine: 0, unclaimed: 0 };
  for (const x of open) {
    const b = x.bill, space = spaceOf(b), amount = Number(b.amount || 0);
    if (!space) continue;
    if (b.split) {
      const part = shareOf(b, state.user.id) - paidBy(x, state.user.id);
      if (part > 0) { out.mine += part; out.list.push({ ...x, part }); }
    } else if (b.assigned_to ? b.assigned_to === state.user.id : !space.shared && space.owner_id === state.user.id) {
      out.mine += amount; out.list.push({ ...x, part: amount });
    } else if (!b.assigned_to && space.shared) out.unclaimed += amount;
  }
  out.list.sort((a, b) => a.day.localeCompare(b.day));
  return out;
}

function editPayday() {
  const old = myPayday();
  const often = h('select', { onchange: () => sync() }, Object.entries(FREQUENCY).map(([v, label]) => h('option', { value: v }, label)));
  often.value = old?.frequency || 'biweekly';
  const next = h('input', { type: 'date', required: true, value: old ? nextPayday(old) : '' });
  const second = h('input', { type: 'number', min: 1, max: 31, inputmode: 'numeric', value: old?.second_day || '' });
  const secondField = h('label', { class: 'field' }, 'Other payday (day of the month)', second);
  const sync = () => { secondField.hidden = often.value !== 'semimonthly'; second.required = !secondField.hidden; };
  sync();
  const d = sheet(h('form', { onsubmit: async (e) => {
    e.preventDefault();
    await run(db.from('paydays').upsert({ user_id: state.user.id, frequency: often.value, next_day: next.value, second_day: often.value === 'semimonthly' ? Number(second.value) : null }));
    state.paydays = await run(db.from('paydays').select('*'));
    d.close(); render();
  } },
    h('h2', {}, 'My payday'),
    h('label', { class: 'field' }, 'How often', often),
    h('label', { class: 'field' }, 'Next payday', next),
    secondField,
    h('button', { class: 'primary' }, 'Save'),
    h('button', { type: 'button', class: 'secondary', onclick: () => d.close() }, 'Cancel')));
}

function paydayCard() {
  const p = myPayday();
  if (!p) return h('section', { class: 'card' }, h('b', {}, 'Left until payday'),
    h('div', { class: 'muted' }, 'Add your payday to see what is left after the bills due before it.'),
    h('button', { class: 'secondary', onclick: editPayday }, 'Set my payday'));
  const day = nextPayday(p);
  const due = dueBefore(day);
  const balance = bank?.linked && bank.account_id && navigator.onLine ? bank.available ?? bank.balance : null;
  const line = (label, value) => h('div', { class: 'line' }, h('span', {}, label), h('b', {}, value));
  return h('section', { class: 'card payday' },
    h('div', { class: 'muted' }, `${balance === null ? 'Bills due before payday' : 'Left until payday'} · ${niceDay(day)}`),
    h('b', { class: balance !== null && balance - due.mine < 0 ? 'balance short' : 'balance' }, money(balance === null ? due.mine : balance - due.mine)),
    balance !== null && line(bank.available == null ? 'Bank balance' : 'Available in bank', money(balance)),
    balance !== null && line('Your bills before then', `− ${money(due.mine)}`),
    due.list.slice(0, 6).map((x) => h('small', { class: 'muted' }, `${x.bill.title} · ${niceDay(x.day)} · ${x.bill.amount == null ? 'no amount' : money(x.part)}`)),
    due.list.length > 6 && h('small', { class: 'muted' }, `and ${due.list.length - 6} more`),
    due.unclaimed > 0 && h('small', { class: 'muted' }, `Not counted: ${money(due.unclaimed)} of shared bills with no one set to pay.`),
    h('button', { class: 'textbtn', onclick: editPayday }, 'Change payday'));
}

// ---------- who owes whom ----------
// Positive means they owe you.
function owedBy(other) {
  const me = state.user.id;
  let cents = 0;
  for (const b of allBills()) {
    if (!b.done_at || !b.split || !b.paid_by) continue;
    // A part already marked paid went to the biller, so it is not owed back.
    if (b.paid_by === me && !hasPaid(b, other)) cents += Math.round(shareOf(b, other) * 100);
    if (b.paid_by === other && !hasPaid(b, me)) cents -= Math.round(shareOf(b, me) * 100);
  }
  for (const s of state.settlements) {
    if (s.from_user === other && s.to_user === me) cents -= Math.round(s.amount * 100);
    if (s.from_user === me && s.to_user === other) cents += Math.round(s.amount * 100);
  }
  return cents / 100;
}

function settleUp(other, owed) {
  const amount = h('input', { type: 'number', min: '0.01', step: '0.01', max: '9999999', inputmode: 'decimal', required: true, value: Math.abs(owed).toFixed(2) });
  const d = sheet(h('form', { onsubmit: async (e) => {
    e.preventDefault();
    await run(db.from('settlements').insert({ from_user: owed > 0 ? other : state.user.id, to_user: owed > 0 ? state.user.id : other, amount: Number(amount.value) }));
    state.settlements = await run(db.from('settlements').select('*'));
    d.close(); render();
  } },
    h('h2', {}, 'Settle up'),
    h('div', { class: 'muted' }, owed > 0 ? `${nameOf(other)} paid you back` : `You paid ${nameOf(other)} back`),
    h('label', { class: 'field' }, 'Amount ($)', amount),
    h('div', { class: 'muted' }, 'This only records it. No money is moved.'),
    h('button', { class: 'primary' }, 'Record payment'),
    h('button', { type: 'button', class: 'secondary', onclick: () => d.close() }, 'Cancel')));
}

function owedCards() {
  return state.members.filter((m) => m.user_id !== state.user.id).map((m) => {
    const owed = owedBy(m.user_id);
    const used = state.settlements.length || allBills().some((b) => b.paid_by && b.split);
    if (!used) return null;
    return h('section', { class: 'card owed' },
      h('div', { class: 'line' }, h('span', {}, !owed ? `You and ${m.display_name} are square` : owed > 0 ? `${m.display_name} owes you` : `You owe ${m.display_name}`),
        owed !== 0 && h('b', {}, money(Math.abs(owed)))),
      owed !== 0 && h('button', { class: 'secondary', onclick: () => settleUp(m.user_id, owed) }, 'Settle up'));
  });
}

// ---------- savings goals ----------
function editGoal(goal = {}) {
  const title = h('input', { maxlength: 100, required: true, value: goal.title || '', placeholder: 'Vacation' });
  const target = h('input', { type: 'number', min: '0.01', max: '9999999', step: '0.01', inputmode: 'decimal', required: true, value: goal.target ?? '' });
  const saved = h('input', { type: 'number', min: 0, max: '9999999', step: '0.01', inputmode: 'decimal', value: goal.saved ?? '' });
  const due = h('input', { type: 'date', value: goal.due || '' });
  const shared = h('input', { type: 'checkbox' });
  shared.checked = !!goal.shared;
  const owner = !goal.id || goal.created_by === state.user.id;
  const done = async (query) => { await run(query); state.goals = await run(db.from('goals').select('*')); d.close(); render(); };
  const d = sheet(h('form', { onsubmit: async (e) => {
    e.preventDefault();
    if (!title.value.trim()) return;
    const change = { title: title.value.trim(), target: Number(target.value), saved: Number(saved.value || 0), due: due.value || null, shared: shared.checked };
    await done(goal.id ? db.from('goals').update(change).eq('id', goal.id) : db.from('goals').insert(change));
  } },
    h('h2', {}, goal.id ? 'Edit goal' : 'New savings goal'),
    h('label', { class: 'field' }, 'Saving for', title),
    h('label', { class: 'field' }, 'Goal ($)', target),
    h('label', { class: 'field' }, 'Saved so far ($)', saved),
    h('label', { class: 'field' }, 'Needed by (optional)', due),
    owner && state.members.length > 1 && h('label', {}, shared, ' Share with the household'),
    h('button', { class: 'primary' }, 'Save'),
    h('button', { type: 'button', class: 'secondary', onclick: () => d.close() }, 'Cancel'),
    goal.id && owner && h('button', { type: 'button', class: 'danger', onclick: async () => {
      if (confirm(`Delete "${goal.title}"?`)) await done(db.from('goals').delete().eq('id', goal.id));
    } }, 'Delete')));
}

function addSavings(goal) {
  const amount = h('input', { type: 'number', step: '0.01', min: '-9999999', max: '9999999', inputmode: 'decimal', required: true });
  const d = sheet(h('form', { onsubmit: async (e) => {
    e.preventDefault();
    const total = Math.max(0, Math.round((Number(goal.saved) + Number(amount.value)) * 100) / 100);
    await run(db.from('goals').update({ saved: total }).eq('id', goal.id));
    state.goals = await run(db.from('goals').select('*'));
    d.close(); render();
  } },
    h('h2', {}, goal.title),
    h('label', { class: 'field' }, 'Amount to add ($, use a minus to take out)', amount),
    h('button', { class: 'primary' }, 'Add'),
    h('button', { type: 'button', class: 'secondary', onclick: () => d.close() }, 'Cancel')));
}

function goalsBlock() {
  return [h('h2', {}, 'Savings goals'),
    state.goals.map((g) => {
      const left = Math.max(0, g.target - g.saved);
      const months = g.due ? Math.max(1, Math.ceil((fromIso(g.due) - fromIso(today())) / (864e5 * 30.44))) : 0;
      const hint = !left ? 'Goal reached 🎉' : g.due ? (g.due < today() ? `${money(left)} to go · date passed` : `${money(left / months)} a month gets you there by ${niceDay(g.due, { month: 'short', day: 'numeric', year: 'numeric' })}`) : `${money(left)} to go`;
      return h('section', { class: 'card goal' },
        h('div', { class: 'meter' },
          h('div', { class: 'line' }, h('span', {}, g.title + (g.shared ? ' · shared' : '')), h('b', {}, `${money(g.saved)} of ${money(g.target)}`)),
          h('div', { class: 'bar' }, h('i', { style: `width:${Math.min(100, (g.saved / g.target) * 100)}%` })),
          h('small', { class: 'muted' }, hint)),
        h('div', { class: 'find' }, h('button', { class: 'secondary', onclick: () => addSavings(g) }, 'Add money'), h('button', { class: 'textbtn', onclick: () => editGoal(g) }, 'Edit')));
    }),
    h('button', { class: 'secondary', onclick: () => editGoal() }, '+ New goal')];
}

// ---------- grocery sections ----------
const SECTIONS = ['Produce', 'Meat and seafood', 'Dairy and eggs', 'Bakery', 'Frozen', 'Pantry', 'Snacks and drinks', 'Household and personal', 'Other'];
// Checked in this order, so "peanut butter" is pantry and "ice cream" is frozen.
const SECTION_WORDS = [
  ['Frozen', 'frozen|ice cream|popsicle|waffle|pizza roll|tater tot|fries'],
  ['Household and personal', 'paper|towel|toilet|tissue|napkin|detergent|soap|shampoo|conditioner|toothpaste|toothbrush|deodorant|trash|garbage|foil|wrap|bag|cleaner|bleach|sponge|diaper|wipe|battery|batteries|bulb|razor|lotion|floss|litter|dog food|cat food'],
  ['Pantry', 'peanut butter|sauce|broth|stock|soup|canned|can of|oil|vinegar|black pepper|spice|seasoning|powder|salt|sugar|flour|pasta|spaghetti|noodle|rice|bean|lentil|cereal|oat|syrup|honey|jam|jelly|mayo|mustard|ketchup|dressing|salsa|tuna|coffee|tea|baking|mix'],
  ['Snacks and drinks', 'chip|cracker|cookie|candy|chocolate|pretzel|popcorn|granola bar|nut|soda|pop|juice|water|beer|wine|drink|gatorade'],
  ['Bakery', 'bread|bun|roll|bagel|tortilla|muffin|croissant|cake|pie|donut|pita|naan'],
  ['Meat and seafood', 'beef|chicken|pork|turkey|sausage|bacon|ham|steak|brat|hot dog|meat|fish|salmon|shrimp|cod|tilapia|deli|pepperoni|ribs'],
  ['Dairy and eggs', 'milk|egg|cheese|butter|yogurt|yoghurt|cream|creamer|cottage|margarine|mozzarella|cheddar|parmesan'],
  ['Produce', 'apple|banana|orange|grape|berry|berries|strawberr|blueberr|raspberr|lemon|lime|melon|watermelon|peach|pear|pineapple|mango|avocado|tomato|potato|onion|garlic|lettuce|spinach|kale|salad|carrot|celery|cucumber|pepper|broccoli|cauliflower|corn|mushroom|zucchini|squash|cabbage|herb|cilantro|parsley|basil|ginger|fruit|vegetable|veggie'],
].map(([section, words]) => [section, new RegExp(`\\b(${words})(s|es|ies)?\\b`, 'i')]);
const sectionOf = (title) => SECTION_WORDS.find(([, re]) => re.test(title))?.[0] || 'Other';

function groceryRows(items) {
  return SECTIONS.flatMap((section) => {
    const here = items.filter((i) => sectionOf(i.title) === section);
    return here.length ? [h('h2', { class: 'aisle' }, section), ...here.map((i) => row(i))] : [];
  });
}

// ---------- recent activity ----------
function activity(days) {
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const out = [];
  for (const i of state.items) {
    const space = spaceOf(i);
    if (!space?.shared) continue;
    if (i.created_by && i.created_at >= since) out.push({ at: i.created_at, who: i.created_by, verb: 'added', what: i.title, where: space.name });
    if (i.done_by && i.done_at >= since) out.push({ at: i.done_at, who: i.done_by, verb: i.kind === 'bill' ? 'paid' : space.kind === 'tasks' ? 'finished' : 'checked off', what: i.title, where: space.name });
  }
  for (const c of state.chores) if (c.last_done_by && c.last_done_at >= since) out.push({ at: c.last_done_at, who: c.last_done_by, verb: 'did', what: c.title, where: 'Chores' });
  return out.sort((a, b) => b.at.localeCompare(a.at));
}
const activityLine = (e) => h('div', { class: 'did' }, h('span', {}, `${e.who === state.user.id ? 'You' : nameOf(e.who)} ${e.verb} ${e.what}`),
  h('small', { class: 'muted' }, `${e.where} · ${niceDay(iso(new Date(e.at)))}`));

function activityBlock() {
  if (state.members.length < 2) return null;
  const theirs = activity(3).filter((e) => e.who !== state.user.id);
  if (!theirs.length) return null;
  return [h('h2', {}, 'Recent activity'), h('section', { class: 'card' }, theirs.slice(0, 4).map(activityLine),
    h('button', { class: 'textbtn', onclick: () => {
      const d = sheet(h('div', { class: 'push' }, h('h2', {}, 'Last two weeks'), h('div', { class: 'results' }, activity(14).slice(0, 80).map(activityLine)),
        h('button', { class: 'primary', onclick: () => d.close() }, 'Close')));
    } }, 'See all'))];
}

// ---------- backup ----------
// Everything you are allowed to see, read straight from the server.
async function backupData() {
  const client = Object.getPrototypeOf(db);
  const out = { app: 'Daily', saved_at: new Date().toISOString() };
  for (const table of SYNCED) {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await client.from(table).select('*').range(from, from + 999);
      if (error) throw new Error(error.message);
      rows.push(...data);
      if (data.length < 1000) break;
    }
    out[table] = rows;
  }
  return out;
}

async function backup() {
  if (!navigator.onLine) return toast('Connect to the internet to make a backup.');
  let text;
  try { await db.flush(); text = JSON.stringify(await backupData(), null, 2); }
  catch { return toast('The backup did not finish. Try again.'); }
  const name = `daily-backup-${today()}.json`;
  const file = new File([text], name, { type: 'application/json' });
  const d = sheet(h('div', { class: 'push' }, h('h2', {}, 'Backup ready'),
    h('div', { class: 'muted' }, 'The file holds your private information, so keep it somewhere safe.'),
    // A second tap, because a phone only opens its share menu straight from a tap.
    h('button', { class: 'primary', onclick: async () => {
      if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); d.close(); } catch {} return; }
      const link = h('a', { href: URL.createObjectURL(file), download: name });
      document.body.append(link); link.click(); link.remove();
      d.close();
    } }, 'Save file'),
    h('button', { class: 'secondary', onclick: () => d.close() }, 'Cancel')));
}
