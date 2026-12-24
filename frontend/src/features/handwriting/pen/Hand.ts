/** The writing leans to the right by this much for each unit of height. */
const USUAL_SLANT = 0.09;

/**
 * The slant and the irregularity of a hand. All of the latter comes from one seeded sequence of random numbers, so that
 * the same content always looks the same: a preview does not change when it is drawn again.
 */
export class Hand {
  readonly slant: number;
  private state: number;

  constructor(seed: string, slant = USUAL_SLANT) {
    this.slant = slant;
    this.state = hash(seed);
  }

  /** A deviation of at most `amount` in either direction. Small ones are the most likely. */
  vary(amount: number): number {
    return ((this.next() + this.next() + this.next()) / 1.5 - 1) * amount;
  }

  chance(probability: number): boolean {
    return this.next() < probability;
  }

  /** One of the options, or undefined if there are none. */
  pick<T>(options: readonly T[]): T | undefined {
    return options[Math.floor(this.next() * options.length)];
  }

  /** Evenly distributed between 0 and 1 (Mulberry32). */
  private next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  }
}

/** FNV-1a. */
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    value = Math.imul(value ^ text.charCodeAt(index), 0x01000193);
  }
  return value;
}
