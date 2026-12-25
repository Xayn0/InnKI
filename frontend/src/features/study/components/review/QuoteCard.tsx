import type { Quote } from '../../model/quotes';

export function QuoteCard({ quote: { text, author, source } }: { quote: Quote }) {
  return (
    <figure className="py-3 motion-safe:animate-fade-in">
      <blockquote className="text-lg leading-snug font-medium text-pretty">
        {author ? `“${text}”` : text}
      </blockquote>
      {author && (
        <figcaption className="mt-3 text-fg-muted">
          <span className="block">{author}</span>
          {source && <span className="block text-xs">{source}</span>}
        </figcaption>
      )}
    </figure>
  );
}
