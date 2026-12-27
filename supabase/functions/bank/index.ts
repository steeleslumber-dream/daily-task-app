// Shows the balance of one bank account through Plaid. Read only: nothing here can move money.
// Secrets: PLAID_CLIENT_ID, PLAID_SECRET, and PLAID_ENV ("production" for real banks; test banks otherwise).
import { createClient } from 'npm:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const APP = 'https://steeleslumber-dream.github.io/daily-task-app/';
const ENV = Deno.env.get('PLAID_ENV') === 'production' ? 'production' : 'sandbox';
const cors = {
  'Access-Control-Allow-Origin': 'https://steeleslumber-dream.github.io',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
};
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });

async function plaid(path: string, body: Record<string, unknown>) {
  const res = await fetch(`https://${ENV}.plaid.com${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: Deno.env.get('PLAID_CLIENT_ID')?.trim(), secret: Deno.env.get('PLAID_SECRET')?.trim(), ...body }),
    signal: AbortSignal.timeout(25000),
  });
  const json = await res.json();
  if (!res.ok) throw Object.assign(new Error(json.display_message || json.error_message || 'Plaid request failed'), { code: json.error_code });
  return json;
}

// The connection limit on the free plan is small, so only the household that set up this app may link.
async function allowed(userId: string) {
  const { data: home } = await db.from('households').select('id').order('created_at').limit(1).single();
  const { data: me } = await db.from('members').select('household_id').eq('user_id', userId).maybeSingle();
  return !!home && me?.household_id === home.id;
}

const view = (row: any) => !row ? { linked: false, env: ENV } : {
  linked: true, env: ENV, institution: row.institution, account_id: row.account_id, name: row.account_name, mask: row.mask,
  balance: row.balance, available: row.available, updated_at: row.updated_at,
};
const mine = async (userId: string) => (await db.from('bank_links').select('*').eq('user_id', userId).eq('env', ENV).maybeSingle()).data;

async function refresh(row: any) {
  const { accounts } = await plaid('/accounts/balance/get', { access_token: row.access_token, options: { account_ids: [row.account_id] } });
  const a = accounts[0];
  const change = { balance: a.balances.current, available: a.balances.available, updated_at: new Date().toISOString() };
  await db.from('bank_links').update(change).eq('user_id', row.user_id);
  return { ...row, ...change };
}
const choices = async (row: any) => (await plaid('/accounts/get', { access_token: row.access_token })).accounts
  .map((a: any) => ({ account_id: a.account_id, name: a.name, mask: a.mask }));

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Not found' }, 404);
  const token = req.headers.get('Authorization')?.replace(/^Bearer /, '') || '';
  const { data: { user } } = await db.auth.getUser(token);
  if (!user) return reply({ error: 'Sign in again.' }, 401);
  try {
    if (!(await allowed(user.id))) return reply({ error: 'Bank linking is not available for this account.' }, 403);
    const body = await req.json().catch(() => ({}));
    let row = await mine(user.id);
    switch (body.action) {
      case 'status':
      case 'refresh': {
        if (!row?.account_id) return reply(row ? { ...view(row), accounts: await choices(row) } : view(null));
        const stale = !row.updated_at || Date.now() - Date.parse(row.updated_at) > 6 * 3600e3;
        if (body.action === 'refresh' || stale) {
          try { row = await refresh(row); } catch (e: any) { return reply({ ...view(row), problem: e.code || 'UNAVAILABLE' }); }
        }
        return reply(view(row));
      }
      case 'link_token': {
        // With an existing connection, this reopens it so a changed password can be entered again.
        const base = { client_name: 'Daily', language: 'en', country_codes: ['US'], user: { client_user_id: user.id },
          ...(body.update && row ? { access_token: row.access_token } : { products: ['transactions'] }) };
        try { return reply(await plaid('/link/token/create', { ...base, redirect_uri: APP })); }
        catch (e: any) {
          // Until the address is allowed in the Plaid dashboard, link without the bank-app return trip.
          if (!/redirect/i.test(e.message)) throw e;
          return reply(await plaid('/link/token/create', base));
        }
      }
      case 'exchange': {
        const got = await plaid('/item/public_token/exchange', { public_token: String(body.public_token || '') });
        const fresh = { user_id: user.id, env: ENV, access_token: got.access_token, item_id: got.item_id,
          institution: String(body.institution || '').slice(0, 100), account_id: null as string | null, account_name: null as string | null, mask: null as string | null,
          balance: null, available: null, updated_at: null };
        const accounts = await choices(fresh);
        if (accounts.length === 1) Object.assign(fresh, { account_id: accounts[0].account_id, account_name: accounts[0].name, mask: accounts[0].mask });
        const { error } = await db.from('bank_links').upsert(fresh);
        if (error) throw error;
        if (!fresh.account_id) return reply({ ...view(fresh), accounts });
        return reply(view(await refresh(fresh)));
      }
      case 'pick': {
        if (!row) return reply(view(null));
        const a = (await choices(row)).find((c: any) => c.account_id === body.account_id);
        if (!a) return reply({ error: 'That account is not available.' }, 400);
        const change = { account_id: a.account_id, account_name: a.name, mask: a.mask, updated_at: null };
        await db.from('bank_links').update(change).eq('user_id', user.id);
        return reply(view(await refresh({ ...row, ...change })));
      }
      case 'remove': {
        if (row) {
          await plaid('/item/remove', { access_token: row.access_token });
          await db.from('bank_links').delete().eq('user_id', user.id);
        }
        return reply(view(null));
      }
      default: return reply({ error: 'Unknown request' }, 400);
    }
  } catch (e: any) {
    console.error(e.code || '', e.message);
    return reply({ error: e.message || 'Something went wrong' }, 502);
  }
});
