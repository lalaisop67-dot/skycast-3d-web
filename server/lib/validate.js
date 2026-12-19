import { HttpError } from './httpError.js';

export function number(value, name, { min, max, required = true } = {}) {
  if (value === undefined || value === '') {
    if (required) throw HttpError.badRequest(`Query parameter "${name}" is required`);
    return undefined;
  }
  const n = Number(value);
  if (!Number.isFinite(n)) throw HttpError.badRequest(`"${name}" must be a number`);
  if ((min !== undefined && n < min) || (max !== undefined && n > max)) {
    throw HttpError.badRequest(`"${name}" must be between ${min} and ${max}`);
  }
  return n;
}

export function string(value, name, { min = 1, max = 100, required = true } = {}) {
  if (value === undefined || value === null || String(value).trim() === '') {
    if (required) throw HttpError.badRequest(`"${name}" is required`);
    return undefined;
  }
  const s = String(value).trim();
  if (s.length < min || s.length > max) {
    throw HttpError.badRequest(`"${name}" must be ${min}-${max} characters`);
  }
  return s;
}

export function units(value) {
  const u = (value || 'metric').toLowerCase();
  if (!['metric', 'imperial'].includes(u)) throw HttpError.badRequest('"units" must be "metric" or "imperial"');
  return u;
}
