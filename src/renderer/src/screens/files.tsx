import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';

import type { LoopFileKey } from '@shared/loop';

import { MarkdownEditor } from '../components/markdown-editor';
import { SplitView, usePane } from '../components/resizable';
import type { PaneOptions } from '../components/resizable';
import { Banner, Button, Kbd } from '../components/ui';
import { call, errorText } from '../lib/api';
import { keys } from '../lib/queries';
import { useFileDraft } from '../lib/use-file-draft';

const FILES: {
  key: Exclude<LoopFileKey, 'backlog'>;
  name: string;
  about: string;
  group: 'Промпты' | 'Память цикла';
}[] = [
  {
    key: 'prompt',
    name: 'Промпт задачи',
    about: 'Инструкция каждой сессии: как брать задачу, проверять и коммитить',
    group: 'Промпты',
  },
  {
    key: 'fixPrompt',
    name: 'Промпт починки',
    about: 'Короткая сессия после красной проверки; текст ошибки дописывается в конец',
    group: 'Промпты',
  },
  {
    key: 'decisions',
    name: 'decisions.md',
    about: 'Решения, которые агент принял при неясности',
    group: 'Память цикла',
  },
  {
    key: 'analysis',
    name: 'analysis.md',
    about: 'Разборы механик и обоснование новых задач',
    group: 'Память цикла',
  },
  {
    key: 'failures',
    name: 'failures.md',
    about: 'Причины откатов текущего запуска; при старте уходят в архив логов',
    group: 'Память цикла',
  },
  {
    key: 'done',
    name: 'done.md',
    about: 'Сделанные задачи, перенесённые из бэклога',
    group: 'Память цикла',
  },
  {
    key: 'blocked',
    name: 'blocked.md',
    about: 'Задачи, помеченные невыполнимыми',
    group: 'Память цикла',
  },
];

const PLACEHOLDERS = [
  '{{name}}',
  '{{workDir}}',
  '{{loopDir}}',
  '{{repos}}',
  '{{checks}}',
  '{{idea}}',
  '{{goals}}',
];

const FILES_PANE: PaneOptions = { initial: 240, min: 180, max: 480, collapsible: true };

