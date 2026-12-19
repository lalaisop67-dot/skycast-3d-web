/**
 * Deterministic synthetic forecast in Open-Meteo's response shape. Used when the
 * upstream provider is unreachable (offline dev, tests, outages) so the UI keeps working.
 */
import { WEATHER_TYPES } from './weatherCodes.js';

const CODE_FOR_TYPE = { clear: 0, partly: 2, cloudy: 3, fog: 45, drizzle: 53, rain: 63, snow: 73, storm: 95 };

function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad = (n) => String(n).padStart(2, '0');
const isoLocal = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;

export function demoForecast({ lat, lon, units }) {
  const offsetH = Math.round(lon / 15);
  const now = new Date(Date.now() + offsetH * 3600e3); // "local" time stored in UTC fields
  const dayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const doy = Math.floor((dayStart - Date.UTC(now.getUTCFullYear(), 0, 0)) / 864e5);
  const rand = mulberry32(Math.round(lat * 100) * 7919 + Math.round(lon * 100) * 104729 + doy);

  const seasonal = Math.cos(((doy - 196) / 365) * 2 * Math.PI) * (lat / 90) * 15;
  const base = 30 - Math.abs(lat) * 0.35 + seasonal;
  const toT = (c) => (units === 'imperial' ? c * 9 / 5 + 32 : c);
  const toW = (k) => (units === 'imperial' ? k / 1.609 : k);
  const round1 = (n) => Math.round(n * 10) / 10;

  const days = Array.from({ length: 7 }, (_, i) => {
    const mean = base + (rand() - 0.5) * 8;
    let type = WEATHER_TYPES[Math.floor(rand() * WEATHER_TYPES.length)];
    if (type === 'snow' && mean > 3) type = 'rain';
    if (type === 'rain' && mean < -1) type = 'snow';
    return { i, mean, type, amp: 3 + rand() * 4, wind: 5 + rand() * 30, rainP: ['rain', 'drizzle', 'storm', 'snow'].includes(type) ? 55 + rand() * 40 : rand() * 25 };
  });

  const hourly = { time: [], temperature_2m: [], precipitation_probability: [], weather_code: [], is_day: [] };
  for (let h = 0; h < 7 * 24; h++) {
    const d = days[Math.floor(h / 24)];
    const hour = h % 24;
    hourly.time.push(isoLocal(new Date(dayStart + h * 3600e3)));
    hourly.temperature_2m.push(round1(toT(d.mean + d.amp * Math.sin(((hour - 9) / 24) * 2 * Math.PI))));
    hourly.precipitation_probability.push(Math.round(Math.max(0, Math.min(100, d.rainP + (rand() - 0.5) * 30))));
    hourly.weather_code.push(CODE_FOR_TYPE[d.type]);
    hourly.is_day.push(hour >= 7 && hour < 17 ? 1 : 0);
  }

  const idx = (now.getUTCHours());
  const today = days[0];
  return {
    latitude: lat, longitude: lon, timezone: `UTC${offsetH >= 0 ? '+' : ''}${offsetH}`,
    current: {
      time: isoLocal(now),
      temperature_2m: hourly.temperature_2m[idx],
      apparent_temperature: round1(hourly.temperature_2m[idx] - (units === 'imperial' ? 3 : 1.5)),
      relative_humidity_2m: Math.round(45 + rand() * 45),
      is_day: hourly.is_day[idx],
      precipitation: ['rain', 'storm', 'drizzle'].includes(today.type) ? round1(rand() * 3) : 0,
      weather_code: CODE_FOR_TYPE[today.type],
      cloud_cover: { clear: 5, partly: 40, cloudy: 90, fog: 100 }[today.type] ?? 85,
      pressure_msl: Math.round(1000 + rand() * 30),
      wind_speed_10m: round1(toW(today.wind)),
      wind_direction_10m: Math.round(rand() * 360),
    },
    hourly,
    daily: {
      time: days.map((d) => hourly.time[d.i * 24].slice(0, 10)),
      weather_code: days.map((d) => CODE_FOR_TYPE[d.type]),
      temperature_2m_max: days.map((d) => round1(toT(d.mean + d.amp))),
      temperature_2m_min: days.map((d) => round1(toT(d.mean - d.amp))),
      sunrise: days.map((d) => `${hourly.time[d.i * 24].slice(0, 10)}T07:${pad(10 + d.i * 2)}`),
      sunset: days.map((d) => `${hourly.time[d.i * 24].slice(0, 10)}T16:${pad(40 + d.i)}`),
      uv_index_max: days.map(() => round1(rand() * 8)),
      precipitation_probability_max: days.map((d) => Math.round(d.rainP)),
      precipitation_sum: days.map((d) => (d.rainP > 50 ? round1(rand() * 12) : 0)),
      wind_speed_10m_max: days.map((d) => round1(toW(d.wind * 1.4))),
    },
  };
}

const DEMO_PLACES = [
  ['London', 'England', 'United Kingdom', 'GB', 51.5085, -0.1257, 'Europe/London'],
  ['New York', 'New York', 'United States', 'US', 40.7143, -74.006, 'America/New_York'],
  ['Tokyo', 'Tokyo', 'Japan', 'JP', 35.6895, 139.6917, 'Asia/Tokyo'],
  ['Paris', 'Île-de-France', 'France', 'FR', 48.8534, 2.3488, 'Europe/Paris'],
  ['Sydney', 'New South Wales', 'Australia', 'AU', -33.8678, 151.2073, 'Australia/Sydney'],
  ['Mumbai', 'Maharashtra', 'India', 'IN', 19.0728, 72.8826, 'Asia/Kolkata'],
  ['Delhi', 'Delhi', 'India', 'IN', 28.6519, 77.2315, 'Asia/Kolkata'],
  ['Dubai', 'Dubai', 'United Arab Emirates', 'AE', 25.0772, 55.3093, 'Asia/Dubai'],
  ['San Francisco', 'California', 'United States', 'US', 37.7749, -122.4194, 'America/Los_Angeles'],
  ['Reykjavík', 'Capital Region', 'Iceland', 'IS', 64.1355, -21.8954, 'Atlantic/Reykjavik'],
  ['Cape Town', 'Western Cape', 'South Africa', 'ZA', -33.9258, 18.4232, 'Africa/Johannesburg'],
  ['Rio de Janeiro', 'Rio de Janeiro', 'Brazil', 'BR', -22.9064, -43.1822, 'America/Sao_Paulo'],
];

export function demoPlaces(query) {
  const q = query.toLowerCase();
  return DEMO_PLACES.filter(([name]) => name.toLowerCase().startsWith(q) || name.toLowerCase().includes(q))
    .map(([name, admin1, country, countryCode, latitude, longitude, timezone], i) => ({
      id: 900000 + i, name, admin1, country, countryCode, latitude, longitude, timezone, population: null,
    }));
}
