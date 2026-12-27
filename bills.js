// The Bills tab: what is due, what is paid, and what it adds up to.
const CATEGORIES = ['Housing', 'Utilities', 'Phone and internet', 'Insurance', 'Car', 'Loans and cards', 'Subscriptions', 'Medical', 'Other'];

const allBills = () => state.items.filter((i) => isTaskItem(i) && i.kind === 'bill');
const total = (list) => list.reduce((sum, b) => sum + Number(b.amount || 0), 0);
const paidOn = (b) => iso(new Date(b.done_at));
// An address is only ever used as a link if it is a normal secure web address.
const safeUrl = (u) => /^https:\/\//i.test(u || '') ? u : null;

// A split bill is shared out by weight, so percentages and exact amounts still work when the total changes.
const sharers = (b) => Object.keys(b.split?.shares || {});
function shareOf(b, userId) {
  const sum = sharers(b).reduce((a, k) => a + b.split.shares[k], 0);
  return sum ? Math.round(Number(b.amount || 0) * (b.split.shares[userId] || 0) / sum * 100) / 100 : 0;
}
const hasPaid = (b, userId) => state.bill_paid.some((p) => p.item_id === b.id && p.user_id === userId);
const isPaid = (b) => !!b.done_at || (sharers(b).length > 0 && sharers(b).every((u) => hasPaid(b, u)));
// What one person has paid toward a bill so far.
const paidBy = (x, userId) => !x.expected && (isPaid(x.bill) || hasPaid(x.bill, userId)) ? shareOf(x.bill, userId) : 0;

function splitFields(item, where, amount, whoField) {
  const old = item.split, people = state.members;
  const mode = h('select', { onchange: () => { fill(); sync(); } },
    [['', 'Don’t split'], ['even', 'Split evenly'], ['percent', 'Split by percent'], ['amount', 'Split by amount']].map(([v, label]) => h('option', { value: v }, label)));
  mode.value = old?.mode || '';
  const inputs = people.map((m) => h('input', { type: 'number', min: 0, step: '0.01', inputmode: 'decimal', oninput: () => preview(), value: old?.shares[m.user_id] ?? '' }));
  const rows = people.map((m, i) => h('label', { class: 'field' }, m.display_name, inputs[i]));
  const note = h('div', { class: 'muted' });
  const el = h('div', { class: 'push' }, h('label', { class: 'field' }, 'Split', mode), rows, note);
  const usable = () => state.spaces.find((s) => s.id === where.value)?.shared && people.length > 1;
  function fill() {
    const total = Number(amount.value || 0), n = people.length;
    inputs.forEach((input, i) => {
      const part = mode.value === 'percent' ? 100 : total;
      const each = Math.floor(part / n * 100) / 100;
      input.value = part ? (i ? each : Math.round((part - each * (n - 1)) * 100) / 100) : '';
    });
  }
  function preview() {
    const total = Number(amount.value || 0);
    const sum = inputs.reduce((a, x) => a + Number(x.value || 0), 0);
    note.textContent = people.length < 2 ? 'To split bills, invite someone from ⚙ first.'
      : !usable() ? (mode.value ? 'Only bills on a shared list can be split.' : '')
      : mode.value === 'even' ? (total ? `${money(total / people.length)} each` : 'Everyone pays the same part.')
      : mode.value === 'percent' ? `Adds to ${Math.round(sum * 100) / 100}%`
      : mode.value === 'amount' ? `Adds to ${money(sum)} of ${money(total)}` : '';
  }
  function sync() {
    const on = usable();
    mode.disabled = !on;
    rows.forEach((r) => r.hidden = !on || !['percent', 'amount'].includes(mode.value));
    whoField.classList.toggle('gone', on && !!mode.value);
    preview();
  }
  where.addEventListener('change', sync);
  amount.addEventListener('input', preview);
  function value() {
    if (!usable() || !mode.value) return null;
    const weights = people.map((m, i) => mode.value === 'even' ? 1 : Number(inputs[i].value || 0));
    const sum = weights.reduce((a, b) => a + b, 0);
    if (mode.value === 'percent' && Math.abs(sum - 100) > 0.01) return { error: 'The percentages need to add up to 100.' };
    if (mode.value === 'amount' && (amount.value === '' || Math.abs(sum - Number(amount.value)) > 0.005)) return { error: 'The parts need to add up to the bill amount.' };
    return { mode: mode.value, shares: Object.fromEntries(people.map((m, i) => [m.user_id, weights[i]]).filter(([, w]) => w > 0)) };
  }
  return { el, sync, value };
}

