// The Bills tab: what is due, what is paid, and what it adds up to.
const CATEGORIES = ['Housing', 'Utilities', 'Phone and internet', 'Insurance', 'Car', 'Loans and cards', 'Subscriptions', 'Medical', 'Other'];

const allBills = () => state.items.filter((i) => isTaskItem(i) && i.kind === 'bill');
const total = (list) => list.reduce((sum, b) => sum + Number(b.amount || 0), 0);
const paidOn = (b) => iso(new Date(b.done_at));
// An address is only ever used as a link if it is a normal secure web address.
const safeUrl = (u) => /^https:\/\//i.test(u || '') ? u : null;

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
  const paid = !!bill.done_at && !expected;
  const late = !paid && !expected && day < today();
  const meta = [paid ? `Paid ${niceDay(paidOn(bill))}` : `${late ? 'Overdue, was due' : expected ? 'Expected' : 'Due'} ${niceDay(day)}`,
    bill.category, bill.autopay && 'Autopay', bill.assigned_to && (bill.assigned_to === state.user.id ? 'You pay' : `${nameOf(bill.assigned_to)} pays`)].filter(Boolean).join(' · ');
  return h('div', { class: `row${paid ? ' done' : ''}${late ? ' late' : ''}`, style: `--c:${colorOf(spaceOf(bill))}` },
    expected ? h('div', { class: 'check mark', 'aria-hidden': 'true' }, '↻')
      : h('button', { class: 'check', 'aria-label': (paid ? 'Mark unpaid: ' : 'Mark paid: ') + bill.title, onclick: () => paid ? toggle(bill) : payBill(bill) }, h('span', {}, paid ? '✓' : '')),
    h('button', { class: 'body', 'aria-label': 'Edit ' + bill.title, onclick: () => editItem(bill) }, h('span', { class: 'title' }, bill.title), h('span', { class: 'meta' }, meta)),
    h('b', { class: 'sum' }, bill.amount == null ? '—' : money(bill.amount)));
}

// Confirm what was actually paid; a repeating bill's next copy starts from this amount.
function payBill(bill) {
  const amount = h('input', { type: 'number', min: 0, max: 99999999, step: '0.01', inputmode: 'decimal', value: bill.amount ?? '' });
  const d = sheet(h('form', { onsubmit: async (e) => {
    e.preventDefault();
    await run(db.from('items').update({ amount: amount.value === '' ? null : Number(amount.value), done_at: new Date().toISOString() }).eq('id', bill.id));
    d.close(); toast('Marked paid'); reload();
  } },
    h('h2', {}, bill.title),
    bill.note && h('div', { class: 'muted' }, bill.note),
    safeUrl(bill.pay_url) && h('a', { class: 'secondary link', href: bill.pay_url, target: '_blank', rel: 'noopener noreferrer' }, 'Open payment site ↗'),
    h('label', { class: 'field' }, 'Amount paid ($)', amount),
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
  const unpaid = [...carried, ...undated, ...list.filter((x) => x.expected || !x.bill.done_at)];
  const paid = list.filter((x) => !x.expected && x.bill.done_at);
  const unknown = [...unpaid, ...paid].filter((x) => x.bill.amount == null).length;
  const shift = (by) => () => { state.billMonth = iso(new Date(y, m - 1 + by, 1)).slice(0, 7); render(); };
  const stat = (label, value) => h('div', {}, h('div', { class: 'muted' }, label), h('b', {}, value));
  const views = h('nav', { class: 'pills' }, ['Bills', 'Money'].map((n) => pill(n, state.moneyView === (n === 'Money'), () => { state.moneyView = n === 'Money'; render(); })));
  if (state.moneyView) return { title: 'Money', sub: showingAll() ? 'Household' : 'Only you', nodock: true, body: [views, h('div', { class: 'scroll' }, moneyBody(month, shift))] };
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
