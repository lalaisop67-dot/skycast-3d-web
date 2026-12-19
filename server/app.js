import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import apiRoutes from './routes/index.js';
import { rateLimit } from './middleware/rateLimit.js';
import { securityHeaders } from './middleware/security.js';
import { requestLogger } from './middleware/logger.js';
import { apiNotFound, errorHandler } from './middleware/errors.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');
const indexHtml = path.join(publicDir, 'index.html');

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');

  app.use(securityHeaders(indexHtml));
  app.use(requestLogger);

  // ---- API ----
  app.use('/api', rateLimit(config.rateLimit), express.json({ limit: '10kb' }), apiRoutes);
  app.use('/api', apiNotFound);

  // ---- Static frontend ----
  const staticOpts = { maxAge: config.env === 'production' ? '1h' : 0 };
  app.use('/vendor/three', express.static(path.join(root, 'node_modules/three'), { ...staticOpts, maxAge: '7d' }));
  app.use('/shared', express.static(path.join(root, 'shared'), staticOpts));
  app.use(express.static(publicDir, staticOpts));

  // SPA fallback for client-side routes such as /city/london
  app.get('*', (req, res, next) => {
    if (!req.accepts('html')) return next();
    res.sendFile(indexHtml);
  });

  app.use(errorHandler);
  return app;
}
