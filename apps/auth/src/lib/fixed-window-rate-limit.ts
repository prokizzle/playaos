interface Entry {
  count: number;
  resetAt: number;
}

export class FixedWindowRateLimitStore {
  private readonly store = new Map<string, Entry>();
  private lastCleanup = Date.now();

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number,
    private readonly cleanupIntervalMs: number,
  ) {}

  isAtLimit(key: string, now: number): boolean {
    this.cleanup(now);
    const entry = this.store.get(key);
    return entry !== undefined && entry.resetAt > now && entry.count >= this.maxRequests;
  }

  increment(key: string, now: number): void {
    const entry = this.store.get(key);
    if (!entry || entry.resetAt <= now) {
      this.store.set(key, { count: 1, resetAt: now + this.windowMs });
      return;
    }

    entry.count += 1;
  }

  clear(): void {
    this.store.clear();
  }

  private cleanup(now: number): void {
    if (now - this.lastCleanup < this.cleanupIntervalMs) return;
    for (const [key, entry] of this.store) {
      if (entry.resetAt <= now) this.store.delete(key);
    }
    this.lastCleanup = now;
  }
}
