import { Fragment } from 'react';
import type { ReactNode } from 'react';

// Короткий Markdown из ответов модели: заголовки, списки, **жирный**, `код`. Разбирается в элементы React,
// без вставки HTML: текст модели не может подмешать разметку в окно
export function MarkdownText({ text, className = '' }: { text: string; className?: string }) {
  const blocks: ReactNode[] = [];
  let list: ReactNode[] = [];
  const flushList = (key: number): void => {
    if (list.length === 0) return;
    blocks.push(
      <ul
        key={`list-${key}`}
        className="my-1 flex list-disc flex-col gap-0.5 pl-5 marker:text-text-3">
        {list}
      </ul>,
    );
    list = [];
  };
  text.split('\n').forEach((raw, index) => {
    const line = raw.trimEnd();
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    if (bullet) {
      list.push(<li key={index}>{inline(bullet[1] ?? '')}</li>);
      return;
    }
    flushList(index);
    if (!line.trim()) {
      blocks.push(<div key={index} className="h-2" />);
      return;
    }
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push(
        <p key={index} className="mt-1 font-semibold">
          {inline(heading[1] ?? '')}
        </p>,
      );
      return;
    }
    blocks.push(<p key={index}>{inline(line)}</p>);
  });
  flushList(-1);
  return <div className={className}>{blocks}</div>;
}

function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const token = match[0];
    const start = match.index ?? 0;
    if (start > last) parts.push(<Fragment key={`t${last}`}>{text.slice(last, start)}</Fragment>);
    parts.push(
      token.startsWith('**') ? (
        <strong key={start} className="font-semibold">
          {token.slice(2, -2)}
        </strong>
      ) : (
        <code key={start} className="rounded bg-sunken px-1 py-px font-mono text-[0.9em]">
          {token.slice(1, -1)}
        </code>
      ),
    );
    last = start + token.length;
  }
  if (last < text.length) parts.push(<Fragment key={`t${last}`}>{text.slice(last)}</Fragment>);
  return parts;
}
