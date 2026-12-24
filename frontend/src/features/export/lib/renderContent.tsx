/**
 * Pictures of what the canvas shows as HTML: typed text, blocks and the notes of AI marks. They are
 * rendered by the same components, and drawn by the browser itself from an SVG with the app's own
 * styles. In that SVG the theme class of the page does not apply, so the colors are those of light
 * paper.
 */
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { loadRichText } from '@/features/blocks';
import {
  ElementContent,
  type CanvasElement,
  type ContentElement,
  type Rect,
} from '@/features/canvas';

export interface ContentPicture {
  image: HTMLCanvasElement;
  /** What it covers, relative to the element's position, in world units. */
  area: Rect;
}

export interface ContentRenderer {
  render(element: ContentElement, pixelsPerUnit: number): Promise<ContentPicture>;
  dispose(): void;
}

/** Room for the parts of letters and formulas that reach beyond their box. */
const PADDING = 4;
/** Safari draws no larger canvas. */
const MAX_PIXELS = 16_000_000;

/** Whether an element is shown as HTML, in part or as a whole. */
export function hasContent(element: CanvasElement): element is ContentElement {
  if (element.type === 'annotation') return element.note !== undefined;
  return element.type === 'block' || element.type === 'text';
}

export async function createContentRenderer(): Promise<ContentRenderer> {
  await loadRichText();
  // Zero-sized and clipped, so that the hidden content cannot make the page scrollable.
  const clip = document.createElement('div');
  clip.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;overflow:hidden;';
  const container = document.createElement('div');
  container.inert = true;
  container.style.cssText = 'position:relative;visibility:hidden;';
  clip.append(container);
  document.body.append(clip);
  const root = createRoot(container);
  const styles = createStyleSource();

  return {
    async render(element, pixelsPerUnit) {
      await mount(root, container, element);
      const area = measure(container);
      const markup = container.cloneNode(true) as HTMLElement;
      const image = await rasterize(markup, area, pixelsPerUnit, await styles());
      return { image, area };
    },
    dispose() {
      root.unmount();
      clip.remove();
    },
  };
}

async function mount(root: Root, container: HTMLElement, element: ContentElement): Promise<void> {
  container.style.width = `${element.width}px`;
  container.style.height = `${element.height}px`;
  const render = (attempt: number) =>
    flushSync(() =>
      root.render(
        // `onPage`: dark ink whatever the theme, as on the white page of a PDF.
        <ElementContent key={`${element.id}-${attempt}`} element={element} onPage />,
      ),
    );
  // The first render makes the browser load the fonts. Wide formulas are fitted when it is mounted
  // again with them.
  render(1);
  await document.fonts.ready;
  render(2);
  await document.fonts.ready;
}

function measure(container: HTMLElement): Rect {
  const origin = container.getBoundingClientRect();
  const box = container.firstElementChild?.getBoundingClientRect() ?? origin;
  return {
    x: box.x - origin.x - PADDING,
    y: box.y - origin.y - PADDING,
    width: box.width + 2 * PADDING,
    height: box.height + 2 * PADDING,
  };
}

async function rasterize(
  content: HTMLElement,
  area: Rect,
  pixelsPerUnit: number,
  css: string,
): Promise<HTMLCanvasElement> {
  const scale = Math.min(pixelsPerUnit, Math.sqrt(MAX_PIXELS / (area.width * area.height)));
  const width = Math.max(1, Math.ceil(area.width * scale));
  const height = Math.max(1, Math.ceil(area.height * scale));

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  style.textContent = css;
  const host = document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
  host.setAttribute('width', '100%');
  host.setAttribute('height', '100%');
  const { fontFamily, lineHeight, fontSize } = getComputedStyle(document.body);
  Object.assign(content.style, {
    visibility: 'visible',
    fontFamily,
    lineHeight,
    fontSize,
    color: 'var(--fg)',
    // Scaled here and not by a viewBox: WebKit places positioned HTML as if there were none.
    transformOrigin: '0 0',
    transform: `scale(${scale}) translate(${-area.x}px, ${-area.y}px)`,
  });
  host.append(content);
  svg.append(style, host);

  const picture = new Image();
  // As a data address, because Chrome would not let a canvas with a blob address be read again.
  picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
  await picture.decode();

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser does not support 2D canvas rendering.');
  context.drawImage(picture, 0, 0, width, height);
  return canvas;
}

/**
 * The app's style sheets as text. An SVG picture loads nothing from outside, so the fonts that are in
 * use are put into it.
 */
function createStyleSource(): () => Promise<string> {
  const fonts = new Map<string, Promise<string>>();
  const fontData = (url: string) => {
    let data = fonts.get(url);
    if (!data) {
      data = readAsDataUrl(url);
      fonts.set(url, data);
    }
    return data;
  };

  async function ruleText(rule: CSSRule, base: string): Promise<string> {
    if (!(rule instanceof CSSFontFaceRule)) return rule.cssText;
    if (!isInUse(rule.style)) return '';
    const source = /url\("?([^")]+)"?\)/.exec(rule.style.getPropertyValue('src'))?.[1];
    if (!source) return '';
    const address = source.startsWith('data:')
      ? source
      : await fontData(new URL(source, base).href);
    const face = ['font-family', 'font-weight', 'font-style']
      .map((name) => `${name}: ${rule.style.getPropertyValue(name) || 'normal'};`)
      .join(' ');
    return `@font-face { ${face} src: url("${address}"); }`;
  }

  return async () => {
    const rules = [...document.styleSheets].flatMap((sheet) =>
      [...sheet.cssRules].map((rule) => ruleText(rule, sheet.href ?? document.baseURI)),
    );
    // White paper, whatever a token says. Blocks and notes are drawn on it.
    return `${(await Promise.all(rules)).join('\n')}\n:root { --paper: #ffffff; }`;
  };
}

function isInUse(face: Pick<CSSStyleDeclaration, 'getPropertyValue'>): boolean {
  const normal = (value: string) => value.replaceAll(/["']/g, '') || 'normal';
  const describe = (family: string, weight: string, style: string) =>
    `${normal(family)} ${normal(weight)} ${normal(style)}`;
  const wanted = describe(
    face.getPropertyValue('font-family'),
    face.getPropertyValue('font-weight'),
    face.getPropertyValue('font-style'),
  );
  return [...document.fonts].some(
    (font) => font.status === 'loaded' && describe(font.family, font.weight, font.style) === wanted,
  );
}

async function readAsDataUrl(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`A font could not be loaded: ${response.status}`);
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Reading a font failed.'));
    reader.readAsDataURL(blob);
  });
}
