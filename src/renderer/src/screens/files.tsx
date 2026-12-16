import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';

import type { LoopFileKey } from '@shared/loop';

import { MarkdownEditor } from '../components/markdown-editor';
import { SplitView, usePane } from '../components/resizable';
import type { PaneOptions } from '../components/resizable';
import { Banner, Button, Kbd } from '../components/ui';
import { call, errorText } from '../lib/api';
import { intlTag, t } from '../lib/i18n';
import { keys } from '../lib/queries';
import { useFileDraft } from '../lib/use-file-draft';

type FileGroup = 'prompts' | 'memory';

const FILES: { key: Exclude<LoopFileKey, 'backlog'>; group: FileGroup }[] = [
  { key: 'prompt', group: 'prompts' },
  { key: 'fixPrompt', group: 'prompts' },
  { key: 'decisions', group: 'memory' },
  { key: 'analysis', group: 'memory' },
  { key: 'failures', group: 'memory' },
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
      label={t('files:width')}
      restoreLabel={t('files:restore')}
      side={
        <nav aria-label={t('files:nav')} className="flex flex-col gap-4">
          {(['prompts', 'memory'] as const).map(group => (
            <div key={group}>
              <p className="mb-1.5 px-2.5 text-[12px] font-medium text-text-3">
                {t(`files:group.${group}`)}
              </p>
              <ul className="flex flex-col gap-0.5">
                {FILES.filter(file => file.group === group).map(file => (
                  <li key={file.key}>
                    <button
                      type="button"
                      aria-current={file.key === current.key || undefined}
                      onClick={() => void navigate({ search: { file: file.key }, replace: true })}
                      className="w-full rounded-md px-2.5 py-1.5 text-left text-[13.5px] text-text-2 transition-colors hover:bg-raised hover:text-text aria-[current]:bg-raised aria-[current]:font-medium aria-[current]:text-text aria-[current]:shadow-card">
                      {t(`files:name.${file.key}`)}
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

const STAT_KEYS = ['prompt', 'backlog', 'failures', 'decisions', 'analysis'] as const;

function statName(key: string): string {
  const known = STAT_KEYS.find(item => item === key);
  return known ? t(`files:stat.${known}`) : key;
}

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
            <dt className="text-text-3">{statName(file.key)}</dt>
            <dd
              className={`font-mono tabular ${file.heavy ? 'font-semibold text-warn' : 'text-text-2'}`}
              title={t('files:chars', { value: file.chars.toLocaleString(intlTag()) })}>
              {t('files:tokens', { value: file.tokens.toLocaleString(intlTag()) })}
            </dd>
            {file.heavy && (file.key === 'decisions' || file.key === 'analysis') ? (
              <Button
                size="sm"
                busy={compact.isPending && compact.variables === file.key}
                onClick={() => compact.mutate(file.key === 'decisions' ? 'decisions' : 'analysis')}>
                {t('files:archive')}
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
                {t('files:open')}
              </button>
            ) : null}
          </div>
        ))}
      </dl>
      {compact.isSuccess ? (
        <p className="text-[12.5px] text-ok">
          {t('files:archived', {
            before: compact.data.before.toLocaleString(intlTag()),
            after: compact.data.after.toLocaleString(intlTag()),
            archive: compact.data.archive,
          })}
        </p>
      ) : null}
      {compact.error ? <p className="text-[12.5px] text-fail">{errorText(compact.error)}</p> : null}
      {stats.data.files.some(file => file.heavy) ? (
        <p className="text-[12.5px] text-text-3">{t('files:heavy')}</p>
      ) : null}
    </div>
  );
}

function FileEditor({ projectId, file }: { projectId: string; file: (typeof FILES)[number] }) {
  const draft = useFileDraft(projectId, file.key);
  const isPrompt = file.group === 'prompts';
  const name = t(`files:name.${file.key}`);
  return (
    <section className="flex min-w-0 flex-col gap-3" aria-labelledby="file-title">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="file-title" className="text-[15px] font-semibold">
            {name}
          </h2>
          <p className="mt-0.5 text-[13px] text-text-2">{t(`files:about.${file.key}`)}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="ghost" disabled={!draft.dirty} onClick={draft.discard}>
            {t('files:discard')}
          </Button>
          <Button
            variant="primary"
            disabled={!draft.dirty}
            busy={draft.save.isPending}
            onClick={() => draft.save.mutate(draft.value)}>
            {t('files:save')}
          </Button>
        </div>
      </div>
      {isPrompt ? (
        <p className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-text-3">
          {t('files:placeholders')}
          {PLACEHOLDERS.map(placeholder => (
            <Kbd key={placeholder}>{placeholder}</Kbd>
          ))}
          <span>{t('files:filled')}</span>
        </p>
      ) : null}
      {draft.stale ? (
        <Banner tone="warn" title={t('files:stale')}>
          {t('files:staleAbout')}
        </Banner>
      ) : null}
      {draft.save.error ? (
        <Banner tone="fail" title={t('files:saveFailed')}>
          {errorText(draft.save.error)}
        </Banner>
      ) : null}
      {draft.file.isError ? (
        <Banner tone="fail" title={t('files:unreadable')}>
          {errorText(draft.file.error)}
        </Banner>
      ) : null}
      <MarkdownEditor
        value={draft.value}
        onChange={draft.edit}
        label={name}
        minHeight="calc(100vh - 330px)"
      />
      <p className="text-[12px] text-text-3">{t('files:note')}</p>
    </section>
  );
}
