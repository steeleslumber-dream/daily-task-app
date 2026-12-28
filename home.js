// Chores, the monthly money view and the household's own recipes.
const reloadTable = async (table) => { state[table] = await run(db.from(table).select('*').order('created_at')); render(); };

// ---------- chores ----------
const EVERY = { daily: 'Every day', weekly: 'Every week', biweekly: 'Every 2 weeks', monthly: 'Every month', quarterly: 'Every 3 months' };
const nextChoreDay = (repeat, from) => ({ daily: () => addDays(from, 1), weekly: () => addDays(from, 7), biweekly: () => addDays(from, 14),
  monthly: () => nthDate(from, 'monthly', 1), quarterly: () => nthDate(from, 'monthly', 3) }[repeat]());
const choresDue = () => state.chores.filter((c) => c.next_due <= today()).sort((a, b) => a.next_due.localeCompare(b.next_due));

async function finishChore(chore) {
  const other = state.members.find((m) => m.user_id !== chore.assignee);
  const change = { last_done_at: new Date().toISOString(), last_done_by: state.user.id, next_due: nextChoreDay(chore.repeat, today()),
    assignee: chore.rotate && chore.assignee && other ? other.user_id : chore.assignee };
  await run(db.from('chores').update(change).eq('id', chore.id));
  await reloadTable('chores');
  toast(change.assignee && change.assignee !== chore.assignee ? `Done. ${nameOf(change.assignee)} is up next.` : `Done. Next ${niceDay(change.next_due)}.`);
}

function editChore(chore) {
  const c = chore || { title: '', repeat: 'weekly', next_due: today(), assignee: state.user.id, rotate: state.members.length > 1, notify: false };
  const title = h('input', { value: c.title, maxlength: 200, required: true, placeholder: 'Take out the trash' });
  const repeat = h('select', {}, Object.entries(EVERY).map(([k, v]) => h('option', { value: k }, v)));
  repeat.value = c.repeat;
  const due = h('input', { type: 'date', value: c.next_due, required: true });
  const who = h('select', {}, h('option', { value: '' }, 'Either of us'), state.members.map((m) => h('option', { value: m.user_id }, m.display_name)));
  who.value = c.assignee || '';
  const rotate = h('input', { type: 'checkbox' });
  rotate.checked = c.rotate;
  const at = h('input', { type: 'time', value: (c.remind_time || '09:00').slice(0, 5) });
  const atField = h('label', { class: 'field' }, 'Remind at', at);
  const notify = h('input', { type: 'checkbox', onchange: () => { atField.hidden = !notify.checked; } });
  notify.checked = !!c.notify;
  atField.hidden = !notify.checked;
  const d = sheet(h('form', { onsubmit: async (e) => {
    e.preventDefault();
    const row = { title: title.value.trim(), repeat: repeat.value, next_due: due.value, assignee: who.value || null, rotate: rotate.checked, notify: notify.checked, remind_time: at.value || '09:00' };
    await run(chore ? db.from('chores').update(row).eq('id', chore.id) : db.from('chores').insert(row));
    d.close(); await reloadTable('chores');
  } },
    h('h2', {}, chore ? 'Edit chore' : 'New chore'),
    h('label', { class: 'field' }, 'Chore', title),
    h('label', { class: 'field' }, 'How often', repeat),
    h('label', { class: 'field' }, 'Next due', due),
    h('label', { class: 'field' }, 'Whose turn', who),
    h('label', { class: 'check-line' }, h('span', {}, rotate, ' Take turns each time')),
    h('label', { class: 'check-line' }, h('span', {}, notify, ' Send a notification')),
    atField,
    h('button', { class: 'primary' }, 'Save'),
    h('button', { type: 'button', class: 'secondary', onclick: () => d.close() }, 'Cancel'),
    chore && h('button', { type: 'button', class: 'danger', onclick: async () => {
      await run(db.from('chores').delete().eq('id', chore.id)); d.close(); await reloadTable('chores');
    } }, 'Delete')));
}

