import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';
import { HttpError } from '../lib/httpError.js';

const MAX_FAVORITES = 25;

/** JSON-file backed store. Writes are serialized and atomic (tmp file + rename). */
class FavoritesStore {
  constructor(file) {
    this.file = file;
    this.items = null;
    this.queue = Promise.resolve();
  }

  async load() {
    if (this.items) return this.items;
    try {
      const parsed = JSON.parse(await fs.readFile(this.file, 'utf8'));
      this.items = Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      if (err.code !== 'ENOENT') console.warn(`[favorites] could not read store: ${err.message}`);
      this.items = [];
    }
    return this.items;
  }

  persist() {
    const snapshot = JSON.stringify(this.items, null, 2);
    this.queue = this.queue.then(async () => {
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      await fs.writeFile(tmp, snapshot);
      await fs.rename(tmp, this.file);
    });
    return this.queue;
  }

  async list() { return [...(await this.load())]; }

  async add({ name, country, admin1, latitude, longitude }) {
    const items = await this.load();
    const same = (f) => Math.abs(f.latitude - latitude) < 0.01 && Math.abs(f.longitude - longitude) < 0.01;
    if (items.some(same)) throw HttpError.conflict('Location is already a favorite');
    if (items.length >= MAX_FAVORITES) throw HttpError.badRequest(`Maximum of ${MAX_FAVORITES} favorites reached`);
    const fav = { id: randomUUID(), name, country: country ?? null, admin1: admin1 ?? null, latitude, longitude, createdAt: new Date().toISOString() };
    items.push(fav);
    await this.persist();
    return fav;
  }

  async remove(id) {
    const items = await this.load();
    const i = items.findIndex((f) => f.id === id);
    if (i < 0) throw HttpError.notFound('Favorite not found');
    const [removed] = items.splice(i, 1);
    await this.persist();
    return removed;
  }
}

export const favoritesStore = new FavoritesStore(config.favoritesFile);
