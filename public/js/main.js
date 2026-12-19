import { api, STATIC_MODE } from './api.js';
import { WeatherScene, tempToColor } from './scene.js';

/* ---------------------------------------------------------------- helpers */
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const round = (n) => (n == null ? '—' : Math.round(n));
const slug = (s) => encodeURIComponent(String(s).toLowerCase().replace(/\s+/g, '-'));

const ICONS = { clear: ['☀️', '🌙'], partly: ['⛅', '☁️'], cloudy: ['☁️', '☁️'], fog: ['🌫️', '🌫️'], drizzle: ['🌦️', '🌧️'], rain: ['🌧️', '🌧️'], snow: ['❄️', '❄️'], storm: ['⛈️', '⛈️'] };
const icon = (type, isDay = true) => (ICONS[type] || ICONS.cloudy)[isDay ? 0 : 1];
const parseDate = (iso) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const dayName = (iso, i) => (i === 0 ? 'Today' : parseDate(iso).toLocaleDateString(undefined, { weekday: 'short' }));
const hourLabel = (iso) => { const h = Number(iso.slice(11, 13)); return `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`; };
const clock = (iso) => (iso ? hourLabel(iso).replace(/(am|pm)/, `:${iso.slice(14, 16)}$1`) : '—');
const compass = (deg) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];

/* ---------------------------------------------------------------- state */
const DEFAULT_PLACE = { name: 'London', admin1: 'England', country: 'United Kingdom', latitude: 51.5085, longitude: -0.1257 };
const state = {
  place: null,
  units: localStorage.getItem('units') || 'metric',
  data: null,
  selectedDay: 0,
  preview: 'live',
  nightOverride: null,
  favorites: [],
  requestId: 0,
};
const toCelsius = (v) => (state.units === 'imperial' ? ((v - 32) * 5) / 9 : v);

/* ---------------------------------------------------------------- scene */
const scene = new WeatherScene($('#scene'), {
  tooltip: $('#tooltip'),
  onSelectDay: (i) => selectDay(i),
  onHoverDay: (i) => document.querySelectorAll('#daily-list button').forEach((b, k) => b.classList.toggle('hover', k === i)),
});

function syncScene() {
  const c = state.data?.current;
  if (!c) return;
  const type = state.preview === 'live' ? c.type : state.preview;
  const isDay = state.nightOverride === null ? c.isDay : !state.nightOverride;
  scene.setWeather({ type, isDay, windSpeed: state.units === 'imperial' ? c.windSpeed * 1.609 : c.windSpeed, windDirection: c.windDirection, cloudCover: c.cloudCover });
}

