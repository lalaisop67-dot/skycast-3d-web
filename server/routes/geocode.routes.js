import { Router } from 'express';
import { asyncHandler } from '../lib/httpError.js';
import * as v from '../lib/validate.js';
import { geocode } from '../services/weatherService.js';

const router = Router();

/** GET /api/geocode?q=lon&count=6 */
router.get('/', asyncHandler(async (req, res) => {
  const q = v.string(req.query.q, 'q', { min: 2, max: 80 });
  const count = v.number(req.query.count, 'count', { min: 1, max: 10, required: false }) ?? 6;
  const data = await geocode(q, Math.round(count));
  res.set('Cache-Control', 'public, max-age=3600');
  res.json(data);
}));

export default router;
