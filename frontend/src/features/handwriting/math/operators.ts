/**
 * What kind of symbol a character is in a formula. MathML leaves the spacing around operators to
 * the browser's own dictionary, so this is the part of it that handwriting needs.
 */

/** The classes of TeX. `space` is an explicit gap, `ordinary` everything that needs none. */
export type AtomClass =
  'ordinary' | 'function' | 'binary' | 'relation' | 'open' | 'close' | 'punctuation' | 'space';

const RELATIONS = new Set(
  '=≠<>≤≥≪≫≈∼≃≅≡≢∈∉∋⊂⊃⊆⊇⊊⊄⊈∝⊥∥∣|⊢⊨:≔→←↔↦⇒⇐⇔⟶⟵⟷⟹⟸⟺⟼↑↓↪↠⇝≺≻⪯⪰⊑⊒≐≜∤∦⊲⊳⊴⊵↩⇌↗↘↙↖↕⇑⇓↛⇏',
);
const BINARY = new Set('+−-±∓×·⋅÷∗⋆∘∙∪∩∧∨∖⊕⊖⊗⊙⊎⊔⊓△▹◃∔⋉⋊');
const OPEN = new Set('([{⟨⌊⌈');
const CLOSE = new Set(')]}⟩⌋⌉!?');
const PUNCTUATION = new Set(',;');

export const LARGE_OPERATORS = new Set('∑∏∐∫∬∭∮⋃⋂⋁⋀⨁⨂⨀⨆');
/** They get as long as what is written on them. */
export const LONG_ARROWS = new Set('→←↔⇒⇐⇔↦⟶⟵⟷⟹⟸⟺⟼↠↪↩⇀↼⇌');
export const INTEGRALS = new Set('∫∬∭∮');
/** Symbols that grow with what they enclose. */
export const DELIMITERS = new Set('()[]{}⟨⟩⌊⌋⌈⌉|∣∥/↑↓');

export function classOfSymbol(symbol: string): AtomClass {
  if (LARGE_OPERATORS.has(symbol)) return 'function';
  if (RELATIONS.has(symbol)) return 'relation';
  if (BINARY.has(symbol)) return 'binary';
  if (OPEN.has(symbol)) return 'open';
  if (CLOSE.has(symbol)) return 'close';
  if (PUNCTUATION.has(symbol)) return 'punctuation';
  return 'ordinary';
}

/** A sign at the start, or after another operator, belongs to its number: −1, a = −b. */
export function isSign(before: AtomClass | null): boolean {
  return (
    before === null || ['function', 'binary', 'relation', 'open', 'punctuation'].includes(before)
  );
}

/** The gap between two neighbors, relative to the height of a capital. */
export function gapBetween(before: AtomClass, after: AtomClass): number {
  if (before === 'relation' || after === 'relation') return 0.36;
  if (before === 'binary' || after === 'binary') return 0.27;
  if (before === 'punctuation') return 0.46;
  if (before === 'function') return after === 'open' ? 0.1 : 0.28;
  if (after === 'function') return 0.28;
  if (after === 'open') return 0.17;
  return 0.13;
}
