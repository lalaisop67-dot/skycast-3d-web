/**
 * Data client. Two modes:
 *  - server (default): talks to the SkyCast Express API under /api
 *  - static (GitHub Pages build, <meta name="skycast-mode" content="static">): calls Open-Meteo
 *    directly from the browser (CORS-enabled) and keeps favorites in localStorage.
 */
import { FORECAST_URL, GEOCODE_URL, forecastParams, geocodeParams, normalizePlaces, normalizeForecast } from '../shared/forecast.js';
import { demoForecast, demoPlaces } from '../shared/demoData.js';

export const STATIC_MODE = document.querySelector('meta[name="skycast-mode"]')?.content === 'static';

async function request(path, { method = 'GET', body, signal } = {}) {
  const res = await fetch(path, {
    method,
    signal,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.message || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

const serverApi = {
  geocode: (q, signal) => request(`/api/geocode?${new URLSearchParams({ q, count: 6 })}`, { signal }),
  weather: ({ lat, lon, units }, signal) => request(`/api/weather?${new URLSearchParams({ lat, lon, units })}`, { signal }),
  favorites: {
    list: () => request('/api/favorites'),
    add: (fav) => request('/api/favorites', { method: 'POST', body: fav }),
    remove: (id) => request(`/api/favorites/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  },
};

/* ---------------- static (browser-only) implementation ---------------- */
const cache = new Map();
const TTL = 10 * 60 * 1000;
const FAV_KEY = 'skycast:favorites';

async function getJson(url, signal) {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Weather provider responded with ${res.status}`);
  return res.json();
}

async function cached(key, producer) {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  const value = await producer();
  cache.set(key, { value, expires: Date.now() + (value.source === 'demo' ? 60e3 : TTL) });
  return value;
}

const readFavs = () => { try { return JSON.parse(localStorage.getItem(FAV_KEY)) || []; } catch { return []; } };
const writeFavs = (f) => localStorage.setItem(FAV_KEY, JSON.stringify(f));

const staticApi = {
  geocode: (q, signal) => {
    if (q.trim().length < 2) return Promise.reject(new Error('Type at least 2 characters'));
    return cached(`g:${q.toLowerCase()}`, async () => {
      try {
        return { results: normalizePlaces(await getJson(`${GEOCODE_URL}?${geocodeParams(q, 6)}`, signal)), source: 'open-meteo' };
      } catch (err) {
        if (err.name === 'AbortError') throw err;
        return { results: demoPlaces(q).slice(0, 6), source: 'demo' };
      }
    });
  },
  weather: ({ lat, lon, units }, signal) => cached(`w:${lat.toFixed(2)},${lon.toFixed(2)},${units}`, async () => {
    try {
      return normalizeForecast(await getJson(`${FORECAST_URL}?${forecastParams({ lat, lon, units })}`, signal), { units, source: 'open-meteo' });
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      console.warn('Open-Meteo unreachable, using demo data:', err.message);
      return normalizeForecast(demoForecast({ lat, lon, units }), { units, source: 'demo' });
    }
  }),
  favorites: {
    list: async () => ({ favorites: readFavs() }),
    add: async ({ name, country, admin1, latitude, longitude }) => {
      const favs = readFavs();
      if (favs.some((f) => Math.abs(f.latitude - latitude) < 0.01 && Math.abs(f.longitude - longitude) < 0.01)) {
        throw new Error('Location is already a favorite');
      }
      if (favs.length >= 25) throw new Error('Maximum of 25 favorites reached');
      const fav = { id: crypto.randomUUID(), name, country: country ?? null, admin1: admin1 ?? null, latitude, longitude, createdAt: new Date().toISOString() };
      writeFavs([...favs, fav]);
      return fav;
    },
    remove: async (id) => { writeFavs(readFavs().filter((f) => f.id !== id)); return null; },
  },
};

export const api = STATIC_MODE ? staticApi : serverApi;
