import { markdown } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import CodeMirror from '@uiw/react-codemirror';
import { useMemo } from 'react';

const theme = EditorView.theme({
  '&': { backgroundColor: 'var(--raised)', color: 'var(--text)' },
  '.cm-content': { caretColor: 'var(--ink)', padding: '16px 0' },
  '.cm-line': { padding: '0 20px' },
  '.cm-gutters': { backgroundColor: 'var(--sunken)', color: 'var(--text-3)', border: 'none' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in oklab, var(--ink) 5%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text-2)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
    backgroundColor: 'color-mix(in oklab, var(--ink) 28%, transparent) !important',
  },
  '.cm-cursor': { borderLeftColor: 'var(--ink)' },
});

// Подсветка Markdown из палитры: заголовки весом и размером, без подчёркивания по умолчанию CodeMirror
const highlight = syntaxHighlighting(
  HighlightStyle.define([
    { tag: t.heading1, fontWeight: '700', fontSize: '1.15em', color: 'var(--text)' },
    {
      tag: [t.heading2, t.heading3, t.heading4, t.heading5, t.heading6],
      fontWeight: '650',
      color: 'var(--text)',
    },
    { tag: t.strong, fontWeight: '650' },
    { tag: t.emphasis, fontStyle: 'italic' },
    { tag: [t.link, t.url], color: 'var(--ink)' },
    { tag: t.monospace, color: 'var(--plan)' },
    { tag: [t.processingInstruction, t.list, t.quote], color: 'var(--text-3)' },
  ]),
);

// Редактор Markdown для промптов и файлов цикла: моноширинный, переносит строки, тема из токенов
export function MarkdownEditor({
  value,
  onChange,
  label,
  minHeight = '420px',
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  minHeight?: string;
}) {
  const extensions = useMemo(
    () => [
      markdown(),
      EditorView.lineWrapping,
      theme,
      highlight,
      EditorView.contentAttributes.of({ 'aria-label': label }),
    ],
    [label],
  );
  return (
    <div className="overflow-hidden rounded-lg border border-line shadow-card focus-within:border-ink">
      <CodeMirror
        value={value}
        onChange={onChange}
        extensions={extensions}
        basicSetup={{ foldGutter: false, highlightActiveLine: true }}
        minHeight={minHeight}
        theme="none"
      />
    </div>
  );
}