/* ---------------------------------------------------------------- rendering */
function renderCurrent() {
  const { current: c, daily, units, source, fetchedAt } = state.data;
  const p = state.place;
  $('#place-name').textContent = p.name;
  $('#place-sub').textContent = [p.admin1, p.country].filter(Boolean).join(', ') || `${p.latitude.toFixed(2)}, ${p.longitude.toFixed(2)}`;
  $('#cur-icon').textContent = icon(c.type, c.isDay);
  $('#cur-temp').textContent = `${round(c.temperature)}°`;
  $('#cur-cond').textContent = c.condition;
  $('#cur-range').textContent = `H ${round(daily[0].max)}°  ·  L ${round(daily[0].min)}°`;
  $('#st-feels').textContent = `${round(c.feelsLike)}${units.temperature}`;
  $('#st-hum').textContent = `${round(c.humidity)}%`;
  $('#st-wind').textContent = `${round(c.windSpeed)} ${units.wind} ${compass(c.windDirection)}`;
  $('#st-pres').textContent = `${round(c.pressure)} ${units.pressure}`;
  $('#st-cloud').textContent = `${round(c.cloudCover)}%`;
  $('#st-uv').textContent = c.uvIndex == null ? '—' : c.uvIndex.toFixed(1);
  const badge = $('#source-badge');
  badge.textContent = source === 'demo' ? 'Demo data' : 'Live';
  badge.title = source === 'demo' ? 'Weather provider unreachable — showing simulated data' : 'Live data from Open-Meteo';
  badge.classList.toggle('demo', source === 'demo');
  $('#updated').textContent = `Updated ${new Date(fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  document.title = `${round(c.temperature)}° ${p.name} — SkyCast 3D`;
  renderFavButton();
}

function renderDaily() {
  const { daily } = state.data;
  const lo = Math.min(...daily.map((d) => d.min)), hi = Math.max(...daily.map((d) => d.max));
  const span = hi - lo || 1;
  $('#daily-list').innerHTML = daily.map((d, i) => {
    const left = ((d.min - lo) / span) * 100, width = Math.max(4, ((d.max - d.min) / span) * 100);
    return `<li><button data-day="${i}" aria-current="${i === state.selectedDay}">
      <span>${esc(dayName(d.date, i))}</span>
      <span title="${esc(d.condition)}">${icon(d.type)}</span>
      <span class="range"><span>${round(d.min)}°</span><span class="bar"><i data-l="${left}" data-w="${width}" data-from="${tempToColor(toCelsius(d.min)).getStyle()}" data-to="${tempToColor(toCelsius(d.max)).getStyle()}"></i></span><span>${round(d.max)}°</span></span>
    </button></li>`;
  }).join('');
  // Apply bar geometry via CSSOM (keeps CSP free of inline styles)
  document.querySelectorAll('#daily-list .bar i').forEach((el) => {
    el.style.left = `${el.dataset.l}%`;
    el.style.width = `${el.dataset.w}%`;
    el.style.background = `linear-gradient(90deg, ${el.dataset.from}, ${el.dataset.to})`;
  });
  renderDayDetail();
}

function renderDayDetail() {
  const d = state.data.daily[state.selectedDay];
  const u = state.data.units;
  const date = parseDate(d.date).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  $('#day-detail').innerHTML = `
    <h3>${icon(d.type)} ${esc(date)} · ${esc(d.condition)}</h3>
    <div><span>Sunrise</span>${esc(clock(d.sunrise))}</div>
    <div><span>Sunset</span>${esc(clock(d.sunset))}</div>
    <div><span>Rain chance</span>${round(d.precipitationProbabilityMax)}%</div>
    <div><span>Precipitation</span>${d.precipitationSum ?? '—'} ${esc(u.precipitation)}</div>
    <div><span>Max wind</span>${round(d.windSpeedMax)} ${esc(u.wind)}</div>
    <div><span>UV max</span>${d.uvIndexMax ?? '—'}</div>`;
}

function renderHourly() {
  const hours = state.data.hourly;
  const W = 1000, H = 150, padX = 24, top = 34, bottom = 112;
  const temps = hours.map((h) => h.temperature);
  const lo = Math.min(...temps), hi = Math.max(...temps), span = hi - lo || 1;
  const x = (i) => padX + (i * (W - padX * 2)) / (hours.length - 1 || 1);
  const y = (t) => bottom - ((t - lo) / span) * (bottom - top - 10) - 6;
  const pts = hours.map((h, i) => [x(i), y(h.temperature)]);

  // Catmull-Rom -> cubic Bézier for a smooth line
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
  }
  const area = `${d} L${pts.at(-1)[0]},${bottom} L${pts[0][0]},${bottom} Z`;
  const cLo = tempToColor(toCelsius(lo)).getStyle(), cHi = tempToColor(toCelsius(hi)).getStyle();
  const step = innerWidth < 700 ? 4 : 2;

  const bars = hours.map((h, i) => {
    const p = (h.precipitationProbability || 0) / 100;
    return p > 0.05 ? `<rect x="${x(i) - 7}" y="${bottom + 4}" width="14" height="${(p * 18).toFixed(1)}" rx="3" fill="#7cc4ff" opacity="${(0.3 + p * 0.6).toFixed(2)}"><title>${Math.round(p * 100)}% chance of precipitation</title></rect>` : '';
  }).join('');
  const labels = hours.map((h, i) => (i % step ? '' : `
      <text x="${x(i)}" y="${pts[i][1] - 12}" text-anchor="middle" class="tval">${round(h.temperature)}°</text>
      <text x="${x(i)}" y="${H - 6}" text-anchor="middle">${i === 0 ? 'Now' : hourLabel(h.time)}</text>
      <text x="${x(i)}" y="18" text-anchor="middle">${icon(h.type, h.isDay ?? true)}</text>`)).join('');

  $('#hourly-chart').innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="hl" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${cLo}"/><stop offset="1" stop-color="${cHi}"/></linearGradient>
        <linearGradient id="ha" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${cHi}" stop-opacity=".35"/><stop offset="1" stop-color="${cLo}" stop-opacity="0"/></linearGradient>
      </defs>
      <path d="${area}" fill="url(#ha)"/>
      <path d="${d}" fill="none" stroke="url(#hl)" stroke-width="3" stroke-linecap="round"/>
      ${bars}
      ${pts.filter((_, i) => !(i % step)).map(([px, py]) => `<circle cx="${px}" cy="${py}" r="3.5" fill="#fff"/>`).join('')}
      ${labels}
    </svg>`;
  $('#hourly-chart').setAttribute('aria-label', `Hourly temperatures from ${round(lo)}° to ${round(hi)}° over the next 24 hours`);
}

