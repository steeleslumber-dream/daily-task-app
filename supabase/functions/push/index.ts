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

// One line of today's forecast for the morning summary; the summary still goes out without it.
async function forecast(lat: number, lon: number) {
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${Number(lat)}&longitude=${Number(lon)}&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&temperature_unit=fahrenheit&timezone=auto&forecast_days=1`,
      { signal: AbortSignal.timeout(5000) });
    const { daily: d } = await res.json();
    return `High ${Math.round(d.temperature_2m_max[0])}°, low ${Math.round(d.temperature_2m_min[0])}°, rain ${d.precipitation_probability_max[0] ?? 0}%\n`;
  } catch {
    return '';
  }
}

// Severe and extreme National Weather Service warnings for each device's saved location.
async function warnings(watch: any[]) {
  const places = new Map<string, Promise<any[]>>();
  const lookup = (point: string) => {
    if (!places.has(point)) places.set(point, fetch(`https://api.weather.gov/alerts/active?point=${point}`,
      { headers: { 'User-Agent': CONTACT, Accept: 'application/geo+json' }, signal: AbortSignal.timeout(8000) })
      .then((r) => r.ok ? r.json() : { features: [] })
      .then((j) => (j.features || []).map((f: any) => f.properties)
        .filter((a: any) => a.status === 'Actual' && a.messageType !== 'Cancel' && ['Severe', 'Extreme'].includes(a.severity)))
      .catch(() => []));
    return places.get(point)!;
  };
  const out: any[] = [];
  for (const w of watch) {
    for (const a of await lookup(`${Number(w.lat)},${Number(w.lon)}`)) {
      const { data: fresh } = await db.rpc('push_claim_alert', { sub: w.endpoint, alert: a.id, earlier: (a.references || []).map((r: any) => r.identifier) });
      if (fresh) out.push({ endpoint: w.endpoint, p256dh: w.p256dh, auth: w.auth, title: `⚠️ ${a.event}`, body: String(a.headline || a.event).slice(0, 200), urgent: true });
    }
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  const cfg = await config();
  // GET hands out the public key, which the app needs to subscribe.
  if (req.method === 'GET') return Response.json({ publicKey: cfg.public_key }, { headers: cors });
  // Sending is only for the database, which knows the shared secret.
  if (req.headers.get('x-hook-secret') !== cfg.hook_secret) return new Response('No', { status: 401 });
  const input = await req.json();
  const messages = input.weather ? await warnings(input.weather) : input.messages;
  webpush.setVapidDetails(CONTACT, cfg.public_key, cfg.private_key);
  let sent = 0;
  const failed: unknown[] = [];
  await Promise.all(messages.map(async (m: any) => {
    try {
      const body = m.lat == null ? m.body : (await forecast(m.lat, m.lon)) + m.body;
      await webpush.sendNotification({ endpoint: m.endpoint, keys: { p256dh: m.p256dh, auth: m.auth } },
        JSON.stringify({ title: m.title, body }), { TTL: 3600, urgency: m.urgent ? 'high' : 'normal' });
      sent++;
    } catch (e: any) {
      if (e.statusCode === 404 || e.statusCode === 410) await db.rpc('push_drop', { dead: m.endpoint });
      failed.push(e.statusCode || e.message);
    }
  }));
  return Response.json({ sent, failed });
});
