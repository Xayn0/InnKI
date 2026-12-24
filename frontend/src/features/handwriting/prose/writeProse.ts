/**
 * Writes rendered Markdown: paragraphs, titles, lists, tables, quotes and code. It follows the
 * structure of the elements only. The layout is its own, because handwriting has other proportions
 * than type.
 */
import { combine, EMPTY_BOX, lineArt, type Box, type Placed } from '../layout/box';
import { stack, writeParagraph } from '../layout/paragraph';
import { writeText } from '../layout/writeText';
import { looseLine } from '../pen/shapes';
import { writeInline, type Writing } from './writeInline';
import { writeTable } from './writeTable';

/* Relative to the height of a capital. */
/** Between two paragraphs, there is this much more space than between two lines. */
const EXTRA_BLOCK_GAP = 0.35;
const LIST_INDENT = 0.8;
const QUOTE_INDENT = 0.7;
const MAX_RULE = 12;
const TITLE_SIZE: Record<string, number> = { h1: 1.2, h2: 1.1 };

const BLOCK_ELEMENTS = new Set(
  'address article blockquote div dl figure h1 h2 h3 h4 h5 h6 hr li ol p pre section table ul'.split(
    ' ',
  ),
);

/** Everything in an element, from top to bottom. The baseline is that of the first line. */
export function writeProse(parent: Element, writing: Writing): Box {
  const boxes = groupChildren(parent).map((group) =>
    group instanceof Element ? writeElement(group, writing) : writeLines(group, writing),
  );
  const written = boxes.filter((box) => box.lines.length > 0);
  const isTight = parent.localName === 'li';
  const gap = writing.lineGap + (isTight ? 0 : EXTRA_BLOCK_GAP);
  return stack(written, () => gap * writing.size);
}

/** A title gets nothing but a line under it. */
export function writeTitle(nodes: Iterable<Node>, scale: number, writing: Writing): Box {
  const size = scale * writing.size;
  const pieces = writeInline(nodes, { ...writing, size });
  return writeParagraph(pieces, { ...writing, size, underlined: true }, writing.hand);
}

/** Block elements one by one, and the text between them in groups: list items contain both. */
function groupChildren(parent: Element): Array<Element | Node[]> {
  const groups: Array<Element | Node[]> = [];
  for (const node of parent.childNodes) {
    const last = groups.at(-1);
    if (node instanceof Element && BLOCK_ELEMENTS.has(node.localName)) groups.push(node);
    else if (Array.isArray(last)) last.push(node);
    else groups.push([node]);
  }
  return groups;
}

function writeElement(element: Element, writing: Writing): Box {
  switch (element.localName) {
    case 'p':
      return writeLines(element.childNodes, writing);
    case 'h1':
    case 'h2':
    case 'h3':
      return writeTitle(element.childNodes, TITLE_SIZE[element.localName] ?? 1, writing);
    case 'h4':
    case 'h5':
    case 'h6':
      return writeLines(element.childNodes, { ...writing, firm: true });
    case 'ul':
    case 'ol':
      return writeList(element, writing);
    case 'table':
      return writeTable(element, writing);
    case 'pre':
      return writeCode(element, writing);
    case 'blockquote':
      return writeQuote(element, writing);
    case 'hr': {
      const width = Math.min(writing.maxWidth, MAX_RULE * writing.size);
      const line = looseLine({ x: 0, y: 0 }, { x: width, y: 0 }, writing.size, writing.hand);
      return combine([lineArt([line])], width);
    }
    default:
      return writeProse(element, writing);
  }
}

function writeLines(nodes: Iterable<Node>, writing: Writing): Box {
  return writeParagraph(writeInline(nodes, writing), writing, writing.hand);
}

function writeList(list: Element, writing: Writing): Box {
  const { size, hand } = writing;
  const items = [...list.children].filter((child) => child.localName === 'li');
  const first = Number(list.getAttribute('start') ?? 1);
  const markers = items.map((item, index) => {
    // The box of a task is its marker.
    if (item.querySelector(':scope > input, :scope > p > input')) return EMPTY_BOX;
    return writeText(list.localName === 'ol' ? `${first + index}.` : '•', { size }, hand);
  });
  const widest = Math.max(...markers.map(({ width }) => width));
  const indent = widest > 0 ? Math.max(LIST_INDENT * size, widest + 0.45 * size) : 0;
  const boxes = items.map((item, index) => {
    const content = writeProse(item, { ...writing, maxWidth: writing.maxWidth - indent });
    const marker = markers[index] ?? EMPTY_BOX;
    return combine([
      { box: marker, x: hand.vary(0.06 * size) + 0.06 * size, y: hand.vary(0.04 * size) },
      { box: content, x: indent + hand.vary(0.05 * size), y: 0 },
    ]);
  });
  return stack(boxes, () => writing.lineGap * size);
}

function writeQuote(quote: Element, writing: Writing): Box {
  const { size, hand } = writing;
  const indent = QUOTE_INDENT * size;
  const content = writeProse(quote, { ...writing, maxWidth: writing.maxWidth - indent });
  const [top, bottom] = [
    { x: 0.1 * size, y: -content.ascent },
    { x: 0.1 * size, y: content.descent },
  ];
  const parts: Placed[] = [
    lineArt([looseLine(top, bottom, size, hand)]),
    { box: content, x: indent, y: 0 },
  ];
  return combine(parts);
}

/** Code keeps its lines and their indentation. */
function writeCode(element: Element, writing: Writing): Box {
  const { size, hand } = writing;
  const lines = element.textContent
    .trimEnd()
    .split('\n')
    .map((line) => {
      const indent = (line.length - line.trimStart().length) * 0.4 * size;
      const text = document.createTextNode(line);
      return combine([{ box: writeLines([text], writing), x: indent, y: 0 }]);
    });
  // An empty line is as high as any other.
  const height = { ascent: size, descent: 0.35 * size };
  return stack(
    lines.map((line) => (line.lines.length > 0 ? line : { ...line, ...height })),
    () => writing.lineGap * size + hand.vary(0.03 * size),
  );
}