function renderScenePillars() {
  const days = state.data.daily.map((d, i) => ({ ...d, labelTop: dayName(d.date, i), labelBottom: `${round(d.max)}° / ${round(d.min)}°` }));
  scene.setForecast(days, toCelsius, (d) => `<strong>${icon(d.type)} ${esc(d.labelTop)}</strong>${esc(d.condition)}<br>High ${round(d.max)}° · Low ${round(d.min)}°<br>Rain ${round(d.precipitationProbabilityMax)}%`);
  scene.setSelectedDay(state.selectedDay);
}

function renderAll() {
  renderCurrent();
  renderDaily();
  renderHourly();
  renderScenePillars();
  syncScene();
}

function selectDay(i) {
  if (!state.data || i < 0 || i >= state.data.daily.length) return;
  state.selectedDay = i;
  scene.setSelectedDay(i);
  document.querySelectorAll('#daily-list button').forEach((b, k) => b.setAttribute('aria-current', String(k === i)));
  renderDayDetail();
}

/* ---------------------------------------------------------------- data loading & routing */
async function loadPlace(place, { push = true } = {}) {
  const id = ++state.requestId;
  state.place = place;
  document.body.classList.add('loading');
  try {
    const data = await api.weather({ lat: place.latitude, lon: place.longitude, units: state.units });
    if (id !== state.requestId) return; // a newer request superseded this one
    state.data = data;
    state.selectedDay = 0;
    renderAll();
    localStorage.setItem('lastPlace', JSON.stringify(place));
    const coords = `lat=${place.latitude.toFixed(4)}&lon=${place.longitude.toFixed(4)}`;
    // Static hosts (GitHub Pages) can't rewrite /city/* paths, so use query-string routes there
    const url = STATIC_MODE ? `${location.pathname}?city=${slug(place.name)}&${coords}` : `/city/${slug(place.name)}?${coords}`;
    if (push && location.pathname + location.search !== url) history.pushState({ place }, '', url);
    else history.replaceState({ place }, '', url);
  } catch (err) {
    if (id === state.requestId) toast(err.message);
  } finally {
    if (id === state.requestId) document.body.classList.remove('loading');
    $('#loader').classList.add('hide');
  }
}

/** Resolve the initial place from the URL (/city/:name or ?city=), then localStorage, then default. */
async function placeFromUrl() {
  const q = new URLSearchParams(location.search);
  const m = location.pathname.match(/^\/city\/([^/]+)/);
  const citySlug = m?.[1] ?? q.get('city');
  const lat = Number(q.get('lat')), lon = Number(q.get('lon'));
  if (citySlug) {
    const name = decodeURIComponent(citySlug).replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    if (q.has('lat') && q.has('lon') && Number.isFinite(lat) && Number.isFinite(lon)) return { name, latitude: lat, longitude: lon };
    try {
      const { results } = await api.geocode(name);
      if (results.length) return results[0];
    } catch { /* fall through */ }
  }
  try { const saved = JSON.parse(localStorage.getItem('lastPlace')); if (saved?.latitude != null) return saved; } catch { /* ignore */ }
  return DEFAULT_PLACE;
}

window.addEventListener('popstate', (e) => {
  if (e.state?.place) loadPlace(e.state.place, { push: false });
});

/* ---------------------------------------------------------------- search (combobox) */
const input = $('#search-input');
const list = $('#search-results');
let results = [];
let active = -1;
let searchAbort;

function showResults(items, emptyMsg) {
  results = items;
  active = items.length ? 0 : -1;
  list.innerHTML = items.length
    ? items.map((r, i) => `<li role="option" id="opt-${i}" data-i="${i}" aria-selected="${i === active}">
        <span>${esc(r.name)}</span><small>${esc([r.admin1, r.country].filter(Boolean).join(', '))}</small></li>`).join('')
    : `<li class="empty">${esc(emptyMsg)}</li>`;
  list.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  input.setAttribute('aria-activedescendant', active >= 0 ? `opt-${active}` : '');
}
function hideResults() {
  list.hidden = true;
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
}
function choose(i) {
  const r = results[i];
  if (!r) return;
  hideResults();
  input.value = '';
  input.blur();
  loadPlace(r);
}

const runSearch = debounce(async (q) => {
  searchAbort?.abort();
  if (q.length < 2) return hideResults();
  searchAbort = new AbortController();
  try {
    const { results: items } = await api.geocode(q, searchAbort.signal);
    showResults(items, `No places match “${q}”`);
  } catch (err) {
    if (err.name !== 'AbortError') showResults([], err.message);
  }
}, 220);

input.addEventListener('input', () => runSearch(input.value.trim()));
input.addEventListener('keydown', (e) => {
  if (list.hidden) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (!results.length) return;
    active = (active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
    list.querySelectorAll('li').forEach((li, i) => li.setAttribute('aria-selected', String(i === active)));
    input.setAttribute('aria-activedescendant', `opt-${active}`);
  } else if (e.key === 'Enter') {
    e.preventDefault();
    choose(active);
  } else if (e.key === 'Escape') {
    hideResults();
  }
});
list.addEventListener('mousedown', (e) => {
  const li = e.target.closest('li[data-i]');
  if (li) { e.preventDefault(); choose(Number(li.dataset.i)); }
});
input.addEventListener('blur', () => setTimeout(hideResults, 120));

