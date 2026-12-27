import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const CONTACT = 'https://steeleslumber-dream.github.io/daily-task-app/';
const cors = { 'Access-Control-Allow-Origin': 'https://steeleslumber-dream.github.io', 'Access-Control-Allow-Headers': 'authorization, apikey' };

async function config() {
  let { data, error } = await db.rpc('push_config').single();
  if (error) throw error;
  if (!(data as any).public_key) {
    const k = webpush.generateVAPIDKeys();
    await db.rpc('push_save_keys', { pub: k.publicKey, priv: k.privateKey });
    ({ data } = await db.rpc('push_config').single());
  }
  return data as { public_key: string; private_key: string; hook_secret: string };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  const cfg = await config();
  // GET hands out the public key, which the app needs to subscribe.
  if (req.method === 'GET') return Response.json({ publicKey: cfg.public_key }, { headers: cors });
  // Sending is only for the database, which knows the shared secret.
  if (req.headers.get('x-hook-secret') !== cfg.hook_secret) return new Response('No', { status: 401 });
  const { messages } = await req.json();
  webpush.setVapidDetails(CONTACT, cfg.public_key, cfg.private_key);
  let sent = 0;
  const failed: unknown[] = [];
  await Promise.all(messages.map(async (m: any) => {
    try {
      await webpush.sendNotification({ endpoint: m.endpoint, keys: { p256dh: m.p256dh, auth: m.auth } },
        JSON.stringify({ title: m.title, body: m.body }), { TTL: 3600 });
      sent++;
    } catch (e: any) {
      if (e.statusCode === 404 || e.statusCode === 410) await db.rpc('push_drop', { dead: m.endpoint });
      failed.push(e.statusCode || e.message);
    }
  }));
  return Response.json({ sent, failed });
});
