// Weather for the dashboard. The forecast is from Open-Meteo, severe weather alerts from the US National Weather Service.
// Neither needs a key. The location stays on this device; only rounded coordinates are sent to get the forecast.
const weather = { place: null, data: null, alerts: [], at: 0, day: '', error: '', busy: false };
try { weather.place = JSON.parse(localStorage.getItem('place')); } catch {}

const SKY = [[0, '☀️', 'Clear'], [2, '🌤️', 'Partly cloudy'], [3, '☁️', 'Cloudy'], [48, '🌫️', 'Fog'], [57, '🌦️', 'Drizzle'],
  [67, '🌧️', 'Rain'], [77, '🌨️', 'Snow'], [82, '🌧️', 'Rain showers'], [86, '🌨️', 'Snow showers'], [99, '⛈️', 'Thunderstorms']];
const sky = (code) => SKY.find(([max]) => code <= max) || SKY[2];

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(res.status);
  return res.json();
}

async function loadWeather(force) {
  const p = weather.place, day = new Date().toDateString();
  if (!p || weather.busy || (!force && weather.day === day && Date.now() - weather.at < 30 * 60000)) return;
  weather.busy = true;
  const [forecast, alerts] = await Promise.allSettled([
    getJson(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&current=temperature_2m,apparent_temperature,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&temperature_unit=fahrenheit&timezone=auto&forecast_days=1`),
    getJson(`https://api.weather.gov/alerts/active?point=${p.lat},${p.lon}`),
  ]);
  Object.assign(weather, { busy: false, at: Date.now(), day });
  if (forecast.status === 'fulfilled') { weather.data = forecast.value; weather.error = ''; }
  else { weather.data = null; weather.error = 'Weather is unavailable right now.'; }
  // NWS only covers the US; elsewhere this simply stays empty.
  weather.alerts = alerts.status === 'fulfilled' ? (alerts.value.features || []).map((f) => f.properties).filter((a) => a.status === 'Actual' && a.messageType !== 'Cancel') : [];
  render();
}

function setPlace(place) {
  weather.place = place;
  try { place ? localStorage.setItem('place', JSON.stringify(place)) : localStorage.removeItem('place'); } catch {}
  Object.assign(weather, { data: null, alerts: [], at: 0, error: '' });
  render();
  loadWeather(true);
  // Keep the morning summary's forecast in step with the new place.
  if (canPush) currentSub().then((sub) => sub && db.from('push_subscriptions').update(place ? summaryPlace() : { ...summaryPlace(), on_weather: false }).eq('endpoint', sub.endpoint).or('summary_time.not.is.null,on_weather.eq.true').then()).catch(() => {});
}

const round = (n) => Math.round(n * 100) / 100;

function placeForm(after) {
  const name = h('input', { placeholder: 'City or ZIP code', 'aria-label': 'City or ZIP code', autocomplete: 'postal-code' });
  const msg = h('div', { class: 'msg', role: 'status' });
  return h('div', { class: 'push' },
    h('button', { class: 'primary', type: 'button', onclick: () => {
      if (!navigator.geolocation) return void (msg.textContent = 'This browser cannot share a location. Type a city instead.');
      msg.textContent = 'Finding you…';
      navigator.geolocation.getCurrentPosition(
        (pos) => { after?.(); setPlace({ lat: round(pos.coords.latitude), lon: round(pos.coords.longitude), name: 'Your location' }); },
        () => { msg.textContent = 'Could not get your location. Type a city instead.'; }, { timeout: 10000 });
    } }, 'Use my location'),
    h('form', { class: 'find', onsubmit: async (e) => {
      e.preventDefault();
      const q = name.value.trim();
      if (!q) return;
      msg.textContent = 'Searching…';
      try {
        const hit = (await getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1&countryCode=US`)).results?.[0];
        if (!hit) return void (msg.textContent = 'No match. Try a city name or ZIP code.');
        after?.();
        setPlace({ lat: round(hit.latitude), lon: round(hit.longitude), name: [hit.name, hit.admin1].filter(Boolean).join(', ') });
      } catch { msg.textContent = 'Search failed. Check your connection.'; }
    } }, name, h('button', { class: 'secondary', type: 'submit' }, 'Set')),
    msg);
}

function weatherCard() {
  if (!weather.place) return h('section', { class: 'card' }, h('b', {}, 'Add your local weather'), placeForm());
  const d = weather.data;
  if (!d) return h('section', { class: 'card' }, h('div', { class: 'muted' }, weather.error || 'Loading weather…'),
    weather.error && h('button', { class: 'textbtn', onclick: () => loadWeather(true) }, 'Try again'),
    weather.error && h('button', { class: 'textbtn', onclick: () => setPlace(null) }, 'Change location'));
  const [, icon, label] = sky(d.current.weather_code);
  return h('section', { class: 'card' },
    h('div', { class: 'wx' },
      h('span', { class: 'wx-icon', 'aria-hidden': 'true' }, icon),
      h('b', { class: 'wx-temp' }, `${Math.round(d.current.temperature_2m)}°`),
      h('div', {}, h('span', { class: 'title' }, label),
        h('div', { class: 'muted' }, `Feels ${Math.round(d.current.apparent_temperature)}° · H ${Math.round(d.daily.temperature_2m_max[0])}° L ${Math.round(d.daily.temperature_2m_min[0])}° · Rain ${d.daily.precipitation_probability_max[0] ?? 0}%`))),
    h('div', { class: 'wx-foot muted' },
      h('button', { class: 'textbtn', onclick: () => { const box = sheet(h('div', { class: 'push' }, h('h2', {}, 'Weather location'), placeForm(() => box.close()),
        h('button', { class: 'danger', type: 'button', onclick: () => { box.close(); setPlace(null); } }, 'Turn off weather'))); } }, `${weather.place.name} · Change`),
      h('a', { href: 'https://open-meteo.com/', target: '_blank', rel: 'noopener' }, 'Open-Meteo')));
}
