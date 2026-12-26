import { useNavigate } from '@tanstack/react-router';
import { Check, FolderOpen, FolderPlus, GitFork } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Trans } from 'react-i18next';

import type { FolderInspection } from '@shared/api';
import type { AssistSetup } from '@shared/assist';
import { VIDEO_OUTPUT, VIDEO_RENDER } from '@shared/content';
import type { ProjectKind } from '@shared/content';
import { withContentPreset } from '@shared/content-style';
import {
  DEFAULT_BROWSER,
  DEFAULT_CODE_REVIEW,
  DEFAULT_DOCS,
  DEFAULT_MEMORY,
  DEFAULT_MODELS,
  DEFAULT_PARALLEL,
  DEFAULT_TAG_RULES,
  defaultLoopSettings,
  defaultWorkflow,
  TASK_FOCUS_KINDS,
} from '@shared/project-config';
import type { ProjectConfig } from '@shared/project-config';

import {
  AgentPicker,
  GeneralEditor,
  ModelsEditor,
  ReposEditor,
  TagRulesEditor,
} from '../components/config-editors';
import { ContentPresetPicker, FormatEditor, KindPicker } from '../components/content-editors';
import { Hint } from '../components/hint';
import { MarkdownEditor } from '../components/markdown-editor';
import { applySetup, QuickSetupCard, SetupSummary } from '../components/quick-setup';
import type { SetupChoice } from '../components/quick-setup';
import { ScreenHeader } from '../components/shell';
import { Banner, Button, ChoiceCards, Input } from '../components/ui';
import { call, errorText } from '../lib/api';
import { shortPath } from '../lib/format';
import { t } from '../lib/i18n';
import { useAction } from '../lib/queries';

const STEPS: Record<
  ProjectKind,
  readonly ('folder' | 'idea' | 'repos' | 'video' | 'agent' | 'prompts')[]
> = {
  code: ['folder', 'idea', 'repos', 'agent', 'prompts'],
  content: ['folder', 'idea', 'video', 'agent', 'prompts'],
};

// Видео-проект — один репозиторий в корне папки; проверка ставит зависимости шаблона и проверяет композиции
function contentRepos(name: string): ProjectConfig['repos'] {
  return [
    {
      name,
      path: '.',
      kind: 'app',
      checks: [
        {
          kind: 'command',
          name: 'check',
          command: 'npm install --prefer-offline --no-audit --no-fund && npm run check',
        },
        { kind: 'video', name: 'video', render: VIDEO_RENDER, output: VIDEO_OUTPUT },
      ],
    },
  ];
}

function configFor(inspection: FolderInspection, kind: ProjectKind): ProjectConfig {
  const name = inspection.path.split(/[\\/]/).at(-1) ?? t('wizard:project');
  const content = kind === 'content';
  return {
    version: 1,
    kind,
    content: content ? withContentPreset(null, 'dialogue') : null,
    name,
    idea: '',
    goals: '',
    workDir: content ? '.' : (inspection.repos[0]?.path ?? '.'),
    repos: content
      ? contentRepos(name)
      : inspection.repos.map(repo => ({
          name: repo.name,
          path: repo.path,
          kind: repo.suggestedKind,
          checks: repo.suggestedChecks,
          ...(repo.suggestedRebuild ? { rebuildCommand: repo.suggestedRebuild } : {}),
        })),
    models: DEFAULT_MODELS,
    tagRules: DEFAULT_TAG_RULES,
    subagents: [],
    protectedPaths: [],
    memory: DEFAULT_MEMORY,
    review: DEFAULT_CODE_REVIEW,
    workflow: defaultWorkflow(),
    browser: DEFAULT_BROWSER,
    docs: DEFAULT_DOCS,
    focus: [...TASK_FOCUS_KINDS],
    variables: {},
    loop: defaultLoopSettings(),
    parallel: DEFAULT_PARALLEL,
    agent: {
      provider: 'claude',
      custom: null,
      fallbacks: [],
      accounts: [],
      env: {
        CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
        CLAUDE_CODE_SUBAGENT_MODEL: 'sonnet',
      },
      extraArgs: [],
    },
  };
}

