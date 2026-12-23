import type { QuizQuestion } from "./types";

/**
 * Deterministic Fisher-Yates shuffle seeded by an integer.
 *
 * Uses a tiny xorshift32 PRNG so the same `seed + input order` always
 * produces the same shuffle. That's what lets a section-quiz session
 * stay stable across a refresh: the URL carries the seed, and the
 * server resolves the same 5 questions every time.
 */
function seededShuffle<T>(arr: T[], seed: number): T[] {
  const out = arr.slice();
  let s = seed | 0 || 1; // xorshift32 chokes on 0
  const rand = (): number => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 0xffffffff);
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Pick `count` questions from the pool deterministically given a seed.
 * If pool is smaller than count, returns the entire pool shuffled.
 */
export function sampleQuestions(
  pool: QuizQuestion[],
  count: number,
  seed: number
): QuizQuestion[] {
  if (pool.length === 0) return [];
  const shuffled = seededShuffle(pool, seed);
  return shuffled.slice(0, Math.min(count, pool.length));
}

/**
 * Default seed for a section-quiz session. Buckets to the current minute
 * so a quick refresh keeps the same set, but a return visit rerolls.
 * Callers can override (e.g. to force a known set in tests).
 */
export function defaultSessionSeed(): number {
  return Math.floor(Date.now() / 60_000);
}