function choreRow(c) {
  const late = c.next_due < today(), due = c.next_due <= today();
  const when = due ? (late ? `Overdue since ${niceDay(c.next_due)}` : 'Due today') : `Due ${niceDay(c.next_due)}`;
  return h('div', { class: late ? 'row late' : 'row' },
    h('button', { class: 'check', style: 'color:var(--accent);--c:var(--accent)', 'aria-label': `Mark ${c.title} done`, onclick: () => finishChore(c) }, h('span', {})),
    h('button', { class: 'line-body', onclick: () => editChore(c) }, h('span', { class: 'title' }, c.title),
      h('small', {}, [when, c.assignee ? nameOf(c.assignee) : 'Either of us', EVERY[c.repeat], c.notify && '🔔 ' + new Date(`2000-01-01T${c.remind_time || '09:00'}`).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })].filter(Boolean).join(' · '))));
}
function choresBody() {
  const sorted = [...state.chores].sort((a, b) => a.next_due.localeCompare(b.next_due));
  return [
    h('button', { class: 'primary', onclick: () => editChore() }, '+ Add chore'),
    sorted.map(choreRow),
    !sorted.length && h('div', { class: 'empty' }, 'No chores yet. Try trash day, laundry or cleaning the bathroom.'),
  ];
}

// ---------- money ----------
const SPENDING = ['Groceries', 'Dining out', 'Gas', 'Household', 'Fun', 'Other'];
// Money is private unless everyone in the household has agreed to combine it.
const combined = () => state.members.length > 1 && state.members.every((m) => m.share_money);
const showingAll = () => state.moneyAll && combined();
const mineOnly = (rows, key) => showingAll() ? rows : rows.filter((r) => r[key] === state.user.id);
function budgetFor(category) {
  const found = mineOnly(state.budgets, 'user_id').filter((b) => b.category === category);
  return found.length ? found.reduce((a, b) => a + Number(b.amount), 0) : null;
}
const myBudget = (category) => { const b = state.budgets.find((x) => x.category === category && x.user_id === state.user.id); return b ? Number(b.amount) : null; };
// Mine: bills I am set to pay, and bills on my private lists. Household: bills on shared lists only.
function billCounts(bill) {
  const space = spaceOf(bill);
  if (!space) return false;
  if (showingAll()) return space.shared;
  if (bill.split) return !!bill.split.shares[state.user.id];
  return bill.assigned_to ? bill.assigned_to === state.user.id : !space.shared && space.owner_id === state.user.id;
}

async function setShareMoney(on) {
  if (!navigator.onLine) return toast('Connect to the internet to change this.');
  await run(db.from('members').update({ share_money: on }).eq('user_id', state.user.id));
  state.members = await run(db.from('members').select('user_id,display_name,share_money'));
  state.me = state.members.find((m) => m.user_id === state.user.id) || state.me;
  if (!on) state.moneyAll = false;
  render();
}
function shareCard() {
  const me = state.members.find((m) => m.user_id === state.user.id);
  const others = state.members.filter((m) => m.user_id !== state.user.id);
  if (!others.length) return h('div', { class: 'muted' }, 'Your money is private. Once someone joins your household, you can both choose to combine it.');
  const names = others.map((m) => m.display_name).join(' and ');
  const waiting = others.filter((m) => !m.share_money).map((m) => m.display_name).join(' and ');
  const box = h('input', { type: 'checkbox', onchange: () => setShareMoney(box.checked) });
  box.checked = !!me?.share_money;
  return h('section', { class: 'card' },
    h('label', { class: 'check-line' }, h('span', {}, box, ' Combine my money with ' + names)),
    h('div', { class: 'muted' }, combined() ? 'Combined: you can each see the other’s spending and budgets. Untick to stop.'
      : me?.share_money ? `Waiting for ${waiting} to agree. Your money stays private until then.`
      : others.every((m) => m.share_money) ? `${names} agreed. Tick the box to combine.`
      : 'Your money is private. It combines only if you both tick this box.'));
}

function addSpending(category = 'Groceries') {
  const amount = h('input', { type: 'number', min: '0.01', max: '100000', step: '0.01', inputmode: 'decimal', required: true });
  const what = h('select', {}, SPENDING.map((c) => h('option', { value: c }, c)));
  what.value = category;
  const day = h('input', { type: 'date', value: today(), required: true });
  const note = h('input', { maxlength: 200, placeholder: 'ALDI run' });
  const d = sheet(h('form', { onsubmit: async (e) => {
    e.preventDefault();
    await run(db.from('spending').insert({ day: day.value, amount: +amount.value, category: what.value, note: note.value.trim() }));
    d.close(); await reloadTable('spending'); toast(`Saved ${money(+amount.value)}`);
  } },
    h('h2', {}, 'Add spending'),
    h('label', { class: 'field' }, 'Amount', amount),
    h('label', { class: 'field' }, 'Category', what),
    h('label', { class: 'field' }, 'Date', day),
    h('label', { class: 'field' }, 'Note', note),
    h('button', { class: 'primary' }, 'Save'),
    h('button', { type: 'button', class: 'secondary', onclick: () => d.close() }, 'Cancel')));
}

