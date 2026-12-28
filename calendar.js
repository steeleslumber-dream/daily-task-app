'use strict';
// The calendar tab: a season banner, countdowns, a colour-coded month and the day's plans.

// Every colour here is dark enough for white text.
const CAL_COLORS = { birthday: '#be185d', anniversary: '#9f1239', appointment: '#1d4ed8', vacation: '#b45309', holiday: '#6d28d9', school: '#0369a1', event: '#a21caf', bill: '#0f6b63' };
const FILL_ORDER = ['birthday', 'anniversary', 'appointment', 'event', 'school', 'vacation', 'holiday', 'bill'];
const calColor = (item) => CAL_COLORS[item.kind] || (spaceOf(item)?.color === '#b42350' ? '#b42350' : '#4338ca');
const COUNT_LOOKS = { birthday: '#db2777,#831843', anniversary: '#be123c,#4c0519', appointment: '#2563eb,#1e3a8a', vacation: '#c2410c,#7c2d12', holiday: '#7c3aed,#4c1d95', school: '#0284c7,#0c4a6e', event: '#c026d3,#701a75' };

// Winter, spring, summer, autumn: banner colours and the line drawing on them.
const SEASONS = [
  ['#1e1b6b,#4338ca 55%,#0e7490', 'M50 10v80M15 30l70 40M15 70l70-40M40 16l10 10 10-10M40 84l10-10 10 10'],
  ['#14532d,#0f766e 55%,#1d4ed8', 'M50 90V45M50 45C20 45 20 12 50 12s30 33 0 33M50 68c-22 0-28-16-28-16M50 62c22 0 28-16 28-16'],
  ['#9a3412,#c2410c 50%,#a21caf', 'M50 30a20 20 0 1 0 .1 0M50 8v10M50 82v10M8 50h10M82 50h10M20 20l8 8M72 72l8 8M80 20l-8 8M28 72l-8 8'],
  ['#7c2d12,#9f1239 55%,#4c1d95', 'M50 90C20 70 10 45 30 25c6 8 10 10 20-15 10 25 14 23 20 15 20 20 10 45-20 65zM50 90V45'],
];
const seasonOf = (month) => SEASONS[[0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 0][month - 1]];

function seasonBanner(y, m, shift) {
  const [colors, art] = seasonOf(m);
  const svg = (tag, attrs) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };
  const drawing = svg('svg', { class: 'art', viewBox: '0 0 100 100', 'aria-hidden': 'true' });
  drawing.append(svg('path', { d: art }));
  return h('div', { class: 'banner', style: `background:linear-gradient(135deg,${colors})` },
    drawing,
    h('div', {}, h('div', { class: 'year' }, String(y)), h('h2', {}, niceDay(`${y}-${pad(m)}-01`, { month: 'long' }))),
    h('div', { class: 'arrows' },
      h('button', { 'aria-label': 'Previous month', onclick: shift(-1) }, '‹'),
      h('button', { 'aria-label': 'Next month', onclick: shift(1) }, '›')));
}

// The next three things worth looking forward to.
function countdowns(events) {
  const t = today(), year = Number(t.slice(0, 4));
  const coming = [
    ...events.filter((i) => !/^no /i.test(i.title)).map((i) => ({ title: i.title, kind: i.kind, day: i.repeat ? nextAfter(i, t) : i.due_date })),
    // Eves would crowd out the day itself.
    ...[...usHolidays(year), ...usHolidays(year + 1)].filter((x) => !x.title.endsWith('Eve')).map((x) => ({ ...x, kind: 'holiday' })),
  ].filter((c) => c.day && c.day > t).sort((a, b) => a.day.localeCompare(b.day)).slice(0, 3);
  return h('div', { class: 'counts' }, coming.map((c) => {
    const days = Math.round((fromIso(c.day) - fromIso(t)) / 864e5);
    const unit = days === 1 ? 'day' : 'days';
    return h('button', { class: 'count', style: `background:linear-gradient(160deg,${COUNT_LOOKS[c.kind] || COUNT_LOOKS.anniversary})`, 'aria-label': `${c.title} in ${days} ${unit}`,
      onclick: () => { Object.assign(state, { day: c.day, month: c.day.slice(0, 7), type: '' }); render(); } },
      h('span', { class: 'name' }, c.title), h('span', {}, h('b', {}, String(days)), ` ${unit}`));
  }));
}