async function markShare(bill, userId, paid) {
  await run(paid ? db.from('bill_paid').insert({ item_id: bill.id, user_id: userId })
    : db.from('bill_paid').delete().eq('item_id', bill.id).eq('user_id', userId));
  if (!paid && bill.done_at) await run(db.from('items').update({ done_at: null }).eq('id', bill.id));
  state.bill_paid = await run(db.from('bill_paid').select('*'));
  reload();
}

function splitSheet(bill, expected) {
  const d = sheet(h('div', { class: 'push' }, h('h2', {}, bill.title),
    h('div', { class: 'muted' }, bill.amount == null ? 'No amount yet' : `${money(bill.amount)} total`),
    safeUrl(bill.pay_url) && h('a', { class: 'secondary link', href: bill.pay_url, target: '_blank', rel: 'noopener noreferrer' }, 'Open payment site ↗'),
    sharers(bill).map((u) => {
      const paid = !expected && (!!bill.done_at || hasPaid(bill, u));
      const who = u === state.user.id ? 'Your' : `${nameOf(u)}’s`;
      return h('div', { class: 'line' }, h('span', {}, `${who} part${bill.amount == null ? '' : ` · ${money(shareOf(bill, u))}`}`),
        h('button', { type: 'button', class: 'secondary', onclick: async () => {
          // Undoing one part of a fully paid bill leaves the others marked as paid.
          if (paid && bill.done_at) for (const other of sharers(bill)) if (other !== u && !hasPaid(bill, other)) await run(db.from('bill_paid').insert({ item_id: bill.id, user_id: other }));
          await markShare(bill, u, !paid); d.close();
        } }, paid ? 'Paid ✓ Undo' : 'Mark paid'));
    }),
    !bill.done_at && h('button', { type: 'button', class: 'primary', onclick: () => { d.close(); payBill(bill); } }, 'The whole bill is paid'),
    h('button', { type: 'button', class: 'secondary', onclick: () => d.close() }, 'Close')));
}

// Bills for one month, including repeats that do not exist yet.
function monthBills(month) {
  const [y, m] = month.split('-').map(Number);
  const real = allBills().filter((b) => b.due_date?.startsWith(month)).map((b) => ({ bill: b, day: b.due_date }));
  for (const b of allBills().filter((x) => x.repeat && x.due_date && !x.done_at)) {
    for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) {
      const day = `${month}-${pad(d)}`;
      if (day > b.due_date && occursOn(b, day)) real.push({ bill: b, day, expected: true });
    }
  }
  return real.sort((a, b) => a.day.localeCompare(b.day));
}

