/**
 * Shared by the Node API and the static (GitHub Pages) build: turns Open-Meteo's
 * column-oriented payload into the app's row-oriented forecast contract.
 */
import { describe } from './weatherCodes.js';

export const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
export const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';

export function forecastParams({ lat, lon, units }) {
  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    current: [
      'temperature_2m', 'relative_humidity_2m', 'apparent_temperature', 'is_day', 'precipitation',
      'weather_code', 'cloud_cover', 'pressure_msl', 'wind_speed_10m', 'wind_direction_10m',
    ].join(','),
    hourly: 'temperature_2m,precipitation_probability,weather_code,is_day',
    daily: [
      'weather_code', 'temperature_2m_max', 'temperature_2m_min', 'sunrise', 'sunset',
      'uv_index_max', 'precipitation_probability_max', 'precipitation_sum', 'wind_speed_10m_max',
    ].join(','),
    timezone: 'auto',
    forecast_days: '7',
  });
  if (units === 'imperial') {
    params.set('temperature_unit', 'fahrenheit');
    params.set('wind_speed_unit', 'mph');
    params.set('precipitation_unit', 'inch');
  }
  return params;
}

export function geocodeParams(query, count = 6) {
  return new URLSearchParams({ name: query, count: String(count), language: 'en', format: 'json' });
}

export function normalizePlaces(data) {
  return (data.results || []).map((r) => ({
    id: r.id,
    name: r.name,
    admin1: r.admin1 || null,
    country: r.country || null,
    countryCode: r.country_code || null,
    latitude: r.latitude,
    longitude: r.longitude,
    timezone: r.timezone || null,
    population: r.population || null,
  }));
}

const UNIT_LABELS = {
  metric: { temperature: '°C', wind: 'km/h', precipitation: 'mm', pressure: 'hPa' },
  imperial: { temperature: '°F', wind: 'mph', precipitation: 'in', pressure: 'hPa' },
};

/** Convert Open-Meteo's column-oriented payload into the app's row-oriented API contract. */
export function normalizeForecast(raw, { units, source }) {
  const c = raw.current;
  const d = raw.daily;
  const h = raw.hourly;
  const cond = describe(c.weather_code);

  const hourKey = c.time.slice(0, 13);
  let start = h.time.findIndex((t) => t.slice(0, 13) === hourKey);
  if (start < 0) start = 0;

  const hourly = h.time.slice(start, start + 24).map((time, i) => {
    const k = start + i;
    const wc = describe(h.weather_code[k]);
    return {
      time,
      temperature: h.temperature_2m[k],
      precipitationProbability: h.precipitation_probability?.[k] ?? null,
      code: wc.code, condition: wc.label, type: wc.type,
      isDay: h.is_day ? Boolean(h.is_day[k]) : null,
    };
  });

  const daily = d.time.map((date, i) => {
    const wc = describe(d.weather_code[i]);
    return {
      date,
      code: wc.code, condition: wc.label, type: wc.type,
      max: d.temperature_2m_max[i],
      min: d.temperature_2m_min[i],
      sunrise: d.sunrise?.[i] ?? null,
      sunset: d.sunset?.[i] ?? null,
      uvIndexMax: d.uv_index_max?.[i] ?? null,
      precipitationProbabilityMax: d.precipitation_probability_max?.[i] ?? null,
      precipitationSum: d.precipitation_sum?.[i] ?? null,
      windSpeedMax: d.wind_speed_10m_max?.[i] ?? null,
    };
  });

  return {
    location: { latitude: raw.latitude, longitude: raw.longitude, timezone: raw.timezone },
    units: { system: units, ...UNIT_LABELS[units] },
    current: {
      time: c.time,
      temperature: c.temperature_2m,
      feelsLike: c.apparent_temperature,
      humidity: c.relative_humidity_2m,
      isDay: Boolean(c.is_day),
      precipitation: c.precipitation,
      cloudCover: c.cloud_cover,
      pressure: c.pressure_msl,
      windSpeed: c.wind_speed_10m,
      windDirection: c.wind_direction_10m,
      uvIndex: daily[0]?.uvIndexMax ?? null,
      code: cond.code, condition: cond.label, type: cond.type,
    },
    hourly,
    daily,
    source,
    fetchedAt: new Date().toISOString(),
  };
}

