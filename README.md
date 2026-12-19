# SkyCast 3D — Interactive Weather Forecast

A full-stack weather app with a real-time **Three.js 3D scene** that reacts to the forecast
(rain, snow, thunderstorms with lightning, fog, drifting clouds, day/night, wind) and an
**Express REST API** that proxies, normalizes and caches [Open-Meteo](https://open-meteo.com/) data.
No API keys required.

**Live site:** https://lalaisop67-dot.github.io/skycast-3d-web/

## Quick start

```bash
npm install
npm start          # http://localhost:3000
npm run dev        # auto-restart on server changes
npm test           # API integration tests (offline, demo data)
```

Requires Node.js ≥ 18.17.

## Deployment

**GitHub Pages (static, no backend):** every push to `main` runs `.github/workflows/deploy-pages.yml`.
That workflow runs the tests, builds `dist/` with `npm run build:static` and publishes it.
In this mode the browser calls Open-Meteo directly and favorites are saved in the browser.
One-time setup: **Settings → Pages → Source: GitHub Actions**. The site goes live at
`https://<user>.github.io/<repo>/`.

**Full stack (Express API + frontend):** on [Render](https://render.com), choose **New → Blueprint** and pick this
repo. `render.yaml` sets everything up. Railway, Fly.io or any Node host also works with `npm ci && npm start`.

## Features

**3D scene (`public/js/scene.js`)**
- Floating low-poly island with trees, a cabin (window glows at night), pond, and a windsock that follows real wind direction and speed
- Weather effects: gradient sky shader, stars and moon at night, volumetric-style clouds scaled by cloud cover, GPU-updated rain streaks and snowflakes, lightning bolts with flashes, exponential fog
- Smooth animated transitions between weather states; snow gradually blankets the ground
- **7-day forecast as interactive 3D pillars**: height = high temp, color = temperature, base = low temp. Hover for a tooltip, click to select a day
- Orbit controls (drag/zoom), auto-rotate toggle, scene preview selector, day/night override; respects `prefers-reduced-motion`

**UI**
- City search with debounced autocomplete and full keyboard navigation (ARIA combobox)
- Geolocation, °C/°F toggle, favorites (stored server-side)
- Current conditions, smooth SVG hourly chart with precipitation bars, 7-day list with temperature range bars and day details
- Client-side routes: `/city/<name>?lat=..&lon=..` (shareable, back/forward work); `/city/<name>` alone is geocoded
- Keyboard shortcuts: `/` focuses search, `←`/`→` change day
- Responsive layout for mobile

## API

All errors use `{ "error": { "code": "...", "message": "..." } }`.

| Method | Route | Description |
|---|---|---|
| GET | `/api/health` | Status, uptime, cache hit stats |
| GET | `/api/weather?lat=&lon=&units=metric\|imperial` | Current conditions, next 24 hours, 7 days |
| GET | `/api/weather/city/:name?units=` | Geocode and forecast in one call |
| GET | `/api/geocode?q=&count=` | City search (2–80 chars, up to 10 results) |
| GET | `/api/favorites` | List favorites |
| POST | `/api/favorites` | Body `{ name, latitude, longitude, country?, admin1? }` → 201 (409 if duplicate) |
| DELETE | `/api/favorites/:id` | 204, or 404 |

Each `current`, `hourly` and `daily` row includes a `type` (`clear`, `partly`, `cloudy`, `fog`, `drizzle`, `rain`, `snow`, `storm`) derived from WMO codes, which drives the 3D scene.

## Architecture

```
server/
  index.js              # boot + graceful shutdown
  app.js                # express app: middleware, /api, static, SPA fallback
  config.js             # env-driven config
  routes/               # weather, geocode, favorites, index (health + mounting)
  services/
    openMeteo.js        # upstream HTTP client (timeouts)
    weatherService.js   # normalization, TTL caching, demo fallback
    demoData.js         # deterministic simulated forecast when offline
    favoritesStore.js   # JSON file store, atomic serialized writes
  middleware/           # rate limit, security headers (CSP), logging, errors
  lib/                  # validation, HttpError, TTL+LRU cache, WMO codes
public/
  index.html, css/styles.css
  js/main.js            # state, routing, rendering, search, favorites
  js/scene.js           # Three.js scene
  js/api.js             # fetch client
tests/api.test.js       # node:test integration tests
```

**Production details:** strict CSP (the inline import map is allowed by its SHA-256 hash, computed at startup), per-IP rate limiting with `RateLimit-*` headers, input validation, a TTL+LRU cache that also de-duplicates in-flight requests, upstream timeouts, `Cache-Control` headers, and graceful shutdown.

## Configuration

See `.env.example`. Notable settings:
- `WEATHER_DEMO_FALLBACK=true` (default): if Open-Meteo can't be reached, the API serves simulated data marked `source: "demo"`, and the UI shows a "Demo data" badge.
- `WEATHER_FORCE_DEMO=true`: run fully offline.

> Favorites are global (no user accounts) and the rate limiter and cache are in-memory. For multi-instance deployments, move these to a database or Redis.
