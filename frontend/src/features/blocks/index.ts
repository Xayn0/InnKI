/** Public API of the blocks feature: rich content on the canvas. See ARCHITECTURE.md §3.2. */
export { BLOCK_WIDTHS } from './blockWidths';
export { BlockView, type BlockViewProps } from './components/BlockView';
export { Markdown } from './components/Markdown';
export { measureBlock, sizeBlock } from './measure/measureBlock';
export { getRichText, loadRichText, useRichText, type RichText } from './richText/loadRichText';
