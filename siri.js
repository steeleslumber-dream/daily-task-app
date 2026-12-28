// Adding tasks by voice. An Apple Shortcut sends what was said, plus your private key, to the
// quick-add function. Only a hash of the key is kept, so it is shown once, when it is made.
const SIRI_URL = 'https://atlguqzaewavwgsmopxf.supabase.co/functions/v1/quick-add';
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

function copyRow(label, value) {
  const button = h('button', { type: 'button', class: 'secondary', onclick: async () => {
    try { await navigator.clipboard.writeText(value); button.textContent = 'Copied'; }
    catch { toast('Press and hold the text to copy it.'); }
  } }, `Copy ${label}`);
  return [h('div', { class: 'siri-value' }, value), button];
}

function siriSettings() {
  const body = h('div', { class: 'push' });
  const make = h('button', { type: 'button', class: 'secondary' });
  const off = h('button', { type: 'button', class: 'textbtn', hidden: true }, 'Turn off Siri adding');
  const shown = h('div', { class: 'push' });
  const draw = (on) => { make.textContent = on ? 'Make a new Siri key' : 'Set up “Hey Siri”'; off.hidden = !on; };
  draw(false);
  db.from('quick_keys').select('created_at').then(({ data }) => draw(!!data?.length));

  make.onclick = async () => {
    if (!off.hidden && !confirm('A new key stops the old one working. Continue?')) return;
    const key = hex(crypto.getRandomValues(new Uint8Array(24)));
    const key_hash = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)));
    try { await run(db.from('quick_keys').upsert({ user_id: state.user.id, key_hash, created_at: new Date().toISOString() })); }
    catch { return; }
    draw(true);
    shown.replaceChildren(
      h('div', { class: 'muted' }, 'Set this up on your iPhone now. The key is only shown once. Anyone who has it can add tasks as you, so don’t share it or your shortcut.'),
      h('ol', { class: 'siri-steps' }, [
        'Open the Shortcuts app and tap +. Name it “Add to Daily”.',
        'Add the action “Ask for Input” (Text) with the question “What should I add?”',
        'Add “Get Contents of URL” and paste the address below.',
        'Tap its arrow. Set Method to POST and Request Body to JSON.',
        'Add a Text field named key and paste your key.',
        'Add a Text field named text and choose “Provided Input” as its value.',
        'Add “Show Result” so Siri reads back what was added.',
      ].map((t) => h('li', {}, t))),
      ...copyRow('address', SIRI_URL),
      ...copyRow('key', key),
      h('div', { class: 'muted' }, 'Then say “Hey Siri, Add to Daily”. Start with “work” to use your Work list.'));
  };
  off.onclick = async () => {
    try { await run(db.from('quick_keys').delete().eq('user_id', state.user.id)); }
    catch { return; }
    shown.replaceChildren(); draw(false); toast('Siri adding is off.');
  };
  body.append(h('b', {}, 'Add by voice'), make, off, shown);
  return body;
}