// Выбранная папка — сам проект или родитель для новой: человек выбирает «Документы» и называет проект
function PlacePicker({ path, onCreated }: { path: string; onCreated: (folder: string) => void }) {
  const [mode, setMode] = useState<'here' | 'inside'>('here');
  const [name, setName] = useState('');
  const create = useAction('projects.createFolder');
  const submit = (): void => {
    if (!name.trim()) return;
    create.mutate(
      { parent: path, name: name.trim() },
      {
        onSuccess: result => {
          setName('');
          setMode('here');
          onCreated(result.path);
        },
      },
    );
  };
  return (
    <div className="flex flex-col gap-3">
      <ChoiceCards
        label={t('wizard:placeTitle')}
        value={mode}
        onChange={setMode}
        options={[
          {
            value: 'here',
            title: t('wizard:placeHere'),
            about: t('wizard:placeHereAbout', { path: shortPath(path) }),
          },
          {
            value: 'inside',
            title: t('wizard:placeInside'),
            about: t('wizard:placeInsideAbout', { path: shortPath(path) }),
          },
        ]}
      />
      {mode === 'inside' ? (
        <div className="flex gap-2">
          <Input
            autoFocus
            value={name}
            placeholder="my-channel"
            aria-label={t('wizard:newFolderName')}
            onChange={event => setName(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') submit();
            }}
          />
          <Button
            variant="primary"
            icon={FolderPlus}
            disabled={!name.trim()}
            busy={create.isPending}
            onClick={submit}>
            {t('wizard:newFolderCreate')}
          </Button>
        </div>
      ) : null}
      {create.error ? <p className="text-[12.5px] text-fail">{errorText(create.error)}</p> : null}
    </div>
  );
}

