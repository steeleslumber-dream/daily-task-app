// Entries that mention a child's name in the title or notes are tagged with it. The names are set
// in Settings; other spellings go after a slash, which helps when Siri hears a name differently.
function kidList() {
  return (state.households[0]?.kids || '').split(',').map((entry) => {
    const spellings = entry.split('/').map((s) => s.trim()).filter(Boolean);
    if (!spellings.length) return null;
    const any = spellings.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    return { name: spellings[0], re: new RegExp(`(^|[^\\p{L}])(${any})(['’]?s)?(?![\\p{L}])`, 'iu') };
  }).filter(Boolean);
}

const kidsIn = (item) => kidList().filter((k) => k.re.test(`${item.title || ''}\n${item.note || ''}`)).map((k) => k.name);
const forKid = (item) => !state.kid || kidsIn(item).includes(state.kid);

// One button per child. Tapping the chosen one again shows everything.
function kidPills() {
  const kids = kidList();
  if (state.kid && !kids.some((k) => k.name === state.kid)) state.kid = '';
  return kids.length > 0 && h('nav', { class: 'pills kids', 'aria-label': 'Filter by child' },
    kids.map((k) => pill(k.name, state.kid === k.name, () => { state.kid = state.kid === k.name ? '' : k.name; render(); })));
}

function kidsField() {
  const home = state.households[0];
  if (!home) return null;
  const box = h('input', { maxlength: 200, value: home.kids || '', placeholder: 'Names, separated by commas', enterkeyhint: 'done',
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); box.blur(); } },
    onchange: async () => {
      const kids = box.value.trim() || null;
      try {
        await run(db.from('households').update({ kids }).eq('id', home.id));
        home.kids = kids; render(); toast('Names saved');
      } catch { box.value = home.kids || ''; }
    } });
  return [h('label', { class: 'field' }, 'Children', box),
    h('div', { class: 'muted' }, 'Entries that mention a name are tagged with it. Add other spellings after a slash, like Sam/Sammy.')];
}