/* ---------------------------------------------------------------- favorites */
const isFavorite = () => state.place && state.favorites.find((f) => Math.abs(f.latitude - state.place.latitude) < 0.01 && Math.abs(f.longitude - state.place.longitude) < 0.01);

function renderFavButton() {
  const fav = isFavorite();
  const btn = $('#fav-btn');
  btn.setAttribute('aria-pressed', String(Boolean(fav)));
  const label = fav ? 'Remove from favorites' : 'Save to favorites';
  btn.title = label;
  btn.setAttribute('aria-label', label);
}

function renderFavorites() {
  $('#favorites').innerHTML = state.favorites.map((f) => `
    <span class="fav-chip"><button data-go="${esc(f.id)}">★ ${esc(f.name)}</button><button class="rm" data-rm="${esc(f.id)}" aria-label="Remove ${esc(f.name)}">✕</button></span>`).join('');
  renderFavButton();
}

async function refreshFavorites() {
  try {
    state.favorites = (await api.favorites.list()).favorites;
    renderFavorites();
  } catch (err) { console.warn('Favorites unavailable', err); }
}

$('#favorites').addEventListener('click', async (e) => {
  const go = e.target.closest('[data-go]'), rm = e.target.closest('[data-rm]');
  if (go) loadPlace(state.favorites.find((f) => f.id === go.dataset.go));
  if (rm) {
    try { await api.favorites.remove(rm.dataset.rm); await refreshFavorites(); } catch (err) { toast(err.message); }
  }
});

$('#fav-btn').addEventListener('click', async () => {
  if (!state.place) return;
  try {
    const fav = isFavorite();
    if (fav) await api.favorites.remove(fav.id);
    else {
      const { name, country, admin1, latitude, longitude } = state.place;
      await api.favorites.add({ name, country, admin1, latitude, longitude });
    }
    await refreshFavorites();
  } catch (err) { toast(err.message); }
});

/* ---------------------------------------------------------------- controls */
function setUnitsButtons() {
  document.querySelectorAll('[data-units]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.units === state.units)));
}
document.querySelectorAll('[data-units]').forEach((btn) => btn.addEventListener('click', () => {
  if (btn.dataset.units === state.units) return;
  state.units = btn.dataset.units;
  localStorage.setItem('units', state.units);
  setUnitsButtons();
  if (state.place) loadPlace(state.place, { push: false });
}));

$('#locate-btn').addEventListener('click', () => {
  if (!navigator.geolocation) return toast('Geolocation is not supported by this browser');
  const btn = $('#locate-btn');
  btn.disabled = true;
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      btn.disabled = false;
      loadPlace({ name: 'My location', latitude: pos.coords.latitude, longitude: pos.coords.longitude });
    },
    (err) => { btn.disabled = false; toast(err.code === 1 ? 'Location permission denied' : 'Could not get your location'); },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 },
  );
});

$('#daily-list').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-day]');
  if (b) selectDay(Number(b.dataset.day));
});

$('#preview-select').addEventListener('change', (e) => { state.preview = e.target.value; syncScene(); });
$('#daynight-btn').addEventListener('click', (e) => {
  const live = state.data?.current.isDay ?? true;
  const isNightNow = state.nightOverride === null ? !live : state.nightOverride;
  state.nightOverride = !isNightNow;
  e.currentTarget.setAttribute('aria-pressed', String(state.nightOverride !== !live));
  syncScene();
});
$('#rotate-btn').addEventListener('click', (e) => {
  const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
  e.currentTarget.setAttribute('aria-pressed', String(on));
  scene.setAutoRotate(on);
});

let resizeT;
window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => state.data && renderHourly(), 150); });

// Keyboard: "/" focuses search, ←/→ step through days
window.addEventListener('keydown', (e) => {
  if (e.target.matches('input, select, textarea')) return;
  if (e.key === '/') { e.preventDefault(); input.focus(); }
  if (e.key === 'ArrowRight') selectDay(state.selectedDay + 1);
  if (e.key === 'ArrowLeft') selectDay(state.selectedDay - 1);
});

let toastT;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { el.hidden = true; }, 4000);
}

// Refresh live data every 10 minutes while the tab is visible
setInterval(() => { if (!document.hidden && state.place) loadPlace(state.place, { push: false }); }, 10 * 60 * 1000);

/* ---------------------------------------------------------------- boot */
setUnitsButtons();
refreshFavorites();
loadPlace(await placeFromUrl(), { push: false });