function editBudgets() {
  const inputs = ['Bills', ...SPENDING].map((c) => [c, h('input', { type: 'number', min: 0, max: '1000000', step: '1', inputmode: 'decimal', value: myBudget(c) ?? '' })]);
  const d = sheet(h('form', { onsubmit: async (e) => {
    e.preventDefault();
    for (const [category, input] of inputs) {
      if (input.value !== '') await run(db.from('budgets').upsert({ user_id: state.user.id, category, amount: +input.value }));
      else if (myBudget(category) !== null) await run(db.from('budgets').delete().eq('user_id', state.user.id).eq('category', category));
    }
    d.close(); state.budgets = await run(db.from('budgets').select('*')); render();
  } },
    h('h2', {}, 'My monthly budget'),
    h('div', { class: 'muted' }, 'Leave a box empty for no limit.'),
    inputs.map(([c, input]) => h('label', { class: 'field' }, c, input)),
    h('button', { class: 'primary' }, 'Save'),
    h('button', { type: 'button', class: 'secondary', onclick: () => d.close() }, 'Cancel')));
}

function meter(label, spent, budget, note) {
  const over = budget !== null && spent > budget;
  const share = budget ? Math.min(100, (spent / budget) * 100) : 0;
  return h('div', { class: over ? 'meter over' : 'meter' },
    h('div', { class: 'line' }, h('span', {}, label), h('b', {}, budget === null ? money(spent) : `${money(spent)} of ${money(budget)}`)),
    budget !== null && h('div', { class: 'bar' }, h('i', { style: `width:${share}%` })),
    over && h('small', {}, `Over by ${money(spent - budget)}`),
    note && h('small', { class: 'muted' }, note));
}

function moneyBody(month, shift) {
  const entries = mineOnly(state.spending, 'created_by').filter((s) => s.day.startsWith(month)).sort((a, b) => b.day.localeCompare(a.day));
  const sum = (list) => list.reduce((a, s) => a + Number(s.amount), 0);
  const all = monthBills(month);
  const bills = all.filter((x) => billCounts(x.bill));
  const unclaimed = showingAll() ? 0 : total(all.filter((x) => !x.bill.assigned_to && !x.bill.split && spaceOf(x.bill)?.shared).map((x) => x.bill));
  // On your own page a split bill counts only your part.
  const counted = (x) => x.bill.split && !showingAll() ? shareOf(x.bill, state.user.id) : Number(x.bill.amount || 0);
  const billTotal = bills.reduce((a, x) => a + counted(x), 0);
  const billPaid = bills.reduce((a, x) => a + (x.bill.split && !showingAll() ? paidBy(x, state.user.id) : !x.expected && isPaid(x.bill) ? Number(x.bill.amount || 0) : 0), 0);
  const spent = sum(entries) + billTotal;
  const limits = ['Bills', ...SPENDING].map(budgetFor).filter((b) => b !== null);
  const budget = limits.length ? limits.reduce((a, b) => a + b, 0) : null;
  return [
    !showingAll() && bankCard(),
    !showingAll() && paydayCard(),
    owedCards(),
    combined() && h('nav', { class: 'pills' }, ['Mine', 'Household'].map((n) => pill(n, state.moneyAll === (n === 'Household'), () => { state.moneyAll = n === 'Household'; render(); }))),
    h('section', { class: 'card' },
      h('div', { class: 'month' },
        h('button', { class: 'icon', 'aria-label': 'Previous month', onclick: shift(-1) }, '‹'),
        h('b', {}, niceDay(month + '-01', { month: 'long', year: 'numeric' })),
        h('button', { class: 'icon', 'aria-label': 'Next month', onclick: shift(1) }, '›')),
      meter('This month', spent, budget, budget !== null && spent <= budget ? `${money(budget - spent)} left` : null)),
    h('div', { class: 'find' },
      h('button', { class: 'primary', onclick: () => addSpending() }, '+ Add spending'),
      h('button', { class: 'secondary', onclick: editBudgets }, showingAll() ? 'My budget' : 'Set budget')),
    h('section', { class: 'card' },
      meter('Bills', billTotal, budgetFor('Bills'), billTotal ? `${money(billPaid)} paid so far` : null),
      SPENDING.map((c) => [c, sum(entries.filter((s) => s.category === c))])
        .filter(([c, n]) => n || budgetFor(c) !== null)
        .map(([c, n]) => meter(c, n, budgetFor(c))),
      h('small', { class: 'muted' }, showingAll() ? 'Bills on private lists are not included.'
        : `Bills count when you are set to pay them or they are on your private lists. Split bills count your part.${unclaimed ? ` ${money(unclaimed)} of shared bills has no one set to pay.` : ''}`)),
    entries.length > 0 && h('h2', {}, 'Spending'),
    entries.map((s) => h('div', { class: 'row' },
      h('div', { class: 'line-body' }, h('span', { class: 'title' }, s.note || s.category),
        h('small', {}, [niceDay(s.day), s.category, s.created_by !== state.user.id && nameOf(s.created_by)].filter(Boolean).join(' · '))),
      h('b', {}, money(s.amount)),
      s.created_by === state.user.id && h('button', { class: 'icon', 'aria-label': 'Delete', onclick: async () => {
        if (!confirm(`Delete ${money(s.amount)}?`)) return;
        await run(db.from('spending').delete().eq('id', s.id)); await reloadTable('spending');
      } }, '×'))),
    goalsBlock(),
    shareCard(),
  ];
}

