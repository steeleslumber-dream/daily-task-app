alter table public.push_subscriptions add column on_weather boolean not null default false;

create table private.weather_sent (
  endpoint text not null references public.push_subscriptions(endpoint) on delete cascade,
  alert_id text not null,
  sent_at timestamptz not null default now(),
  primary key (endpoint, alert_id)
);
alter table private.weather_sent enable row level security;

-- True the first time a warning reaches a device. An update to one already sent stays quiet.
create function public.push_claim_alert(sub text, alert text, earlier text[]) returns boolean
language plpgsql security definer set search_path = '' as $$
declare fresh boolean;
begin
  fresh := not exists (select 1 from private.weather_sent where endpoint = sub and alert_id = any(earlier));
  insert into private.weather_sent(endpoint, alert_id) values (sub, alert) on conflict do nothing;
  return fresh and found;
end $$;
revoke all on function public.push_claim_alert(text, text, text[]) from public, anon, authenticated;
grant execute on function public.push_claim_alert(text, text, text[]) to service_role;

create function private.check_weather() returns void
language plpgsql security definer set search_path = '' as $$
declare watch jsonb;
begin
  delete from private.weather_sent where sent_at < now() - interval '14 days';
  select jsonb_agg(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth, 'lat', lat, 'lon', lon))
    into watch from public.push_subscriptions where on_weather and lat is not null and lon is not null;
  if watch is null then return; end if;
  perform net.http_post(
    url := 'https://atlguqzaewavwgsmopxf.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-hook-secret', (select hook_secret from private.push_config)),
    body := jsonb_build_object('weather', watch),
    timeout_milliseconds := 30000);
end $$;
revoke all on function private.check_weather() from public, anon, authenticated;
select cron.schedule('severe-weather', '*/5 * * * *', 'select private.check_weather()');
