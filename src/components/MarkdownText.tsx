import type { ReactNode } from 'react';

interface MarkdownTextProps {
  content: string;
  className?: string;
}

/**
 * Renders inline bold (**text**) and inline code (`code`) safely as React nodes
 * without ever exposing raw ** or ### syntax on screen.
 */
function renderInlineFormatting(text: string, keyPrefix: string): ReactNode[] {
  const tokens: ReactNode[] = [];
  const regex = /\*\*(.+?)\*\*|`([^`]+)`/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    if (match[1] !== undefined) {
      tokens.push(
        <strong key={`${keyPrefix}-b-${idx++}`} className="font-extrabold text-text-primary">
          {match[1]}
        </strong>,
      );
    } else if (match[2] !== undefined) {
      tokens.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          className="rounded bg-bg-elevated px-1.5 py-0.5 text-xs font-semibold text-accent-cyan"
        >
          {match[2]}
        </code>,
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    // Strip any stray unmatched asterisks so raw markdown tokens never leak
    tokens.push(text.slice(lastIndex).replace(/\*\*/g, ''));
  }

  return tokens;
}

/**
 * Lightweight, XSS-safe Markdown block renderer for AI Coach feedback:
 * supports headings (# / ## / ###), bullet lists, numbered lists, bold text, and paragraphs.
 */
export function MarkdownText({ content, className = '' }: MarkdownTextProps) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let listItems: { ordered: boolean; items: string[] } | null = null;
  let keyCounter = 0;

  const flushList = () => {
    if (!listItems) return;
    const current = listItems;
    const k = `list-${keyCounter++}`;
    if (current.ordered) {
      blocks.push(
        <ol key={k} className="space-y-1.5 pl-4 text-sm leading-relaxed text-text-primary list-decimal">
          {current.items.map((item, idx) => (
            <li key={`${k}-${idx}`} className="pl-1">
              {renderInlineFormatting(item, `${k}-${idx}`)}
            </li>
          ))}
        </ol>,
      );
    } else {
      blocks.push(
        <ul key={k} className="space-y-1.5 pl-1 text-sm leading-relaxed text-text-primary">
          {current.items.map((item, idx) => (
            <li key={`${k}-${idx}`} className="flex items-start gap-2">
              <span
                aria-hidden="true"
                className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-volt"
              />
              <span className="min-w-0 flex-1">
                {renderInlineFormatting(item, `${k}-${idx}`)}
              </span>
            </li>
          ))}
        </ul>,
      );
    }
    listItems = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      continue;
    }

    // Headings (#, ##, ###, ####)
    const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      flushList();
      const titleText = headingMatch[1].replace(/\*\*/g, '').trim();
      blocks.push(
        <h4
          key={`h-${keyCounter++}`}
          className="pt-1 text-sm font-extrabold tracking-tight text-accent-volt first:pt-0"
        >
          {titleText}
        </h4>,
      );
      continue;
    }

    // Unordered bullets (-, *, •)
    const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      if (listItems && listItems.ordered) flushList();
      if (!listItems) listItems = { ordered: false, items: [] };
      listItems.items.push(bulletMatch[1]);
      continue;
    }

    // Numbered list (1. ..., 2. ...)
    const orderedMatch = line.match(/^\d+[.)]\s+(.+)$/);
    if (orderedMatch) {
      // If the numbered line looks like a standalone section header (e.g. "1. **今日亮點**")
      if (listItems && !listItems.ordered) flushList();
      if (!listItems) listItems = { ordered: true, items: [] };
      listItems.items.push(orderedMatch[1]);
      continue;
    }

    flushList();
    blocks.push(
      <p key={`p-${keyCounter++}`} className="text-sm leading-relaxed text-text-primary">
        {renderInlineFormatting(line, `p-${keyCounter}`)}
      </p>,
    );
  }

  flushList();

  return <div className={`space-y-2.5 ${className}`}>{blocks}</div>;
}
