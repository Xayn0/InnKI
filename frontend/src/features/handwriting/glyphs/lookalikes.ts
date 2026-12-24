/** Characters that a hand writes like others: letters of related scripts, and typographic variants. */

/** For each character that has a glyph, the ones that are written the same way. */
const SAME_AS: Record<string, string> = {
  A: 'ΑА',
  B: 'ΒВ',
  C: 'С',
  E: 'ΕЕ',
  H: 'ΗН',
  I: 'ΙІ',
  J: 'Ј',
  K: 'ΚК',
  M: 'ΜМ',
  N: 'Ν',
  O: 'ΟО',
  P: 'ΡР',
  S: 'Ѕ',
  T: 'ΤТ',
  X: 'ΧХ',
  Z: 'Ζ',
  a: 'а',
  c: 'с',
  e: 'е℮',
  i: 'і',
  j: 'ј',
  o: 'οо',
  p: 'р',
  s: 'ѕ',
  x: 'х',
  y: 'у',
  Γ: 'Г',
  Π: 'П',
  Φ: 'Ф',
  κ: 'к',
  μ: 'µ',
  π: 'п',
  '-': '‐‑',
  '—': '―',
  '/': '⁄∕',
  '·': '⋅',
  '|': '∣',
  '∥': '‖',
  '→': '⟶',
  '←': '⟵',
  '↔': '⟷',
  '⇒': '⟹',
  '⇐': '⟸',
  '⇔': '⟺',
  '↦': '⟼',
  '<': '≺',
  '>': '≻',
  '≤': '⪯⩽',
  '≥': '⪰⩾',
  '⊲': '◃◁',
  '⊳': '▹▷',
  '⊕': '⨁',
  '⊗': '⨂',
  '⊙': '⨀',
  // A box that is filled with ink, such as the one at the end of a proof, would look like a blot.
  '□': '◻☐⬜■▪◼█∎',
  '•': '●∙',
  '∘': '○◦',
  '⋆': '★☆',
  '✓': '✔✅',
  '✗': '✘❌✕',
};

const RAISED: Record<string, string> = {
  0: '⁰',
  1: '¹',
  2: '²',
  3: '³',
  4: '⁴',
  5: '⁵',
  6: '⁶',
  7: '⁷',
  8: '⁸',
  9: '⁹',
  '+': '⁺',
  '−': '⁻',
  '=': '⁼',
  '(': '⁽',
  ')': '⁾',
  n: 'ⁿ',
  i: 'ⁱ',
};

const LOWERED: Record<string, string> = {
  0: '₀',
  1: '₁',
  2: '₂',
  3: '₃',
  4: '₄',
  5: '₅',
  6: '₆',
  7: '₇',
  8: '₈',
  9: '₉',
  '+': '₊',
  '−': '₋',
  '=': '₌',
  '(': '₍',
  ')': '₎',
  a: 'ₐ',
  e: 'ₑ',
  i: 'ᵢ',
  j: 'ⱼ',
  k: 'ₖ',
  n: 'ₙ',
  x: 'ₓ',
};

export interface Lookalike {
  /** The character to write instead. */
  character: string;
  /** In plain text such as x² or v₁. */
  position: 'normal' | 'raised' | 'lowered';
}

const lookalikes = new Map<string, Lookalike>([
  ...entries(SAME_AS, 'normal'),
  ...entries(RAISED, 'raised'),
  ...entries(LOWERED, 'lowered'),
]);

export function findLookalike(character: string): Lookalike | undefined {
  return lookalikes.get(character);
}

function entries(
  table: Record<string, string>,
  position: Lookalike['position'],
): Array<[string, Lookalike]> {
  return Object.entries(table).flatMap(([character, others]) =>
    [...others].map((other): [string, Lookalike] => [other, { character, position }]),
  );
}
