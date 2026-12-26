const USUAL_SLANT = 0.09;

export class Hand {
  readonly slant: number;
  private state: number;

  constructor(seed: string, slant = USUAL_SLANT) {
    this.slant = slant;
    this.state = hash(seed);
  }

  vary(amount: number): number {
    return ((this.next() + this.next() + this.next()) / 1.5 - 1) * amount;
  }

  chance(probability: number): boolean {
    return this.next() < probability;
  }

  pick<T>(options: readonly T[]): T | undefined {
    return options[Math.floor(this.next() * options.length)];
  }

  private next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  }
}

function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    value = Math.imul(value ^ text.charCodeAt(index), 0x01000193);
  }
  return value;
}