// ---------- our recipes ----------
const FRACTIONS = { 0.25: '1/4', 0.33: '1/3', 0.5: '1/2', 0.67: '2/3', 0.75: '3/4' };
function amountText(n) {
  const whole = Math.floor(n + 0.02), rest = n - whole;
  if (rest < 0.08) return String(whole || Math.round(n * 100) / 100);
  const near = Object.keys(FRACTIONS).find((f) => Math.abs(f - rest) < 0.05);
  return near ? `${whole ? whole + ' ' : ''}${FRACTIONS[near]}` : String(Math.round(n * 10) / 10);
}
// "1 1/2 cups milk" for 4 becomes "2 1/4 cups milk" for 6. Lines that do not start with a number stay as they are.
function scaleLine(line, factor) {
  return line.replace(/^(\d+\s+\d+\/\d+|\d+\/\d+|\d*\.?\d+)/, (text) => {
    const value = text.split(/\s+/).reduce((a, part) => { const [x, y] = part.split('/'); return a + (y ? x / y : +x); }, 0);
    return Number.isFinite(value) ? amountText(value * factor) : text;
  });
}
const recipeLines = (recipe, people) => recipe.ingredients.split('\n').filter(Boolean).map((l) => scaleLine(l, people / recipe.servings)).join('\n');
const recipeFor = (name) => state.recipes.find((r) => r.title.toLowerCase() === name.toLowerCase());

function editRecipe(recipe, start) {
  const r = recipe || { title: '', type: state.mealType in IDEAS ? state.mealType : 'Comfort', servings: prefs.people, ingredients: '', steps: '', ...start };
  const title = h('input', { value: r.title, maxlength: 200, required: true, placeholder: 'Mom’s lasagna' });
  const type = h('select', {}, Object.keys(IDEAS).map((t) => h('option', { value: t }, t)));
  type.value = r.type;
  const servings = h('input', { type: 'number', min: 1, max: 30, value: String(r.servings), required: true });
  const ingredients = h('textarea', { rows: 6, maxlength: 3000, required: true, placeholder: 'One per line\n2 lb ground beef\n1 jar marinara sauce' });
  ingredients.value = r.ingredients;
  const steps = h('textarea', { rows: 8, maxlength: 6000, placeholder: 'One step per line' });
  steps.value = r.steps;
  const d = sheet(h('form', { onsubmit: async (e) => {
    e.preventDefault();
    // Commas separate ingredients elsewhere in the app, so keep each line free of them.
    const lines = ingredients.value.split('\n').map((l) => l.replace(/,\s*/g, ' - ').trim()).filter(Boolean).join('\n');
    const row = { title: title.value.trim(), type: type.value, servings: +servings.value, ingredients: lines, steps: steps.value.trim() };
    await run(recipe ? db.from('recipes').update(row).eq('id', recipe.id) : db.from('recipes').insert(row));
    d.close(); await reloadTable('recipes'); toast(`Saved ${row.title}`);
  } },
    h('h2', {}, recipe ? 'Edit recipe' : 'New recipe'),
    h('label', { class: 'field' }, 'Name', title),
    h('div', { class: 'two' }, h('label', { class: 'field' }, 'Serves', servings), h('label', { class: 'field' }, 'Kind', type)),
    h('label', { class: 'field' }, 'Ingredients', ingredients),
    h('label', { class: 'field' }, 'Steps', steps),
    h('button', { class: 'primary' }, 'Save recipe'),
    h('button', { type: 'button', class: 'secondary', onclick: () => d.close() }, 'Cancel'),
    recipe && h('button', { type: 'button', class: 'danger', onclick: async () => {
      if (!confirm(`Delete the recipe for ${recipe.title}?`)) return;
      await run(db.from('recipes').delete().eq('id', recipe.id)); d.close(); await reloadTable('recipes');
    } }, 'Delete')));
}