export function FilesScreen() {
  const { projectId } = useParams({ from: '/_app/projects/$projectId' });
  const search = useSearch({ from: '/_app/projects/$projectId/files' });
  const navigate = useNavigate({ from: '/projects/$projectId/files' });
  const pane = usePane('files.nav', FILES_PANE);
  const current = FILES.find(file => file.key === search.file) ?? FILES[0];
  if (!current) return null;
  return (
    <SplitView
      className="mx-auto max-w-[1400px] px-8 py-6"
      pane={pane}
      label="Ширина списка файлов"
      restoreLabel="Файлы"
      side={
        <nav aria-label="Файлы цикла" className="flex flex-col gap-4">
          {(['Промпты', 'Память цикла'] as const).map(group => (
            <div key={group}>
              <p className="mb-1.5 px-2.5 text-[12px] font-medium text-text-3">{group}</p>
              <ul className="flex flex-col gap-0.5">
                {FILES.filter(file => file.group === group).map(file => (
                  <li key={file.key}>
                    <button
                      type="button"
                      aria-current={file.key === current.key || undefined}
                      onClick={() => void navigate({ search: { file: file.key }, replace: true })}
                      className="w-full rounded-md px-2.5 py-1.5 text-left text-[13.5px] text-text-2 transition-colors hover:bg-raised hover:text-text aria-[current]:bg-raised aria-[current]:font-medium aria-[current]:text-text aria-[current]:shadow-card">
                      {file.name}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      }>
      <div className="flex min-w-0 flex-col gap-5">
        <MemoryStats
          projectId={projectId}
          onOpen={key => void navigate({ search: { file: key }, replace: true })}
        />
        <FileEditor key={current.key} projectId={projectId} file={current} />
      </div>
    </SplitView>
  );
}

const STAT_NAMES: Record<string, string> = {
  prompt: 'промпт',
  backlog: 'бэклог',
  failures: 'откаты',
  decisions: 'решения',
  analysis: 'разборы',
};

// Что агент читает каждую итерацию, в примерных токенах. Раздутые файлы подсвечены: они дорожают каждую сессию
function MemoryStats({
  projectId,
  onOpen,
}: {
  projectId: string;
  onOpen: (key: Exclude<LoopFileKey, 'backlog'>) => void;
}) {
  const client = useQueryClient();
  const stats = useQuery({
    queryKey: ['file-stats', projectId],
    queryFn: () => call('files.stats', { projectId }),
  });
  const compact = useMutation({
    mutationFn: (key: 'decisions' | 'analysis') => call('files.compact', { projectId, key }),
    onSuccess: async (_result, key) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['file-stats', projectId] }),
        client.invalidateQueries({ queryKey: keys.file(projectId, key) }),
      ]);
    },
  });
  if (!stats.data) return <div className="h-12 animate-pulse rounded-lg bg-raised" aria-busy />;
  return (
    <div className="flex flex-col gap-2">
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] border-t border-l border-line text-[12.5px]">
        {stats.data.files.map(file => (
          <div
            key={file.key}
            className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 border-r border-b border-line px-4 py-2.5">
            <dt className="text-text-3">{STAT_NAMES[file.key] ?? file.key}</dt>
            <dd
              className={`font-mono tabular ${file.heavy ? 'font-semibold text-warn' : 'text-text-2'}`}
              title={`${file.chars.toLocaleString('ru-RU')} символов`}>
              ≈{file.tokens.toLocaleString('ru-RU')} ток.
            </dd>
            {file.heavy && (file.key === 'decisions' || file.key === 'analysis') ? (
              <Button
                size="sm"
                busy={compact.isPending && compact.variables === file.key}
                onClick={() => compact.mutate(file.key === 'decisions' ? 'decisions' : 'analysis')}>
                В архив
              </Button>
            ) : null}
            {file.heavy &&
            file.key !== 'decisions' &&
            file.key !== 'analysis' &&
            file.key !== 'backlog' ? (
              <button
                type="button"
                className="text-ink hover:underline"
                onClick={() => onOpen(file.key === 'prompt' ? 'prompt' : 'failures')}>
                открыть
              </button>
            ) : null}
          </div>
        ))}
      </dl>
      {compact.isSuccess ? (
        <p className="text-[12.5px] text-ok">
          Старшие записи в архиве: {compact.data.before.toLocaleString('ru-RU')} →{' '}
          {compact.data.after.toLocaleString('ru-RU')} символов в файле. Архив —{' '}
          {compact.data.archive}
        </p>
      ) : null}
      {compact.error ? <p className="text-[12.5px] text-fail">{errorText(compact.error)}</p> : null}
      {stats.data.files.some(file => file.heavy) ? (
        <p className="text-[12.5px] text-text-3">
          Подсвеченное агент читает почти каждую итерацию: чем короче, тем дешевле сессия. Старшие
          записи решений и разборов цикл сам переносит в .autopilot/archive по порогу из настроек
          проекта («Память цикла»); агент ищет там поиском.
        </p>
      ) : null}
    </div>
  );
}

function FileEditor({ projectId, file }: { projectId: string; file: (typeof FILES)[number] }) {
  const draft = useFileDraft(projectId, file.key);
  const isPrompt = file.group === 'Промпты';
  return (
    <section className="flex min-w-0 flex-col gap-3" aria-labelledby="file-title">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="file-title" className="text-[15px] font-semibold">
            {file.name}
          </h2>
          <p className="mt-0.5 text-[13px] text-text-2">{file.about}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="ghost" disabled={!draft.dirty} onClick={draft.discard}>
            Отменить
          </Button>
          <Button
            variant="primary"
            disabled={!draft.dirty}
            busy={draft.save.isPending}
            onClick={() => draft.save.mutate(draft.value)}>
            Сохранить
          </Button>
        </div>
      </div>
      {isPrompt ? (
        <p className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-text-3">
          Подстановки:
          {PLACEHOLDERS.map(placeholder => (
            <Kbd key={placeholder}>{placeholder}</Kbd>
          ))}
          <span>— заполняются перед каждой сессией.</span>
        </p>
      ) : null}
      {draft.stale ? (
        <Banner tone="warn" title="Файл изменился на диске, пока ты его правил">
          Скорее всего, это агент. Сохранение будет отклонено: отмени черновик, чтобы увидеть свежую
          версию.
        </Banner>
      ) : null}
      {draft.save.error ? (
        <Banner tone="fail" title="Не сохранилось">
          {errorText(draft.save.error)}
        </Banner>
      ) : null}
      {draft.file.isError ? (
        <Banner tone="fail" title="Файл не читается">
          {errorText(draft.file.error)}
        </Banner>
      ) : null}
      <MarkdownEditor
        value={draft.value}
        onChange={draft.edit}
        label={file.name}
        minHeight="calc(100vh - 330px)"
      />
      <p className="text-[12px] text-text-3">
        Правки промптов действуют со следующей сессии, перезапуск цикла не нужен.
      </p>
    </section>
  );
}
