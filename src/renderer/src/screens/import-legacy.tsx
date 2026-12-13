import { useNavigate } from '@tanstack/react-router';
import { FolderOpen } from 'lucide-react';
import { useState } from 'react';

import type { LegacyImportPreview } from '@shared/api';
import { MODEL_PROFILE_KEYS } from '@shared/project-config';

import { PROFILE_TEXT } from '../components/config-editors';
import { ScreenHeader } from '../components/shell';
import { Banner, Button, Field, Input } from '../components/ui';
import { call, errorText } from '../lib/api';
import { shortPath } from '../lib/format';
import { useAction } from '../lib/queries';

export function ImportLegacyScreen() {
  const navigate = useNavigate();
  const [sourceDir, setSourceDir] = useState('');
  const [rootDir, setRootDir] = useState('');
  const [preview, setPreview] = useState<LegacyImportPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const importLegacy = useAction('projects.importLegacy');

  const pickSource = async (): Promise<void> => {
    const folder = await call('app.pickFolder', { title: 'Папка старого цикла (с loop.bash)' });
    if (!folder) return;
    setSourceDir(folder);
    // По умолчанию корень — родитель рабочей папки старого цикла: там лежат все репозитории
    if (!rootDir) setRootDir(folder.split('/').slice(0, -2).join('/'));
    setPreview(null);
  };

  const pickRoot = async (): Promise<void> => {
    const folder = await call('app.pickFolder', { title: 'Корень проекта' });
    if (folder) {
      setRootDir(folder);
      setPreview(null);
    }
  };

  const load = async (): Promise<void> => {
    setLoading(true);
    setPreviewError(null);
    try {
      setPreview(await call('projects.previewLegacy', { sourceDir, rootDir }));
    } catch (error) {
      setPreview(null);
      setPreviewError(errorText(error));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ScreenHeader
        title="Перенести старый цикл"
        subtitle="Копия настроек, промптов, файлов и истории из папки с loop.bash"
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[860px] flex-col gap-6 px-8 py-7">
          <Banner tone="info" title="Старый цикл не трогается">
            Его папка только читается. Если loop.bash сейчас работает, пусть работает: пульт
            откажется запускать перенесённый проект, пока старый цикл жив.
          </Banner>
          <div className="grid grid-cols-1 gap-4">
            <Field
              label="Папка старого цикла"
              hint="Та, где лежат loop.bash, prompt.md и backlog.md">
              <div className="flex gap-2">
                <Input
                  value={sourceDir}
                  onChange={event => setSourceDir(event.target.value)}
                  className="font-mono text-[13px]"
                  aria-label="Папка старого цикла"
                />
                <Button icon={FolderOpen} onClick={() => void pickSource()}>
                  Выбрать
                </Button>
              </div>
            </Field>
            <Field
              label="Корень проекта"
              hint="Папка, внутри которой лежат все репозитории; файлы цикла появятся в ней в .autopilot">
              <div className="flex gap-2">
                <Input
                  value={rootDir}
                  onChange={event => setRootDir(event.target.value)}
                  className="font-mono text-[13px]"
                  aria-label="Корень проекта"
                />
                <Button icon={FolderOpen} onClick={() => void pickRoot()}>
                  Выбрать
                </Button>
              </div>
            </Field>
            <Button
              className="self-start"
              busy={loading}
              disabled={!sourceDir || !rootDir}
              onClick={() => void load()}>
              Показать, что переедет
            </Button>
          </div>
          {previewError ? (
            <Banner tone="fail" title="Не получилось прочитать старый цикл">
              {previewError}
            </Banner>
          ) : null}
          {preview ? (
            <section className="flex flex-col gap-4" aria-label="Что переедет">
              <dl className="grid grid-cols-[180px_minmax(0,1fr)] gap-x-6 gap-y-2.5 rounded-lg border border-line bg-raised p-5 text-[13.5px] shadow-card">
                <dt className="text-text-3">Корень</dt>
                <dd className="font-mono text-[13px]">{shortPath(preview.rootDir)}</dd>
                <dt className="text-text-3">Рабочая папка</dt>
                <dd className="font-mono text-[13px]">{preview.config.workDir}</dd>
                <dt className="text-text-3">Репозитории</dt>
                <dd className="flex flex-wrap gap-1.5">
                  {preview.config.repos.map(repo => (
                    <span
                      key={repo.name}
                      className="rounded border border-line bg-sunken px-1.5 py-0.5 font-mono text-[12px]">
                      {repo.name}
                      {repo.kind === 'lib' ? ' · lib' : ''} · {repo.checks.length} пров.
                    </span>
                  ))}
                </dd>
                <dt className="text-text-3">Модели</dt>
                <dd className="flex flex-col gap-0.5">
                  {MODEL_PROFILE_KEYS.map(key => (
                    <span key={key}>
                      {PROFILE_TEXT[key].name}:{' '}
                      <span className="font-mono text-[12.5px]">
                        {preview.config.models[key].model}, {preview.config.models[key].effort}
                      </span>
                    </span>
                  ))}
                </dd>
                <dt className="text-text-3">Цикл</dt>
                <dd>
                  таймаут {preview.config.loop.iterationTimeoutMin} мин ·{' '}
                  {preview.config.loop.maxConsecutiveFails} неудач до стопа ·{' '}
                  {preview.config.loop.fixAttempts} починки · ветки{' '}
                  {preview.config.loop.branchPrefix}/…
                </dd>
                <dt className="text-text-3">Файлы</dt>
                <dd>
                  {Object.entries(preview.files)
                    .filter(([, content]) => content)
                    .map(([key]) => key)
                    .join(', ')}
                </dd>
                <dt className="text-text-3">История</dt>
                <dd>{preview.iterations} итераций из журнала, нумерация продолжится</dd>
              </dl>
              {preview.warnings.map(warning => (
                <Banner key={warning} tone="warn" title={warning} />
              ))}
              {importLegacy.error ? (
                <Banner tone="fail" title="Перенос не удался">
                  {errorText(importLegacy.error)}
                </Banner>
              ) : null}
              <Button
                variant="primary"
                className="self-start"
                busy={importLegacy.isPending}
                onClick={() =>
                  importLegacy.mutate(
                    { sourceDir: preview.sourceDir, rootDir: preview.rootDir },
                    {
                      onSuccess: project =>
                        void navigate({
                          to: '/projects/$projectId',
                          params: { projectId: project.id },
                        }),
                    },
                  )
                }>
                Перенести
              </Button>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