function calendarView() {
  const [y, m] = state.month.split('-').map(Number);
  const lead = new Date(y, m - 1, 1).getDay(), len = new Date(y, m, 0).getDate();
  const wanted = (i) => (!state.type || (i.kind || 'task') === state.type) && forKid(i);
  const holidays = (k) => !state.kid && (!state.type || state.type === 'holiday') ? holidaysOn(k) : [];
  const tasks = state.items.filter((i) => isTaskItem(i) && i.due_date && !i.is_event);
  const events = state.items.filter((i) => isTaskItem(i) && i.is_event);
  const series = tasks.filter((i) => i.repeat && !i.done_at);
  const eventsOn = (k) => events.filter((i) => wanted(i) && onDay(i, k));
  const previewsOn = (k) => series.filter((i) => wanted(i) && k > i.due_date && k > today() && occursOn(i, k));
  const tripOn = (k) => eventsOn(k).find((i) => !i.repeat && i.end_date > i.due_date);
  const shift = (by) => () => { state.month = iso(new Date(y, m - 1 + by, 1)).slice(0, 7); render(); };

  const cells = Array.from({ length: lead }, () => h('span'));
  for (let d = 1; d <= len; d++) {
    const k = `${state.month}-${pad(d)}`;
    const trip = tripOn(k);
    const due = [...tasks.filter((i) => wanted(i) && !i.done_at && i.due_date === k), ...previewsOn(k)];
    const special = [...eventsOn(k).filter((i) => i !== trip), ...holidays(k).map(() => ({ kind: 'holiday' })), ...due.filter((i) => i.kind === 'bill')];
    const top = special.sort((a, b) => FILL_ORDER.indexOf(a.kind) - FILL_ORDER.indexOf(b.kind))[0];
    const names = [...holidays(k), ...eventsOn(k)].map((i) => i.title);
    const marked = !!(trip || top || due.length);
    // Names inside the box, shown on wide screens only.
    const chips = [...holidays(k).map((x) => [x.title, CAL_COLORS.holiday]), ...eventsOn(k).map((i) => [i.title, calColor(i)]), ...due.map((i) => [i.title, calColor(i)])];
    // Plain tasks only get a dot, so the colours stay special.
    cells.push(h('button', { class: [trip && 'trip', trip && trip.due_date === k && 'first', trip && trip.end_date === k && 'last', k === today() && 'today'].filter(Boolean).join(' '),
      'aria-pressed': String(k === state.day),
      'aria-label': [niceDay(k, { month: 'long', day: 'numeric' }), ...names, marked && !names.length && 'has entries'].filter(Boolean).join(', '),
      onclick: () => { state.day = k; render(); } },
      h('span', { class: top ? 'fill' : '', style: top && `--f:${CAL_COLORS[top.kind] || '#4338ca'}` }, String(d), !top && due.length > 0 && h('i')),
      chips.slice(0, 3).map(([title, color]) => h('em', { style: `--f:${color}`, 'aria-hidden': 'true' }, title)),
      chips.length > 3 && h('small', { 'aria-hidden': 'true' }, `+${chips.length - 3} more`)));
  }

  const tint = (el, color) => { el.classList.add('solid'); el.style.setProperty('--c', color); return el; };
  const day = tasks.filter((i) => wanted(i) && i.due_date === state.day).sort(byStarThenWhen);
  const dayRows = [
    ...holidays(state.day).map((x) => tint(holidayRow(x), CAL_COLORS.holiday)),
    ...eventsOn(state.day).map((i) => tint(row(i), calColor(i))),
    ...day.map((i) => tint(row(i), calColor(i))),
    ...previewsOn(state.day).map((i) => tint(row(i, null, true), calColor(i))),
  ];
  // Upcoming: every dated task, plus the next time each birthday or repeating item comes around.
  const later = [
    ...tasks.filter((i) => !i.done_at && i.due_date > today()).map((item) => ({ item, day: item.due_date })),
    ...events.map((item) => ({ item, day: item.repeat ? nextAfter(item, today()) : item.due_date > today() ? item.due_date : null })),
    ...series.filter((i) => i.due_date <= today()).map((item) => ({ item, day: nextAfter(item, today()), preview: true })),
    ...[0, 1].flatMap((n) => usHolidays(Number(today().slice(0, 4)) + n))
      .filter((x) => x.day > today() && x.day <= nthDate(today(), 'yearly', 1))
      .map((x) => ({ item: { kind: 'holiday' }, day: x.day, holiday: x })),
  ].filter((u) => u.day && u.day !== state.day && wanted(u.item))
    .sort((a, b) => a.day.localeCompare(b.day) || !!b.item.starred - !!a.item.starred).slice(0, 80);
  const upcomingRows = [];
  later.forEach((u, n) => {
    if (u.day !== later[n - 1]?.day) upcomingRows.push(h('div', { class: 'muted' }, niceDay(u.day, { weekday: 'short', month: 'short', day: 'numeric', year: u.day.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric' })));
    upcomingRows.push(u.holiday ? holidayRow(u.holiday) : row(u.item, null, u.preview));
  });

  const types = [['', 'All'], ...Object.entries(KINDS).map(([id, k]) => [id, k.plural]), ['task', 'Tasks']];
  const typeSelect = h('select', { 'aria-label': 'Show event type', onchange: () => { state.type = typeSelect.value; render(); } },
    types.map(([id, label]) => h('option', { value: id }, id ? label : 'All types')));
  typeSelect.value = state.type;
  return {
    title: 'Calendar', compact: true,
    body: [h('div', { class: 'scroll columns calpage' }, h('div', { class: 'col' },
      seasonBanner(y, m, shift),
      countdowns(events),
      h('section', { class: 'cal' },
        h('div', { class: 'grid muted' }, ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => h('span', {}, d))),
        h('div', { class: 'days' }, cells))), h('div', { class: 'col' },
      h('div', { class: 'dayhead' }, h('b', {}, niceDay(state.day, { weekday: 'long', month: 'short', day: 'numeric' })), typeSelect),
      kidPills(),
      dayRows,
      !dayRows.length && h('div', { class: 'muted' }, state.type ? 'Nothing of this type on this day.' : 'Nothing planned. Add something below.'),
      billSummary(state.month),
      h('h2', {}, 'Upcoming'),
      upcomingRows,
      !later.length && h('div', { class: 'muted' }, state.type ? 'Nothing of this type coming up.' : 'Nothing else coming up.')))],
    placeholder: 'Add on this day…',
  };
}
