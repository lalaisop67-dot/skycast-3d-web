import { Router } from 'express';
import weatherRoutes from './weather.routes.js';
import geocodeRoutes from './geocode.routes.js';
import favoritesRoutes from './favorites.routes.js';
import { cacheStats } from '../services/weatherService.js';
import { config } from '../config.js';

const router = Router();

router.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    uptimeSeconds: Math.round(process.uptime()),
    env: config.env,
    mode: config.forceDemo ? 'demo' : 'live',
    cache: cacheStats(),
  });
});

router.use('/weather', weatherRoutes);
router.use('/geocode', geocodeRoutes);
router.use('/favorites', favoritesRoutes);

export default router;
