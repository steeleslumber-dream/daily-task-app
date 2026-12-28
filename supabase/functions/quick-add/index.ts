// Adds one task from an Apple Shortcut. The caller proves who they are with their private key,
// so this runs without a sign-in token. It can only add: nothing is ever read back out.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { parse } from './parse.js';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const say = (message: string, status = 200) => new Response(message, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return say('Send a POST request.', 405);
  try {
    const body = await req.json().catch(() => ({}));
    const key = String(body.key ?? '').trim(), text = String(body.text ?? '').trim().slice(0, 500);
    if (!/^[0-9a-f]{48}$/.test(key)) return say('That Siri key is not valid.', 401);
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const { data: owner } = await db.from('quick_keys').select('user_id').eq('key_hash', hash).maybeSingle();
    if (!owner) return say('That Siri key is not valid. Make a new one in Daily settings.', 401);
    if (!text) return say('I did not catch anything, so nothing was added.', 400);

    const { data: me } = await db.from('members').select('household_id').eq('user_id', owner.user_id).single();
    const { count } = await db.from('items').select('id', { count: 'exact', head: true })
      .eq('created_by', owner.user_id).gte('created_at', new Date(Date.now() - 3600e3).toISOString());
    if ((count ?? 0) >= 100) return say('That is a lot of items in one hour. Try again later.', 429);

    const { data: sub } = await db.from('push_subscriptions').select('timezone').eq('user_id', owner.user_id).limit(1);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: sub?.[0]?.timezone || 'America/Chicago' }).format(new Date());
    const task = parse(text, today);
    if (!task.title) return say('I did not catch a task, so nothing was added.', 400);

    const { data: spaces } = await db.from('spaces').select('id,name,owner_id,shared').eq('household_id', me!.household_id).eq('kind', 'tasks');
    const space = task.list === 'Work'
      ? spaces?.find((s) => s.name === 'Work' && s.owner_id === owner.user_id)
      : spaces?.find((s) => s.name === 'Home' && s.shared);
    if (!space) return say(`I could not find your ${task.list} list.`, 500);

    const { error } = await db.from('items').insert({ space_id: space.id, title: task.title, due_date: task.date, due_time: task.time,
      kind: task.kind, repeat: task.repeat, is_event: !!task.kind, created_by: owner.user_id });
    if (error) throw error;

    const day = task.date === today ? 'today' : new Date(task.date + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
    const clock = task.time ? ' at ' + new Date(`2000-01-01T${task.time}:00Z`).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }) : '';
    return say(`Added ${task.title} to ${task.list} for ${day}${clock}.`);
  } catch (error) {
    console.error(error);
    return say('Something went wrong, so nothing was added.', 500);
  }
});
