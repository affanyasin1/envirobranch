// Deterministic seeded random number generator (mulberry32).
// The full MVP must run without an API key, and repeated seeded runs
// must produce identical reproducible results, so every source of randomness
// in the simulation flows through this class.

export type RngState = { state: number; draws: number };

export class SeededRng {
  private state: number;
  private draws: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
    if (this.state === 0) this.state = 0x6d2b79f5;
    this.draws = 0;
  }

  /** Uniform float in [0, 1). */
  next(): number {
    this.draws++;
    // Keep the internal state as an unsigned 32-bit value so it is stable,
    // serializable and identical after save/load (canonical mulberry32).
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Integer in [min, maxExclusive). */
  int(min: number, maxExclusive: number): number {
    return min + Math.floor(this.next() * (maxExclusive - min));
  }

  /** Float in [min, max). */
  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  pick<T>(arr: readonly T[]): T {
    return arr[this.int(0, arr.length)];
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  getState(): RngState {
    return { state: this.state, draws: this.draws };
  }

  setState(s: RngState): void {
    this.state = s.state >>> 0;
    this.draws = s.draws;
  }
}

/** Stable 32-bit hash so a seed string always maps to the same numeric seed. */
export function hashString(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
