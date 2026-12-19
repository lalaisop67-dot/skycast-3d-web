import { Router } from 'express';
import { asyncHandler } from '../lib/httpError.js';
import * as v from '../lib/validate.js';
import { favoritesStore } from '../services/favoritesStore.js';

const router = Router();

/** GET /api/favorites */
router.get('/', asyncHandler(async (req, res) => {
  res.json({ favorites: await favoritesStore.list() });
}));

/** POST /api/favorites  { name, country?, admin1?, latitude, longitude } */
router.post('/', asyncHandler(async (req, res) => {
  const body = req.body || {};
  const fav = await favoritesStore.add({
    name: v.string(body.name, 'name', { max: 100 }),
    country: v.string(body.country, 'country', { max: 100, required: false }),
    admin1: v.string(body.admin1, 'admin1', { max: 100, required: false }),
    latitude: v.number(body.latitude, 'latitude', { min: -90, max: 90 }),
    longitude: v.number(body.longitude, 'longitude', { min: -180, max: 180 }),
  });
  res.status(201).location(`/api/favorites/${fav.id}`).json(fav);
}));

/** DELETE /api/favorites/:id */
router.delete('/:id', asyncHandler(async (req, res) => {
  await favoritesStore.remove(v.string(req.params.id, 'id', { max: 64 }));
  res.status(204).end();
}));

export default router;
