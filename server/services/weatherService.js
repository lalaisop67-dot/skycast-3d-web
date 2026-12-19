import { config } from '../config.js';
import { TtlCache } from '../lib/ttlCache.js';
import { normalizeForecast } from '../../shared/forecast.js';
import { fetchForecast, searchPlaces } from './openMeteo.js';
import { demoForecast, demoPlaces } from '../../shared/demoData.js';

const weatherCache = new TtlCache({ ttlMs: config.weatherCacheTtlMs, maxEntries: 1000 });
const geocodeCache = new TtlCache({ ttlMs: config.geocodeCacheTtlMs, maxEntries: 2000 });
const DEMO_TTL = 60 * 1000; // retry upstream sooner after falling back

export async function getForecast({ lat, lon, units }) {
  // ~1km grid so nearby requests share cache entries
  const key = `${lat.toFixed(2)},${lon.toFixed(2)},${units}`;
  return weatherCache.wrap(key, async () => {
    if (config.forceDemo) return normalizeForecast(demoForecast({ lat, lon, units }), { units, source: 'demo' });
    try {
      return normalizeForecast(await fetchForecast({ lat, lon, units }), { units, source: 'open-meteo' });
    } catch (err) {
      if (!config.demoFallback) throw err;
      console.warn(`[weather] upstream failed (${err.message}); serving demo data`);
      return normalizeForecast(demoForecast({ lat, lon, units }), { units, source: 'demo' });
    }
  }, (v) => (v.source === 'demo' ? DEMO_TTL : config.weatherCacheTtlMs));
}

export async function geocode(query, count = 6) {
  const key = `${query.toLowerCase()}|${count}`;
  return geocodeCache.wrap(key, async () => {
    if (config.forceDemo) return { results: demoPlaces(query).slice(0, count), source: 'demo' };
    try {
      return { results: await searchPlaces(query, count), source: 'open-meteo' };
    } catch (err) {
      if (!config.demoFallback) throw err;
      console.warn(`[geocode] upstream failed (${err.message}); serving demo places`);
      return { results: demoPlaces(query).slice(0, count), source: 'demo' };
    }
  }, (v) => (v.source === 'demo' ? DEMO_TTL : config.geocodeCacheTtlMs));
}

export const cacheStats = () => ({ weather: weatherCache.stats(), geocode: geocodeCache.stats() });
