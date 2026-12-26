import { Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';

type Maker =
  | 'google'
  | 'anthropic'
  | 'meta'
  | 'qwen'
  | 'nvidia'
  | 'openai'
  | 'mistral'
  | 'deepseek'
  | 'xai'
  | 'zai'
  | 'particle'
  | 'openrouter'
  | 'cloudflare'
  | 'requesty';

const ICONS: Record<Maker, ReactNode> = {
  google: (
    <>
      <path
        fill="#4285F4"
        d="M23.5 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.57-5.15 3.57-8.83Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24Z"
      />
      <path fill="#FBBC05" d="M5.28 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.28a12 12 0 0 0 0 10.8l4-3.1Z" />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.6l4 3.1C6.23 6.86 8.88 4.75 12 4.75Z"
      />
    </>
  ),
  anthropic: (
    <path
      fill="#D97757"
      d="M12 1.8 13.7 9l6.7-3.4-4 6.2 6.8 2.8-7.4 1.2 2.4 7-5.4-5.2L8.4 23l1.2-7.3-7.5-1.1 6.7-2.8-4.1-6.2L11.4 9 12 1.8Z"
    />
  ),
  meta: (
    <path
      fill="none"
      stroke="#0082FB"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M3.2 14.2c0-3.2 1.8-6.4 4.1-6.4 2.1 0 3.4 2.2 4.7 4.4 1.3 2.2 2.6 4.4 4.7 4.4 2.3 0 4.1-3.2 4.1-6.4 0-1.6-.9-2.4-2.1-2.4-2.1 0-3.6 2.8-5.3 5.5-1.5 2.4-2.8 4.3-4.9 4.3-2.9 0-5.3-1.4-5.3-3.4Z"
    />
  ),
  qwen: (
    <g fill="#615CED">
      {[0, 60, 120].flatMap((angle) => [
        <ellipse
          key={`t${angle}`}
          cx="12"
          cy="6.2"
          rx="2.6"
          ry="4.4"
          transform={angle ? `rotate(${angle} 12 12)` : undefined}
        />,
        <ellipse
          key={`b${angle}`}
          cx="12"
          cy="17.8"
          rx="2.6"
          ry="4.4"
          transform={angle ? `rotate(${angle} 12 12)` : undefined}
        />,
      ])}
    </g>
  ),
  nvidia: (
    <path
      fill="#76B900"
      d="M2.2 12.1c2.4-4.2 6.5-6.6 10.6-6.6 3.7 0 6.8 1.8 8.9 5.3l-1.9 1.1c-1.7-2.8-4.2-4.2-7-4.2-3.2 0-6.4 1.8-8.3 5 1.8 3.2 5 5 8.3 5 2.1 0 4-.8 5.5-2.2l-1.8-1.5a4.6 4.6 0 0 1-3.7 1.7c-2.5 0-4.6-1.6-5.4-3.7 1.4-2 3.3-3.1 5.4-3.1 2.2 0 4.2 1.2 5.3 3.2l-1.8 1c-.8-1.2-2-2-3.5-2-1.2 0-2.4.6-3.2 1.6.6 1 1.8 1.6 3.2 1.6 1 0 1.8-.3 2.5-1l1.5 1.3a6.8 6.8 0 0 1-4 1.3c-2.5 0-4.7-1.4-5.9-3.6l-.5-.6Z"
    />
  ),
  openai: (
    <g fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
      {[0, 60, 120].map((angle) => (
        <rect
          key={angle}
          x="8"
          y="2.8"
          width="8"
          height="12.4"
          rx="4"
          transform={angle ? `rotate(${angle} 12 12)` : undefined}
        />
      ))}
    </g>
  ),
  mistral: (
    <>
      <rect x="2" y="4" width="4" height="4" fill="#F7D046" />
      <rect x="18" y="4" width="4" height="4" fill="#F7D046" />
      <rect x="2" y="8" width="8" height="4" fill="#F2A73B" />
      <rect x="14" y="8" width="8" height="4" fill="#F2A73B" />
      <rect x="2" y="12" width="20" height="4" fill="#EE792F" />
      <rect x="2" y="16" width="4" height="4" fill="#EB5829" />
      <rect x="10" y="16" width="4" height="4" fill="#EB5829" />
      <rect x="18" y="16" width="4" height="4" fill="#EB5829" />
    </>
  ),
  deepseek: (
    <path
      fill="#4D6BFE"
      d="M4.2 14.5c1.8-4.5 5.4-7.3 9.7-7.3 2.3 0 4.5.8 6.1 2.2-1.2.4-2.1 1.2-2.6 2.3 1.4.2 2.6.9 3.4 2-1.3 3.2-4.6 5.5-8.5 5.5-3.4 0-6.5-1.9-8.1-4.7Zm10.6-2.3a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Z"
    />
  ),
  xai: (
    <path
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      d="M5 19 19 5M7 5l4.2 5.4M12.8 13.6 17 19"
    />
  ),
  zai: (
    <>
      <rect x="2" y="2" width="20" height="20" rx="5" fill="#2563EB" />
      <path
        d="M7.5 8h9l-9 8h9"
        fill="none"
        stroke="#fff"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  particle: (
    <>
      <ellipse
        cx="12"
        cy="12"
        rx="9.5"
        ry="4.2"
        fill="none"
        stroke="#8B5CF6"
        strokeWidth="1.9"
        transform="rotate(-28 12 12)"
      />
      <ellipse
        cx="12"
        cy="12"
        rx="9.5"
        ry="4.2"
        fill="none"
        stroke="#8B5CF6"
        strokeWidth="1.9"
        transform="rotate(28 12 12)"
      />
      <circle cx="12" cy="12" r="2.2" fill="#8B5CF6" />
    </>
  ),
  openrouter: (
    <path
      fill="none"
      stroke="#6467F2"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M4 12h6l4-5h6M10 12l4 5h6M17 4l3 3-3 3M17 14l3 3-3 3"
    />
  ),
  cloudflare: (
    <path
      fill="#F38020"
      d="M17.2 17.5H6.8a3.8 3.8 0 0 1-.5-7.6A5.2 5.2 0 0 1 16.4 9a3.4 3.4 0 0 1 4.1 3.3 3.2 3.2 0 0 1-3.3 5.2Z"
    />
  ),
  requesty: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="5" fill="#0F766E" />
      <path
        d="M8.5 16.5V7.5h4.2a2.6 2.6 0 0 1 0 5.2H8.5m3.7 0 3.3 3.8"
        fill="none"
        stroke="#fff"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
};

const MODEL_MATCHERS: ReadonlyArray<readonly [Maker, readonly string[]]> = [
  ['anthropic', ['claude', 'own:anthropic:']],
  ['google', ['gemini', 'gemma', 'own:google:']],
  ['meta', ['llama', 'muse']],
  ['qwen', ['qwen']],
  ['nvidia', ['nemotron', 'own:nvidia:']],
  ['openai', ['gpt', 'own:openai:']],
  ['mistral', ['mistral', 'pixtral', 'own:mistral:']],
  ['deepseek', ['deepseek', 'own:deepseek:']],
  ['xai', ['grok', 'own:xai:']],
  ['zai', ['glm']],
  ['particle', ['particle']],
];

const SERVICE_MATCHERS: Readonly<Record<string, Maker>> = {
  openrouter: 'openrouter',
  anthropic: 'anthropic',
  google: 'google',
  cloudflare: 'cloudflare',
  requesty: 'requesty',
  'z.ai': 'zai',
  nvidia: 'nvidia',
  openai: 'openai',
  mistral: 'mistral',
  deepseek: 'deepseek',
  xai: 'xai',
};

interface CompanyIconProps {
  modelId?: string;
  label?: string;
  service?: string;
  className?: string;
}

export function CompanyIcon({
  modelId = '',
  label = '',
  service = '',
  className,
}: CompanyIconProps) {
  const maker = detectMaker(modelId, label, service);
  const size = cn('size-3.5 shrink-0', className);
  if (!maker) return <Sparkles aria-hidden className={cn(size, 'text-fg-muted')} />;
  return (
    <svg viewBox="0 0 24 24" className={size} aria-hidden="true">
      {ICONS[maker]}
    </svg>
  );
}

function detectMaker(modelId: string, label: string, service: string): Maker | null {
  const text = `${modelId} ${label}`.toLowerCase();
  for (const [maker, needles] of MODEL_MATCHERS) {
    if (needles.some((needle) => text.includes(needle))) return maker;
  }
  return SERVICE_MATCHERS[service.toLowerCase()] ?? null;
}
