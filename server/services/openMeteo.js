import { config } from '../config.js';
import { HttpError } from '../lib/httpError.js';

import { FORECAST_URL, GEOCODE_URL, forecastParams, geocodeParams, normalizePlaces } from '../../shared/forecast.js';

async function getJson(url) {
  let res;
  try {
    res = await fetch(url, {
      signal: AbortSignal.timeout(config.upstreamTimeoutMs),
      headers: { Accept: 'application/json', 'User-Agent': 'skycast-3d/1.0' },
    });
  } catch (err) {
    throw Object.assign(HttpError.upstream(`Weather provider unreachable: ${err.message}`), { cause: err });
  }
  if (!res.ok) throw HttpError.upstream(`Weather provider responded with ${res.status}`);
  return res.json();
}

export async function fetchForecast({ lat, lon, units }) {
  return getJson(`${FORECAST_URL}?${forecastParams({ lat, lon, units })}`);
}

export async function searchPlaces(query, count = 6) {
  return normalizePlaces(await getJson(`${GEOCODE_URL}?${geocodeParams(query, count)}`));
}
