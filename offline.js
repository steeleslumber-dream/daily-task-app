// Offline support. The last data seen is kept on this device, and changes made without a connection
// wait in a queue that is replayed, in order, once the server can be reached again.
const SYNCED = ['members', 'spaces', 'items', 'favorites', 'meals', 'packing', 'gift_ideas', 'prices', 'recipes', 'chores', 'spending', 'budgets', 'bill_paid', 'settlements', 'paydays', 'goals', 'households', 'contacts'];
const KEYS = { meals: ['day'], prices: ['store', 'item'], budgets: ['user_id', 'category'], members: ['user_id'], paydays: ['user_id'] };
const sync = { userId: null, cache: {}, outbox: [], down: false, onchange() {}, onsynced() {}, onfail() {} };

function useOfflineStore(userId) {
  if (sync.userId === userId) return;
  sync.userId = userId;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('offline:' + userId)); } catch {}
  sync.cache = saved?.cache || {};
  sync.outbox = saved?.outbox || [];
}
function keepOffline() {
  if (!sync.userId) return;
  try { localStorage.setItem('offline:' + sync.userId, JSON.stringify({ cache: sync.cache, outbox: sync.outbox })); } catch {}
}
function forgetOffline() {
  try { if (sync.userId) localStorage.removeItem('offline:' + sync.userId); } catch {}
  Object.assign(sync, { userId: null, cache: {}, outbox: [] });
}

// A request that never reached the server, as opposed to one the server turned down.
const unreachable = (error) => !!error && /fetch|network|load failed|timed? ?out|abort|jwt|503|502|504/i.test(`${error.message} ${error.code || ''}`);
const newId = () => crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));

function withOffline(client) {
  const send = async ({ table, calls }) => {
    const query = calls.reduce((q, [method, args]) => q[method](...args), client.from(table));
    let timer;
    const slow = new Promise((resolve) => { timer = setTimeout(() => resolve({ data: null, error: { message: 'timeout' } }), 10000); });
    try { return await Promise.race([Promise.resolve(query), slow]); }
    catch (error) { return { data: null, error }; }
    finally { clearTimeout(timer); }
  };

  let flushing = null;
  function flush() {
    flushing ||= (async () => {
      let sent = 0;
      while (sync.outbox.length && navigator.onLine) {
        const job = sync.outbox[0];
        const { error } = await send(job);
        if (unreachable(error)) { sync.down = true; break; }
        // A repeat of an add that did arrive the first time is fine to drop.
        if (error && error.code !== '23505') sync.onfail(error);
        sync.outbox.shift(); sent++; sync.down = false;
        keepOffline();
      }
      if (sent) sync.onchange();
      if (sent && !sync.outbox.length) sync.onsynced();
    })().finally(() => { flushing = null; });
    return flushing;
  }

  const same = (table, a, b) => (KEYS[table] || ['id']).every((k) => a[k] === b[k]);
  const matches = (calls) => (row) => calls.every(([method, args]) => {
    if (method === 'eq') return row[args[0]] === args[1];
    if (method === 'in') return args[1].includes(row[args[0]]);
    if (method === 'ilike') return String(row[args[0]] || '').toLowerCase().includes(args[1].replace(/[%\\]/g, '').toLowerCase());
    return true;
  });

  // Make a change to the copy on this device and report the rows it touched.
  function applyLocal({ table, calls }) {
    const rows = sync.cache[table] ||= [];
    const [op, [value]] = calls[0];
    if (op === 'insert' || op === 'upsert') {
      return [].concat(value).map((v) => {
        const old = rows.find((r) => same(table, r, v));
        if (old) return Object.assign(old, v);
        const row = { created_at: new Date().toISOString(), created_by: sync.userId, user_id: sync.userId,
          ...(table === 'items' && { kind: 'task', starred: false, done_at: null, is_event: false }),
          ...((table === 'packing' || table === 'gift_ideas') && { checked: false }), ...v };
        rows.unshift(row);
        return row;
      });
    }
    const hit = rows.filter(matches(calls));
    if (op === 'update') hit.forEach((r) => Object.assign(r, value));
    if (op === 'delete') sync.cache[table] = rows.filter((r) => !hit.includes(r));
    return hit;
  }

  function readLocal({ table, calls }) {
    const rows = (sync.cache[table] || []).filter(matches(calls));
    for (const [method, args] of calls) {
      if (method !== 'order') continue;
      const [key, opts] = args, way = opts?.ascending === false ? -1 : 1;
      rows.sort((a, b) => way * String(a[key] ?? '').localeCompare(String(b[key] ?? '')));
    }
    return rows;
  }

  async function execute(job) {
    const op = job.calls[0][0];
    const single = job.calls.some(([m]) => m === 'single');
    const answer = (rows) => ({ data: structuredClone(single ? rows[0] ?? null : rows), error: null });
    if (op === 'select') {
      await flush();
      if (!sync.outbox.length && navigator.onLine) {
        const res = await send(job);
        if (!res.error) {
          sync.down = false;
          // Only whole-table reads replace the saved copy; a search must not.
          if (!job.calls.some(([m]) => ['eq', 'in', 'ilike'].includes(m))) { sync.cache[job.table] = structuredClone(res.data); keepOffline(); }
          return res;
        }
        if (!unreachable(res.error)) return res;
        sync.down = true;
      }
      sync.onchange();
      return answer(readLocal(job));
    }
    // Give new rows their id here, so later offline edits can point at them.
    if (op === 'insert' && !KEYS[job.table]) {
      const value = job.calls[0][1][0];
      const stamp = (v) => ({ id: newId(), ...v });
      job.calls[0][1] = [Array.isArray(value) ? value.map(stamp) : stamp(value)];
    }
    if (!sync.outbox.length && navigator.onLine) {
      const res = await send(job);
      if (!res.error) {
        sync.down = false;
        applyLocal(job); keepOffline();
        return res;
      }
      if (!unreachable(res.error)) return res;
      sync.down = true;
    }
    const touched = applyLocal(job);
    sync.outbox.push(job);
    keepOffline();
    sync.onchange();
    return answer(touched);
  }

  function builder(table) {
    const job = { table, calls: [] };
    const chain = new Proxy({}, { get: (_, method) => method === 'then'
      ? (resolve, reject) => execute(job).then(resolve, reject)
      : (...args) => {
        // The action goes first: insert, update, upsert, delete, or a plain select.
        if (['insert', 'update', 'upsert', 'delete'].includes(method)) job.calls.unshift([method, args]);
        else job.calls.push([method, args]);
        return chain;
      } });
    return chain;
  }

  const from = client.from.bind(client);
  const wrapped = Object.create(client);
  Object.assign(wrapped, {
    from: (table) => SYNCED.includes(table) ? builder(table) : from(table),
    rpc: (...args) => client.rpc(...args),
    channel: (...args) => client.channel(...args),
    removeChannel: (...args) => client.removeChannel(...args),
    auth: client.auth,
    flush,
  });
  // send() must reach the real client, not the wrapper.
  client.from = from;
  window.addEventListener('online', () => { sync.down = false; flush().then(() => sync.onsynced()); });
  window.addEventListener('offline', () => sync.onchange());
  setInterval(() => { if (sync.outbox.length) flush(); }, 20000);
  return wrapped;
}

// Who was signed in here, for opening the app with no connection after the sign-in has gone stale.
function storedUser() {
  try { return JSON.parse(localStorage.getItem('sb-atlguqzaewavwgsmopxf-auth-token'))?.user || null; } catch { return null; }
}
