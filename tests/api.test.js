import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Run fully offline with an isolated favorites file
process.env.WEATHER_FORCE_DEMO = 'true';
process.env.FAVORITES_FILE = path.join(mkdtempSync(path.join(tmpdir(), 'skycast-')), 'favorites.json');
process.env.RATE_LIMIT_MAX = '1000';

const { createApp } = await import('../server/app.js');
let server, base;

before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const get = (p) => fetch(base + p);

test('GET /api/health', async () => {
  const res = await get('/api/health');
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'ok');
});

test('GET /api/weather returns normalized forecast', async () => {
  const res = await get('/api/weather?lat=51.5&lon=-0.12&units=metric');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.units.temperature, '°C');
  assert.equal(body.daily.length, 7);
  assert.equal(body.hourly.length, 24);
  assert.ok(typeof body.current.temperature === 'number');
  assert.ok(['clear', 'partly', 'cloudy', 'fog', 'drizzle', 'rain', 'snow', 'storm'].includes(body.current.type));
});

test('GET /api/weather imperial units', async () => {
  const body = await (await get('/api/weather?lat=40.7&lon=-74&units=imperial')).json();
  assert.equal(body.units.temperature, '°F');
  assert.equal(body.units.wind, 'mph');
});

test('GET /api/weather validates input', async () => {
  for (const q of ['', '?lat=abc&lon=0', '?lat=91&lon=0', '?lat=0&lon=0&units=kelvin']) {
    const res = await get(`/api/weather${q}`);
    assert.equal(res.status, 400, q);
    assert.equal((await res.json()).error.code, 'BAD_REQUEST');
  }
});

test('GET /api/geocode', async () => {
  const body = await (await get('/api/geocode?q=tok')).json();
  assert.equal(body.results[0].name, 'Tokyo');
  assert.equal((await get('/api/geocode?q=a')).status, 400);
});

test('GET /api/weather/city/:name', async () => {
  const res = await get('/api/weather/city/Paris');
  assert.equal(res.status, 200);
  assert.equal((await res.json()).place.name, 'Paris');
  assert.equal((await get('/api/weather/city/Atlantisxyz')).status, 404);
});

test('favorites CRUD', async () => {
  const fav = { name: 'Tokyo', country: 'Japan', latitude: 35.68, longitude: 139.69 };
  const created = await fetch(`${base}/api/favorites`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fav) });
  assert.equal(created.status, 201);
  const { id } = await created.json();

  const dup = await fetch(`${base}/api/favorites`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fav) });
  assert.equal(dup.status, 409);

  const list = await (await get('/api/favorites')).json();
  assert.equal(list.favorites.length, 1);

  assert.equal((await fetch(`${base}/api/favorites/${id}`, { method: 'DELETE' })).status, 204);
  assert.equal((await fetch(`${base}/api/favorites/${id}`, { method: 'DELETE' })).status, 404);
});

test('rejects malformed JSON and unknown API routes', async () => {
  const bad = await fetch(`${base}/api/favorites`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{nope' });
  assert.equal(bad.status, 400);
  assert.equal((await get('/api/nope')).status, 404);
});

test('serves SPA for client routes with security headers', async () => {
  const res = await get('/city/london?lat=51.5&lon=-0.12');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /SkyCast/);
  assert.match(res.headers.get('content-security-policy'), /script-src 'self' 'sha256-/);
});
