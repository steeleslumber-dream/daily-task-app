// The linked account's balance, at the top of your own Money view. The balance is never saved on the phone.
let bank = null, bankLoading = false, bankAsked = 0;

async function bankCall(action, extra) {
  const { data, error } = await db.auth.getSession().then(() => db.functions.invoke('bank', { body: { action, ...extra } }));
  if (!error) return data;
  const detail = await error.context?.json?.().catch(() => null);
  throw new Error(detail?.error || 'Could not reach the bank connection.');
}
async function bankDo(action, extra) {
  bankLoading = true; render();
  try { bank = await bankCall(action, extra); }
  catch (e) { toast(e.message); bank ||= { failed: true }; }
  bankLoading = false; render();
}

let plaidScript;
const loadPlaid = () => plaidScript ||= new Promise((resolve, reject) => {
  if (window.Plaid) return resolve();
  const s = h('script', { src: 'https://cdn.plaid.com/link/v2/stable/link-initialize.js' });
  s.onload = resolve;
  s.onerror = () => { plaidScript = null; reject(new Error('Could not load the bank sign-in.')); };
  document.head.append(s);
});

function openPlaid(token, update, returnedTo) {
  window.Plaid.create({
    token, receivedRedirectUri: returnedTo,
    onSuccess: (publicToken, meta) => {
      localStorage.removeItem('plaidLink');
      bankDo(update ? 'refresh' : 'exchange', { public_token: publicToken, institution: meta?.institution?.name });
    },
    onExit: (error) => { localStorage.removeItem('plaidLink'); if (error) toast(error.display_message || 'The bank sign-in did not finish.'); },
  }).open();
}
async function connectBank(update) {
  if (!navigator.onLine) return toast('Connect to the internet first.');
  try {
    const [{ link_token }] = await Promise.all([bankCall('link_token', { update }), loadPlaid()]);
    // Kept only until the bank sends you back to the app.
    localStorage.setItem('plaidLink', JSON.stringify({ token: link_token, update }));
    openPlaid(link_token, update);
  } catch (e) { toast(e.message); }
}
// Some banks sign you in on their own page and then return here to finish.
async function resumeBank() {
  if (!location.search.includes('oauth_state_id')) return;
  const returnedTo = location.href;
  history.replaceState(null, '', location.pathname);
  const saved = JSON.parse(localStorage.getItem('plaidLink') || 'null');
  if (!saved) return;
  Object.assign(state, { view: 'Bills', moneyView: true });
  render();
  try { await loadPlaid(); openPlaid(saved.token, saved.update, returnedTo); } catch (e) { toast(e.message); }
}

function bankCard() {
  if (!navigator.onLine) return null;
  // Ask when the view is opened, and again if it has been sitting a while.
  if (!bankLoading && Date.now() - bankAsked > 5 * 60e3) { bankAsked = Date.now(); setTimeout(() => bankDo('status')); }
  if (!bank || bank.failed) return null;
  const card = (...kids) => h('section', { class: 'card bank' }, ...kids);
  if (!bank.linked) return card(
    h('b', {}, 'Bank balance'),
    h('div', { class: 'muted' }, 'Link one account to see its balance here. Only you can see it in the app.'),
    h('button', { class: 'secondary', onclick: () => connectBank() }, 'Link my bank'));
  const test = bank.env === 'sandbox' && h('small', { class: 'muted' }, 'Test mode: this is not real money.');
  const unlink = h('button', { class: 'textbtn', onclick: async () => {
    if (confirm('Unlink this bank? On Plaid’s free plan, linking again uses up another connection.')) await bankDo('remove');
  } }, 'Unlink');
  if (!bank.account_id) return card(h('b', {}, 'Which account?'),
    (bank.accounts || []).map((a) => h('button', { class: 'secondary', onclick: () => bankDo('pick', { account_id: a.account_id }) }, `${a.name}${a.mask ? ` ••${a.mask}` : ''}`)),
    test, unlink);
  const signIn = bank.problem === 'ITEM_LOGIN_REQUIRED';
  return card(
    h('div', { class: 'muted' }, [bank.institution, bank.name, bank.mask && `••${bank.mask}`].filter(Boolean).join(' · ')),
    h('b', { class: 'balance' }, bank.balance === null ? '—' : money(bank.balance)),
    bank.available !== null && bank.available !== bank.balance && h('div', { class: 'muted' }, `${money(bank.available)} available`),
    bank.updated_at && h('small', { class: 'muted' }, `Updated ${new Date(bank.updated_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`),
    bank.problem && h('small', {}, signIn ? 'Your bank needs you to sign in again.' : 'Could not get a new balance just now.'),
    signIn && h('button', { class: 'primary', onclick: () => connectBank(true) }, 'Sign in again'),
    test,
    h('div', { class: 'find' }, h('button', { class: 'secondary', disabled: bankLoading, onclick: () => bankDo('refresh') }, bankLoading ? 'Checking…' : 'Refresh'), unlink));
}
function forgetBank() { bank = null; bankAsked = 0; bankLoading = false; }
