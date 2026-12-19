const bool = (v, fallback) => (v === undefined ? fallback : /^(1|true|yes)$/i.test(v));

export const config = Object.freeze({
  port: Number(process.env.PORT) || 3000,
  host: process.env.HOST || '0.0.0.0',
  env: process.env.NODE_ENV || 'development',
  // Serve synthetic demo data if the upstream weather provider can't be reached.
  demoFallback: bool(process.env.WEATHER_DEMO_FALLBACK, true),
  // Never call the upstream provider (useful for tests / offline dev).
  forceDemo: bool(process.env.WEATHER_FORCE_DEMO, false),
  upstreamTimeoutMs: Number(process.env.UPSTREAM_TIMEOUT_MS) || 8000,
  weatherCacheTtlMs: Number(process.env.WEATHER_CACHE_TTL_MS) || 10 * 60 * 1000,
  geocodeCacheTtlMs: Number(process.env.GEOCODE_CACHE_TTL_MS) || 24 * 60 * 60 * 1000,
  rateLimit: {
    windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS) || 60 * 1000,
    max: Number(process.env.RATE_LIMIT_MAX) || 120,
  },
  favoritesFile: process.env.FAVORITES_FILE || new URL('../data/favorites.json', import.meta.url).pathname,
});
