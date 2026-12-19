import { Router } from 'express';
import { asyncHandler, HttpError } from '../lib/httpError.js';
import * as v from '../lib/validate.js';
import { getForecast, geocode } from '../services/weatherService.js';

const router = Router();

/** GET /api/weather?lat=51.5&lon=-0.12&units=metric */
router.get('/', asyncHandler(async (req, res) => {
  const lat = v.number(req.query.lat, 'lat', { min: -90, max: 90 });
  const lon = v.number(req.query.lon, 'lon', { min: -180, max: 180 });
  const units = v.units(req.query.units);
  const forecast = await getForecast({ lat, lon, units });
  res.set('Cache-Control', 'public, max-age=300');
  res.json(forecast);
}));

/** GET /api/weather/city/:name?units=metric — geocode + forecast in one call */
router.get('/city/:name', asyncHandler(async (req, res) => {
  const name = v.string(req.params.name, 'name', { min: 2, max: 80 });
  const units = v.units(req.query.units);
  const { results } = await geocode(name, 1);
  if (!results.length) throw HttpError.notFound(`No location found for "${name}"`);
  const place = results[0];
  const forecast = await getForecast({ lat: place.latitude, lon: place.longitude, units });
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ ...forecast, place });
}));

export default router;
