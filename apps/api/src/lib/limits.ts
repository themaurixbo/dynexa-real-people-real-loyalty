import { HttpError } from "./errors.js";

const windows = new Map<string, { count: number; resetAt: number }>();

setInterval(() => {
  const now = Date.now();
  for (const [key, w] of windows) if (w.resetAt <= now) windows.delete(key);
}, 60_000).unref();

/**
 * Fixed-window counter kept in memory (one API process). Throws 429 once `max`
 * calls with the same key land inside `windowMs`.
 */
export function limit(key: string, max: number, windowMs: number, now = Date.now()): void {
  const w = windows.get(key);
  if (!w || w.resetAt <= now) {
    windows.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  if (w.count >= max) throw new HttpError(429, "Too many requests. Try again later.");
  w.count += 1;
}

export function resetLimits(): void {
  windows.clear();
}