function billRow({ bill, day, expected }) {
  const paid = !expected && isPaid(bill);
  const split = sharers(bill).length > 0;
  const others = sharers(bill).filter((u) => u !== state.user.id && !expected && !paid && hasPaid(bill, u)).map((u) => `${nameOf(u)} paid`);
  const late = !paid && !expected && day < today();
  const meta = [paid ? (bill.done_at ? `Paid ${niceDay(paidOn(bill))}` : 'Paid') : `${late ? 'Overdue, was due' : expected ? 'Expected' : 'Due'} ${niceDay(day)}`,
    bill.category, bill.autopay && 'Autopay',
    split && (bill.split.shares[state.user.id] ? `Your part ${bill.amount == null ? '' : money(shareOf(bill, state.user.id))}${!paid && !expected && hasPaid(bill, state.user.id) ? ' paid' : ''}` : 'Split'), ...others, bill.assigned_to && (bill.assigned_to === state.user.id ? 'You pay' : `${nameOf(bill.assigned_to)} pays`)].filter(Boolean).join(' · ');
  return h('div', { class: `row${paid ? ' done' : ''}${late ? ' late' : ''}`, style: `--c:${colorOf(spaceOf(bill))}` },
    expected ? h('div', { class: 'check mark', 'aria-hidden': 'true' }, '↻')
      : h('button', { class: 'check', 'aria-label': (paid ? 'Mark unpaid: ' : 'Mark paid: ') + bill.title, onclick: () => split ? splitSheet(bill) : paid ? toggle(bill) : payBill(bill) }, h('span', {}, paid ? '✓' : '')),
    h('button', { class: 'body', 'aria-label': 'Edit ' + bill.title, onclick: () => editItem(bill) }, h('span', { class: 'title' }, bill.title), h('span', { class: 'meta' }, meta)),
    h('b', { class: 'sum' }, bill.amount == null ? '—' : money(bill.amount)));
}

// Confirm what was actually paid; a repeating bill's next copy starts from this amount.
function payBill(bill) {
  const amount = h('input', { type: 'number', min: 0, max: 99999999, step: '0.01', inputmode: 'decimal', value: bill.amount ?? '' });
  // For a split bill, note who fronted the money so the other part can be paid back.
  const payer = sharers(bill).length > 0 && h('select', {},
    state.members.map((m) => h('option', { value: m.user_id }, m.user_id === state.user.id ? 'I paid all of it' : `${m.display_name} paid all of it`)),
    h('option', { value: '' }, 'We each paid our own part'));
  if (payer) payer.value = state.user.id;
  const d = sheet(h('form', { onsubmit: async (e) => {
    e.preventDefault();
    await run(db.from('items').update({ amount: amount.value === '' ? null : Number(amount.value), done_at: new Date().toISOString(), ...(payer && { paid_by: payer.value || null }) }).eq('id', bill.id));
    d.close(); toast('Marked paid'); reload();
  } },
    h('h2', {}, bill.title),
    bill.note && h('div', { class: 'muted' }, bill.note),
    safeUrl(bill.pay_url) && h('a', { class: 'secondary link', href: bill.pay_url, target: '_blank', rel: 'noopener noreferrer' }, 'Open payment site ↗'),
    h('label', { class: 'field' }, 'Amount paid ($)', amount),
    payer && h('label', { class: 'field' }, 'Who paid?', payer),
    h('button', { class: 'primary' }, 'Mark paid'),
    h('button', { type: 'button', class: 'secondary', onclick: () => d.close() }, 'Cancel')));
}

function newBill() {
  const list = taskSpaces().find((s) => s.name === 'Home') || taskSpaces()[0];
  if (list) editItem({ title: '', space_id: list.id, kind: 'bill', repeat: 'monthly', due_date: today(), remind_days: 3 });
}

function billHistory() {
  const paid = allBills().filter((b) => b.done_at).sort((a, b) => b.done_at.localeCompare(a.done_at));
  const year = today().slice(0, 4);
  const thisYear = paid.filter((b) => paidOn(b).startsWith(year));
  const byCategory = [...new Set(thisYear.map((b) => b.category || 'Other'))]
    .map((c) => [c, total(thisYear.filter((b) => (b.category || 'Other') === c))]).sort((a, b) => b[1] - a[1]);
  const line = (label, value) => h('div', { class: 'line' }, h('span', {}, label), h('b', {}, value));
  const d = sheet(h('div', { class: 'push' }, h('h2', {}, 'Payment history'),
    h('div', { class: 'muted' }, `Paid in ${year}: ${money(total(thisYear))}`),
    byCategory.map(([c, sum]) => line(c, money(sum))),
    h('div', { class: 'results' }, paid.slice(0, 100).map((b) => line(`${b.title} · ${niceDay(paidOn(b), { month: 'short', day: 'numeric', year: 'numeric' })}`, b.amount == null ? '—' : money(b.amount))),
      !paid.length && h('div', { class: 'muted' }, 'Nothing paid yet.')),
    h('button', { type: 'button', class: 'primary', onclick: () => d.close() }, 'Close')));
}

