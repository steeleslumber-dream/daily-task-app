// Turns a dictated sentence into a task. `today` is YYYY-MM-DD where the speaker is.
const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const DAYS = 'sunday monday tuesday wednesday thursday friday saturday'.split(' ');
const pad = (n) => String(n).padStart(2, '0');
const addDays = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);

export function parse(spoken, today) {
  const out = { title: '', list: 'Home', date: today, time: null, kind: null, repeat: null };
  let s = spoken.replace(/\s+/g, ' ').trim().replace(/[.!?]+$/, '').replace(/\b([ap])\.\s?m\b\.?/gi, '$1m');

  // "Work, send the report" goes on the Work list. "Work on the deck" stays at home.
  const work = s.match(/^work(?: task)?\b[,:]? +(?!(?:on|out|from|in|with|at)\b)(.+)$/i) || s.match(/^(.+?),? (?:for|on my) work(?: list)?$/i);
  if (work) { out.list = 'Work'; s = work[1]; }

  s = s.replace(/(^| )(?:at )?(1[0-2]|0?[1-9])(?::([0-5]\d))? ?(am|pm)(?=$|[ ,])/i, (m, sp, hr, min, ap) => {
    out.time = `${pad((Number(hr) % 12) + (ap.toLowerCase() === 'pm' ? 12 : 0))}:${min || '00'}`; return sp;
  });
  s = s.replace(/(^| )at (noon|midnight)\b/i, (m, sp, w) => { out.time = w.toLowerCase() === 'noon' ? '12:00' : '00:00'; return sp; }).replace(/ +/g, ' ').trim();

  let dated = false;
  s = s.replace(/(^| )(?:on )?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.? (\d{1,2})(?:st|nd|rd|th)?(?=$|[ ,])/i, (m, sp, mon, num) => {
    const month = MONTHS.indexOf(mon.slice(0, 3).toLowerCase()) + 1;
    let year = Number(today.slice(0, 4));
    const make = () => `${year}-${pad(month)}-${pad(Number(num))}`;
    if (make() < today) year++;
    const d = new Date(make() + 'T12:00:00Z');
    if (Number.isNaN(d.getTime()) || d.getUTCDate() !== Number(num)) return m;
    out.date = make(); dated = true; return sp;
  });
  if (!dated) s = s.replace(/(^| )(today|tonight|tomorrow)(?=$|[ ,])/i, (m, sp, w) => {
    if (w.toLowerCase() === 'tomorrow') out.date = addDays(today, 1);
    dated = true; return sp;
  });
  if (!dated) s = s.replace(/(^| )(?:on |next |this )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)(?=$|[ ,])/i, (m, sp, w) => {
    const now = new Date(today + 'T12:00:00Z').getUTCDay();
    out.date = addDays(today, (DAYS.indexOf(w.toLowerCase()) - now + 7) % 7 || 7); return sp;
  });
  s = s.replace(/ +/g, ' ').replace(/^[ ,]+|[ ,]+$/g, '').replace(/ (?:on|at)$/i, '');

  if (!/^(buy|get|order|plan|send|make|wrap|pick|shop|book|schedule|call|cancel|pack)\b/i.test(s)) {
    const yearly = s.match(/(birthday|anniversary)$/i);
    if (yearly) { out.kind = yearly[1].toLowerCase(); out.repeat = 'yearly'; }
    else if (/\b(appointment|appt)\b/i.test(s)) out.kind = 'appointment';
  }
  out.title = (s.charAt(0).toUpperCase() + s.slice(1)).slice(0, 500);
  return out;
}