export function NewProjectScreen() {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [kind, setKind] = useState<ProjectKind>('code');
  const steps = STEPS[kind];
  const [path, setPath] = useState('');
  const [inspection, setInspection] = useState<FolderInspection | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [config, setConfig] = useState<ProjectConfig | null>(null);
  const [prompt, setPrompt] = useState('');
  const [fixPrompt, setFixPrompt] = useState('');
  const [backlog, setBacklog] = useState('');
  const create = useAction('projects.create');
  // Итог быстрой настройки с ИИ: сводка остаётся над шагами, чтобы было видно, на чём поедет цикл
  const [assisted, setAssisted] = useState<{
    setup: AssistSetup;
    choice: SetupChoice;
    meta: { agent: string; costUsd: number | null };
  } | null>(null);
  const attach = useAction('projects.attach');
  const initRepo = useAction('projects.initRepo');

  // Промпты по виду проекта: у видео — режиссёр и монтажёр вместо разработчика
  useEffect(() => {
    void call('projects.defaultPrompts', { kind }).then(defaults => {
      setPrompt(defaults.prompt);
      setFixPrompt(defaults.fixPrompt);
      setBacklog(defaults.backlog);
    });
  }, [kind]);

  const inspect = async (folder: string): Promise<void> => {
    setPath(folder);
    setInspectError(null);
    try {
      const result = await call('projects.inspectFolder', { path: folder });
      setInspection(result);
      if (!result.hasLoopConfig && (kind === 'content' || result.repos.length > 0))
        setConfig(configFor(result, kind));
    } catch (error) {
      setInspection(null);
      setInspectError(errorText(error));
    }
  };

  const pick = async (): Promise<void> => {
    const folder = await call('app.pickFolder', {
      title: t('wizard:pickRoot'),
    });
    if (folder) await inspect(folder);
  };

  // Смена вида пересобирает черновик: у видео и кода разные репозитории и проверки
  const changeKind = (next: ProjectKind): void => {
    setKind(next);
    setAssisted(null);
    setConfig(
      inspection?.exists &&
        !inspection.hasLoopConfig &&
        (next === 'content' || inspection.repos.length > 0)
        ? configFor(inspection, next)
        : null,
    );
  };

  const patch = (change: (current: ProjectConfig) => ProjectConfig): void =>
    setConfig(current => (current ? change(current) : current));
  const canNext =
    step === 0
      ? config !== null
      : step === 1
        ? (config?.name.trim().length ?? 0) > 0
        : step === 2
          ? kind === 'content' || (config?.repos.length ?? 0) > 0
          : true;

  const submit = (): void => {
    if (!config || !inspection) return;
    create.mutate(
      { rootDir: inspection.path, config, prompt, fixPrompt, backlog },
      {
        // Видео-проект сразу открывает библиотеку: материалы загружаются в созданный проект
        onSuccess: project =>
          void (kind === 'content'
            ? navigate({
                to: '/projects/$projectId/settings',
                params: { projectId: project.id },
                search: { tab: 'video', section: 'video-library' },
              })
            : navigate({ to: '/projects/$projectId', params: { projectId: project.id } })),
      },
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ScreenHeader title={t('wizard:title')} subtitle={t('wizard:subtitle')} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[920px] flex-col gap-8 px-8 py-7">
          <ol className="flex items-center gap-2" aria-label={t('wizard:stepsLabel')}>
            {steps.map((title, index) => (
              <li key={title} className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={index > step}
                  onClick={() => setStep(index)}
                  aria-current={index === step ? 'step' : undefined}
                  className={`flex items-center gap-2 rounded-full py-1 pr-3 pl-1 text-[13px] transition-colors ${index === step ? 'bg-ink-soft font-medium text-ink' : index < step ? 'text-text-2 hover:text-text' : 'text-text-3'}`}>
                  <span
                    className={`flex size-5 items-center justify-center rounded-full font-mono text-[11px] ${index < step ? 'bg-ok text-white' : index === step ? 'bg-ink text-ink-text' : 'border border-line-strong'}`}>
                    {index < step ? <Check className="size-3" aria-hidden /> : index + 1}
                  </span>
                  {t(`wizard:steps.${title}`)}
                </button>
                {index < steps.length - 1 ? (
                  <span className="h-px w-6 bg-line-strong" aria-hidden />
                ) : null}
              </li>
            ))}
          </ol>

          {assisted && step > 0 ? (
            <SetupSummary setup={assisted.setup} choice={assisted.choice} meta={assisted.meta} />
          ) : null}

          {step === 0 ? (
            <section className="flex flex-col gap-5">
              <div>
                <h2 className="text-[16px] font-semibold">{t('wizard:where')}</h2>
                <p className="mt-1 max-w-[66ch] text-[13.5px] leading-relaxed text-text-2">
                  {t('wizard:folderAbout')}
                </p>
              </div>
              <KindPicker value={kind} onChange={changeKind} />
              <Hint id="setup.folder" title={t('wizard:start')}>
                <p>{t('wizard:hintFolder1')}</p>
                <p>{t('wizard:hintFolder2')}</p>
              </Hint>
              <div className="flex gap-2">
                <Input
                  value={path}
                  onChange={event => setPath(event.target.value)}
                  placeholder="/Users/me/dev/project"
                  className="font-mono text-[13px]"
                  aria-label={t('wizard:pathLabel')}
                  onKeyDown={event => {
                    if (event.key === 'Enter' && path.trim()) void inspect(path.trim());
                  }}
                />
                <Button
                  onClick={() => path.trim() && void inspect(path.trim())}
                  disabled={!path.trim()}>
                  {t('wizard:check')}
                </Button>
                <Button variant="primary" icon={FolderOpen} onClick={() => void pick()}>
                  {t('wizard:choose')}
                </Button>
              </div>
              {inspection?.exists && !inspection.hasLoopConfig ? (
                <PlacePicker path={inspection.path} onCreated={folder => void inspect(folder)} />
              ) : null}
              {inspectError ? (
                <Banner tone="fail" title={t('wizard:unreadable')}>
                  {inspectError}
                </Banner>
              ) : null}
              {inspection && !inspection.exists ? (
                <Banner tone="fail" title={t('wizard:missing')}>
                  {inspection.path}
                </Banner>
              ) : null}
              {inspection?.hasLoopConfig ? (
                <Banner
                  tone="info"
                  title={t('wizard:hasLoop')}
                  action={
                    <Button
                      variant="primary"
                      busy={attach.isPending}
                      onClick={() =>
                        attach.mutate(
                          { rootDir: inspection.path },
                          {
                            onSuccess: project =>
                              void navigate({
                                to: '/projects/$projectId',
                                params: { projectId: project.id },
                              }),
                          },
                        )
                      }>
                      {t('wizard:attach')}
                    </Button>
                  }>
                  {t('wizard:attachAbout')}
                  {attach.error ? (
                    <span className="mt-1 block text-fail">{errorText(attach.error)}</span>
                  ) : null}
                </Banner>
              ) : null}
              {inspection?.exists && !inspection.hasLoopConfig && kind === 'code' ? (
                inspection.repos.length === 0 ? (
                  <Banner
                    tone="warn"
                    title={t('wizard:noGit')}
                    action={
                      <Button
                        variant="primary"
                        busy={initRepo.isPending}
                        onClick={() =>
                          initRepo.mutate(
                            { path: inspection.path },
                            { onSuccess: () => void inspect(inspection.path) },
                          )
                        }>
                        {t('wizard:initRepo')}
                      </Button>
                    }>
                    {t('wizard:initRepoAbout')}
                    {initRepo.error ? (
                      <span className="mt-1 block text-fail">{errorText(initRepo.error)}</span>
                    ) : null}
                  </Banner>
                ) : (
                  <div className="rounded-lg border border-line bg-raised shadow-card">
                    <p className="border-b border-line px-4 py-2.5 text-[13px] text-text-2">
                      <Trans
                        t={t}
                        i18nKey="wizard:foundIn"
                        values={{ path: shortPath(inspection.path) }}
                        components={{ path: <span className="font-mono text-text" /> }}
                      />
                    </p>
                    <ul className="divide-y divide-line">
                      {inspection.repos.map(repo => (
                        <li
                          key={repo.path}
                          className="flex items-center gap-3 px-4 py-2.5 text-[13px]">
                          <GitFork className="size-4 text-text-3" aria-hidden />
                          <span className="font-medium">{repo.name}</span>
                          <span className="font-mono text-[12px] text-text-3">{repo.path}</span>
                          <span className="ml-auto text-text-3">
                            {repo.suggestedKind === 'lib' ? t('wizard:lib') : t('wizard:app')} ·{' '}
                            {t('wizard:checks', { count: repo.suggestedChecks.length })}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              ) : null}
              {config && inspection?.exists && !inspection.hasLoopConfig ? (
                assisted ? (
                  <>
                    <SetupSummary
                      setup={assisted.setup}
                      choice={assisted.choice}
                      meta={assisted.meta}
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button variant="primary" busy={create.isPending} onClick={submit}>
                        {t('wizard:create')}
                      </Button>
                      <Button onClick={() => setStep(1)}>{t('wizard:review')}</Button>
                      <Button variant="ghost" onClick={() => setAssisted(null)}>
                        {t('wizard:redo')}
                      </Button>
                    </div>
                    {create.error ? (
                      <p className="text-[13px] text-fail">{errorText(create.error)}</p>
                    ) : null}
                  </>
                ) : kind === 'content' ? null : (
                  <QuickSetupCard
                    rootDir={inspection.path}
                    config={config}
                    onDone={(setup, choice, meta) => {
                      setConfig(current =>
                        current ? applySetup(current, setup, choice) : current,
                      );
                      if (setup.backlog.trim()) setBacklog(`${setup.backlog.trim()}\n`);
                      setAssisted({ setup, choice, meta });
                    }}
                  />
                )
              ) : null}
            </section>
          ) : null}

          {step === 1 && config ? (
            <section className="flex flex-col gap-4">
              <h2 className="text-[16px] font-semibold">{t('wizard:what')}</h2>
              <Hint id="setup.idea" title={t('wizard:ideaHint')}>
                <p>{t('wizard:hintIdea1')}</p>
                <p>{t('wizard:hintIdea2')}</p>
              </Hint>
              <GeneralEditor config={config} patch={patch} rootDir={inspection?.path} />
            </section>
          ) : null}

          {step === 2 && config && kind === 'content' ? (
            <section className="flex flex-col gap-6">
              <div>
                <h2 className="text-[16px] font-semibold">{t('content:wizardTitle')}</h2>
                <p className="mt-1 max-w-[70ch] text-[13.5px] leading-relaxed text-text-2">
                  {t('content:wizardAbout')}
                </p>
              </div>
              <ContentPresetPicker config={config} patch={patch} />
              <div className="flex flex-col gap-3">
                <h3 className="text-[15px] font-semibold">{t('content:editor.format')}</h3>
                <FormatEditor config={config} patch={patch} />
              </div>
              <Banner tone="info" title={t('content:library.suggested')}>
                {t('content:wizardLibrary')}
              </Banner>
            </section>
          ) : null}

          {step === 2 && config && inspection && kind === 'code' ? (
            <section className="flex flex-col gap-4">
              <div>
                <h2 className="text-[16px] font-semibold">{t('wizard:reposTitle')}</h2>
                <p className="mt-1 max-w-[70ch] text-[13.5px] leading-relaxed text-text-2">
                  {t('wizard:reposAbout')}
                </p>
              </div>
              <Hint id="setup.repos" title={t('wizard:reposHint')}>
                <p>{t('wizard:hintRepos1')}</p>
                <p>{t('wizard:hintRepos2')}</p>
              </Hint>
              <ReposEditor config={config} patch={patch} rootDir={inspection.path} />
            </section>
          ) : null}

          {step === 3 && config ? (
            <section className="flex flex-col gap-8">
              <div className="flex flex-col gap-3">
                <div>
                  <h2 className="text-[16px] font-semibold">{t('wizard:agent')}</h2>
                  <p className="mt-1 text-[13px] text-text-2">{t('wizard:agentAbout')}</p>
                </div>
                <Hint id="setup.agent" title={t('wizard:agentHint')}>
                  <p>{t('wizard:hintAgent')}</p>
                </Hint>
                <AgentPicker config={config} patch={patch} />
                <Hint id="setup.fallbacks" title={t('wizard:fallbacksHint')}>
                  <p>{t('wizard:hintFallbacks1')}</p>
                  <p>{t('wizard:hintFallbacks2')}</p>
                </Hint>
              </div>
              <div className="flex flex-col gap-3">
                <h3 className="text-[15px] font-semibold">{t('wizard:models')}</h3>
                <Hint id="setup.models" title={t('wizard:modelsHint')}>
                  <p>{t('wizard:hintModels1')}</p>
                  <p>{t('wizard:hintModels2')}</p>
                </Hint>
                <ModelsEditor config={config} patch={patch} />
              </div>
              <div className="flex flex-col gap-3">
                <div>
                  <h3 className="text-[15px] font-semibold">{t('wizard:tags')}</h3>
                  <p className="mt-1 text-[13px] text-text-2">{t('wizard:tagsAbout')}</p>
                </div>
                <Hint id="setup.tags" title={t('wizard:tagsHint')}>
                  <p>{t('wizard:hintTags1')}</p>
                  <p>{t('wizard:hintTags2')}</p>
                </Hint>
                <TagRulesEditor config={config} patch={patch} />
              </div>
            </section>
          ) : null}

          {step === 4 ? (
            <section className="flex flex-col gap-6">
              <div>
                <h2 className="text-[16px] font-semibold">{t('wizard:prompts')}</h2>
                <p className="mt-1 max-w-[70ch] text-[13.5px] leading-relaxed text-text-2">
                  {t('wizard:promptsAbout')}
                </p>
              </div>
              <Hint id="setup.prompts" title={t('wizard:almost')}>
                <p>{t('wizard:hintPrompts1')}</p>
                <p>{t('wizard:hintPrompts2')}</p>
              </Hint>
              <div className="flex flex-col gap-2">
                <h3 className="text-[14px] font-semibold">{t('wizard:taskPrompt')}</h3>
                <MarkdownEditor
                  value={prompt}
                  onChange={setPrompt}
                  label={t('wizard:taskPrompt')}
                  minHeight="360px"
                />
              </div>
              <div className="flex flex-col gap-2">
                <h3 className="text-[14px] font-semibold">{t('wizard:fixPrompt')}</h3>
                <MarkdownEditor
                  value={fixPrompt}
                  onChange={setFixPrompt}
                  label={t('wizard:fixPrompt')}
                  minHeight="200px"
                />
              </div>
              <div className="flex flex-col gap-2">
                <h3 className="text-[14px] font-semibold">{t('wizard:firstTasks')}</h3>
                <p className="text-[13px] text-text-2">{t('wizard:firstTasksAbout')}</p>
                <MarkdownEditor
                  value={backlog}
                  onChange={setBacklog}
                  label={t('wizard:backlog')}
                  minHeight="140px"
                />
              </div>
              {create.error ? (
                <Banner tone="fail" title={t('wizard:notCreated')}>
                  {errorText(create.error)}
                </Banner>
              ) : null}
            </section>
          ) : null}

          <div className="flex justify-between border-t border-line pt-5">
            <Button
              variant="ghost"
              disabled={step === 0}
              onClick={() => setStep(value => value - 1)}>
              {t('wizard:back')}
            </Button>
            {step < steps.length - 1 ? (
              <Button
                variant="primary"
                disabled={!canNext}
                onClick={() => setStep(value => value + 1)}>
                {t('wizard:next')}
              </Button>
            ) : (
              <Button variant="primary" busy={create.isPending} onClick={submit}>
                {t('wizard:create')}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