function billsView() {
  const month = state.billMonth ||= today().slice(0, 7);
  const [y, m] = month.split('-').map(Number);
  const list = monthBills(month);
  const current = month === today().slice(0, 7);
  // Unpaid bills from earlier months stay in sight on this month's page.
  const carried = current ? allBills().filter((b) => !b.done_at && b.due_date && b.due_date < `${month}-01`).map((b) => ({ bill: b, day: b.due_date })) : [];
  const undated = current ? allBills().filter((b) => !b.done_at && !b.due_date).map((b) => ({ bill: b, day: today() })) : [];
  const unpaid = [...carried, ...undated, ...list.filter((x) => x.expected || !isPaid(x.bill))];
  const paid = list.filter((x) => !x.expected && isPaid(x.bill));
  const mineDue = unpaid.reduce((a, x) => a + (sharers(x.bill).length ? shareOf(x.bill, state.user.id) - paidBy(x, state.user.id) : 0), 0);
  const unknown = [...unpaid, ...paid].filter((x) => x.bill.amount == null).length;
  const shift = (by) => () => { state.billMonth = iso(new Date(y, m - 1 + by, 1)).slice(0, 7); render(); };
  const stat = (label, value) => h('div', {}, h('div', { class: 'muted' }, label), h('b', {}, value));
  const views = h('nav', { class: 'pills' }, ['Bills', 'Money'].map((n) => pill(n, state.moneyView === (n === 'Money'), () => { state.moneyView = n === 'Money'; render(); })));
  if (state.moneyView) return { title: 'Money', sub: showingAll() ? householdName() || 'Household' : 'Only you', nodock: true, body: [views, h('div', { class: 'scroll' }, moneyBody(month, shift))] };
  return {
    title: 'Bills', sub: unpaid.length ? `${unpaid.length} to pay` : 'All paid up',
    body: [views, h('div', { class: 'scroll' },
      h('section', { class: 'card' },
        h('div', { class: 'month' },
          h('button', { class: 'icon', 'aria-label': 'Previous month', onclick: shift(-1) }, '‹'),
          h('b', {}, niceDay(month + '-01', { month: 'long', year: 'numeric' })),
          h('button', { class: 'icon', 'aria-label': 'Next month', onclick: shift(1) }, '›')),
        h('div', { class: 'stats' },
          stat('Total', money(total([...unpaid, ...paid].map((x) => x.bill)))),
          stat('Paid', money(total(paid.map((x) => x.bill)))),
          stat('Still due', money(total(unpaid.map((x) => x.bill))))),
        mineDue > 0 && h('div', { class: 'muted' }, `Your part of split bills still due: ${money(mineDue)}`),
        unknown > 0 && h('div', { class: 'muted' }, `${unknown} without an amount`)),
      h('div', { class: 'find' },
        h('button', { class: 'primary', onclick: newBill }, '+ Add bill'),
        h('button', { class: 'secondary', onclick: billHistory }, 'History')),
      unpaid.length > 0 && h('h2', {}, 'To pay'),
      unpaid.map(billRow),
      paid.length > 0 && h('h2', {}, 'Paid'),
      paid.map(billRow),
      !unpaid.length && !paid.length && h('div', { class: 'empty' }, 'No bills this month.'))],
    placeholder: 'Electric $120 Jan 15 monthly',
  };
}
