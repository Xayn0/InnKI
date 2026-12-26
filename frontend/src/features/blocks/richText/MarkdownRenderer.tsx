/**
 * Markdown with KaTeX math and GFM tables, used for blocks on the canvas and answers in the chat.
 *
 * The text comes from a language model, so it is untrusted: raw HTML is shown as text, and images
 * are replaced by their description (loading an image URL could leak what is on the canvas to
 * another server).
 */
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { cn } from '@/shared/lib/cn';
import { cssColorOf } from '@/shared/lib/inkColor';
import type { MarkdownProps } from '../components/Markdown';
import { fitToWidth } from './fitToWidth';
import { Formula } from './Formula';
import { healDisplayMath } from './healDisplayMath';
import './markdown.css';
import { MarkdownErrorBoundary } from './MarkdownErrorBoundary';
import { remarkColorSpans } from './remarkColorSpans';
import { remarkMaxDepth } from './remarkMaxDepth';
import { remarkOwnLineMath } from './remarkOwnLineMath';

const REMARK_PLUGINS = [remarkGfm, remarkMath, remarkMaxDepth, remarkOwnLineMath, remarkColorSpans];

function SafeLink({ href, children }: { href?: string; children?: ReactNode }) {
  if (!href) return <>{children}</>;
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    // Relative paths and `#...` fragments only reopen the app itself.
    return <>{children}</>;
  }
  if (url.protocol === 'mailto:') return <a href={href}>{children}</a>;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return <>{children}</>;
  const label = typeof children === 'string' ? children.trim() : null;
  const isBareUrl = label !== null && (label === href || label === href.replace(/^http:\/\//i, ''));
  return (
    <a href={href} title={href} target="_blank" rel="noreferrer">
      {children}
      {!isBareUrl && <span className="text-fg-muted"> ({url.host})</span>}
    </a>
  );
}

const COMPONENTS: Components = {
  // remark-math emits formulas as code with these class names.
  code: ({ className = '', children }) =>
    className.includes('language-math') ? (
      <Formula latex={String(children)} display={!className.includes('math-inline')} />
    ) : (
      <code>{children}</code>
    ),
  pre: ({ node, children }) => {
    const [child] = node?.children ?? [];
    const classes = child?.type === 'element' ? child.properties.className : undefined;
    const isMath = Array.isArray(classes) && classes.includes('language-math');
    return isMath ? children : <pre>{children}</pre>;
  },
  table: ({ children }) => (
    <div className="markdown-table">
      <table>{children}</table>
    </div>
  ),
  a: ({ href, children }) => <SafeLink href={href}>{children}</SafeLink>,
  img: ({ alt }) => <span>{alt}</span>,
  span: ({ node, children, ...props }) => {
    const inkColor = node?.properties?.['data-ink-color'];
    if (typeof inkColor === 'string') {
      return (
        <span {...props} data-ink-color={inkColor} style={{ color: cssColorOf(inkColor) }}>
          {children}
        </span>
      );
    }
    return <span {...props}>{children}</span>;
  },
};

export function MarkdownRenderer({ children, minScale = 0.8, className }: MarkdownProps) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const fit = () => {
      root.dataset.scale = fitToWidth(root, minScale).toFixed(2);
    };
    fit();
    // KaTeX loads its fonts on first use, and they are wider than the fallback.
    document.fonts?.addEventListener('loadingdone', fit);
    return () => document.fonts?.removeEventListener('loadingdone', fit);
  }, [children, minScale]);

  return (
    <div ref={ref} className={cn('markdown', className)}>
      <MarkdownErrorBoundary source={children}>
        <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={COMPONENTS}>
          {healDisplayMath(children)}
        </ReactMarkdown>
      </MarkdownErrorBoundary>
    </div>
  );
}
