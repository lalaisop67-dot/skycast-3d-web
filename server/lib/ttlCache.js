/** Small in-memory TTL cache with LRU eviction and in-flight request de-duplication. */
export class TtlCache {
  constructor({ ttlMs, maxEntries = 500 }) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
    this.map = new Map();
    this.inflight = new Map();
    this.hits = 0;
    this.misses = 0;
  }

  get(key) {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (entry.expires < Date.now()) { this.map.delete(key); return undefined; }
    this.map.delete(key); // refresh LRU position
    this.map.set(key, entry);
    return entry.value;
  }

  set(key, value, ttlMs = this.ttlMs) {
    this.map.delete(key);
    this.map.set(key, { value, expires: Date.now() + ttlMs });
    while (this.map.size > this.maxEntries) this.map.delete(this.map.keys().next().value);
  }

  /** Return cached value or compute it once, even under concurrent requests. */
  async wrap(key, producer, ttlFor = () => this.ttlMs) {
    const cached = this.get(key);
    if (cached !== undefined) { this.hits++; return cached; }
    this.misses++;
    if (this.inflight.has(key)) return this.inflight.get(key);
    const p = (async () => {
      try {
        const value = await producer();
        this.set(key, value, ttlFor(value));
        return value;
      } finally {
        this.inflight.delete(key);
      }
    })();
    this.inflight.set(key, p);
    return p;
  }

  stats() { return { size: this.map.size, hits: this.hits, misses: this.misses }; }
}
