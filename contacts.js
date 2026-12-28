// Names, numbers and addresses. Each contact is shared with the household or kept private.

const dialable = (n) => n.replace(/[^\d+*#,;]/g, '');

function editContact(contact) {
  const c = contact || { name: '', phone: '', phone2: '', email: '', address: '', notes: '', shared: true, created_by: state.user.id };
  const own = c.created_by === state.user.id;
  const field = (label, props) => { const el = h(props.rows ? 'textarea' : 'input', props); el.value = props.value || ''; return [el, h('label', { class: 'field' }, label, el)]; };
  const [name, nameF] = field('Name', { value: c.name, maxlength: 200, required: true, autocomplete: 'off' });
  const [phone, phoneF] = field('Phone', { type: 'tel', value: c.phone, maxlength: 40 });
  const [phone2, phone2F] = field('Second phone', { type: 'tel', value: c.phone2, maxlength: 40 });
  const [email, emailF] = field('Email', { type: 'email', value: c.email, maxlength: 200 });
  const [address, addressF] = field('Address', { value: c.address, maxlength: 400 });
  const [notes, notesF] = field('Notes', { rows: 3, value: c.notes, maxlength: 2000 });
  const shared = h('input', { type: 'checkbox' });
  shared.checked = c.shared;
  const d = sheet(h('form', { onsubmit: async (e) => {
    e.preventDefault();
    const text = (el) => el.value.trim() || null;
    const row = { name: name.value.trim(), phone: text(phone), phone2: text(phone2), email: text(email), address: text(address), notes: text(notes), shared: own ? shared.checked : c.shared };
    if (!row.name) return;
    await run(contact ? db.from('contacts').update(row).eq('id', contact.id) : db.from('contacts').insert(row));
    d.close(); await reloadTable('contacts');
  } },
    h('h2', {}, contact ? 'Edit contact' : 'New contact'),
    nameF, phoneF, phone2F, emailF, addressF, notesF,
    own ? h('label', { class: 'check-line' }, h('span', {}, shared, ' Share with household'))
      : h('div', { class: 'muted' }, `Added by ${nameOf(c.created_by)}`),
    h('button', { class: 'primary' }, 'Save'),
    h('button', { type: 'button', class: 'secondary', onclick: () => d.close() }, 'Cancel'),
    contact && own && h('button', { type: 'button', class: 'danger', onclick: async () => {
      if (!confirm(`Delete ${contact.name}?`)) return;
      await run(db.from('contacts').delete().eq('id', contact.id)); d.close(); await reloadTable('contacts');
    } }, 'Delete')));
}

function contactCard(c) {
  const link = (label, href, extra) => h('a', { class: 'reach', href, ...extra }, label);
  return h('div', { class: 'contact' },
    h('button', { class: 'line-body', onclick: () => editContact(c) },
      h('span', { class: 'title' }, c.name, !c.shared && ' 🔒'),
      [c.phone, c.phone2, c.email, c.address, c.notes].filter(Boolean).map((t) => h('small', {}, t))),
    (c.phone || c.phone2 || c.email || c.address) && h('div', { class: 'reaches' },
      c.phone && [link('📞 Call', `tel:${dialable(c.phone)}`), link('💬 Text', `sms:${dialable(c.phone)}`)],
      c.phone2 && link('📞 Call 2nd', `tel:${dialable(c.phone2)}`),
      c.email && link('✉️ Email', `mailto:${encodeURIComponent(c.email).replace('%40', '@')}`),
      c.address && link('📍 Map', `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.address)}`, { target: '_blank', rel: 'noopener noreferrer' })));
}

function contactsView() {
  const list = h('div', { class: 'contacts' });
  const draw = () => {
    const q = state.contactQuery.trim().toLowerCase();
    const found = state.contacts
      .filter((c) => !q || [c.name, c.phone, c.phone2, c.email, c.address, c.notes].join(' ').toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
    list.replaceChildren(...(found.length ? found.map(contactCard)
      : [h('div', { class: 'empty' }, q ? 'No matches.' : 'No contacts yet. Try the doctor, daycare or a neighbor.')]));
  };
  const box = h('input', { type: 'search', class: 'contact-search', placeholder: 'Search contacts', 'aria-label': 'Search contacts', value: state.contactQuery,
    oninput: (e) => { state.contactQuery = e.target.value; draw(); } });
  draw();
  return { title: 'Contacts', sub: `${state.contacts.length} saved`, nodock: true,
    body: [h('div', { class: 'scroll' }, h('button', { class: 'primary', onclick: () => editContact() }, '+ Add contact'), box, list)] };
}
