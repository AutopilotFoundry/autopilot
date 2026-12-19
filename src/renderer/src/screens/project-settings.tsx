import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { ChevronRight, RotateCcw, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Trans } from 'react-i18next';

import { issueWithPath } from '@shared/i18n';
import {
  DEFAULT_BROWSER,
  DEFAULT_CODE_REVIEW,
  DEFAULT_HUMAN_CHECK,
  DEFAULT_MEMORY,
  DEFAULT_PARALLEL,
  DEFAULT_TAG_RULES,
  defaultLoopSettings,
  defaultWorkflow,
  projectConfigSchema,
  TASK_FOCUS_KINDS,
} from '@shared/project-config';
import type { ProjectConfig } from '@shared/project-config';

import {
  AgentEditor,
  AgentPicker,
  BacklogReviewEditor,
  BranchEditor,
  CodeReviewEditor,
  defaultModelsFor,
  DocsEditor,
  FocusEditor,
  GeneralEditor,
  LimitsEditor,
  LoopTuningEditor,
  MemoryEditor,
  ModelsEditor,
  ProtectedPathsEditor,
  ReposEditor,
  SubagentsEditor,
  TagRulesEditor,
} from '../components/config-editors';
import { ConfirmDialog } from '../components/confirm';
import {
  ContentPresetPicker,
  FormatEditor,
  GeneratorsEditor,
  MediaBudgetEditor,
  PlaybookEditor,
  PublishEditor,
  QualityEditor,
  SeriesEditor,
} from '../components/content-editors';
import { LibraryEditor } from '../components/library-editor';
import {
  ParallelAppEditor,
  ParallelCopiesEditor,
  ParallelExclusiveEditor,
  ParallelSlotsEditor,
} from '../components/parallel-editors';
import { ResizeHandle, usePane } from '../components/resizable';
import type { PaneOptions } from '../components/resizable';
import {
  CopyFromProject,
  PresetPicker,
  VariablesEditor,
  WorkStylePicker,
} from '../components/settings-extras';
import { Banner, Button, Input } from '../components/ui';
import { BrowserEditor, HumanCheckEditor, WorkflowEditor } from '../components/workflow-editors';
import { errorText } from '../lib/api';
import { t } from '../lib/i18n';
import { keys, useAction, useProject } from '../lib/queries';
import { scrollToElement } from '../lib/scroll';
import {
  matchesSettings,
  projectSettingsSections,
  projectSettingsTabs,
  sectionTab,
} from '../lib/settings-index';
import type { ProjectSettingsTab } from '../lib/settings-index';

type Patch = (change: (current: ProjectConfig) => ProjectConfig) => void;

interface SectionView {
  // Сброс раздела к значениям по умолчанию, если у раздела они есть
  reset?: (config: ProjectConfig) => ProjectConfig;
  render: (props: {
    config: ProjectConfig;
    patch: Patch;
    rootDir: string;
    projectId: string;
  }) => React.ReactNode;
}

// Содержимое разделов; названия, вкладки и слова для поиска — в lib/settings-index
const VIEWS: Record<string, SectionView> = {
  'video-style': {
    render: ({ config, patch }) => (
      <div className="flex flex-col gap-5">
        <ContentPresetPicker config={config} patch={patch} />
        <FormatEditor config={config} patch={patch} />
        <PlaybookEditor config={config} patch={patch} />
      </div>
    ),
  },
  'video-library': {
    render: ({ config, patch, projectId }) => (
      <LibraryEditor projectId={projectId} config={config} patch={patch} />
    ),
  },
  'video-series': {
    render: ({ config, patch, projectId }) => (
      <SeriesEditor projectId={projectId} config={config} patch={patch} />
    ),
  },
  'video-generators': {
    render: ({ config, patch }) => <GeneratorsEditor config={config} patch={patch} />,
  },
  'video-quality': {
    render: ({ config, patch }) => <QualityEditor config={config} patch={patch} />,
  },
  'video-publish': {
    render: ({ config, patch }) => <PublishEditor config={config} patch={patch} />,
  },
  'video-budget': {
    render: ({ config, patch }) => <MediaBudgetEditor config={config} patch={patch} />,
  },
  mode: {
    render: ({ config, patch }) => (
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <p className="text-[13px] font-medium">{t('ui:workStyle.label')}</p>
          <WorkStylePicker config={config} patch={patch} />
        </div>
        <div className="flex flex-col gap-2">
          <p className="text-[13px] font-medium">{t('ui:presets.label')}</p>
          <PresetPicker config={config} patch={patch} />
        </div>
      </div>
    ),
  },
  general: {
    render: ({ config, patch, rootDir }) => (
      <GeneralEditor config={config} patch={patch} rootDir={rootDir} />
    ),
  },
  repos: {
    render: ({ config, patch, rootDir }) => (
      <ReposEditor config={config} patch={patch} rootDir={rootDir} />
    ),
  },
  docs: { render: ({ config, patch }) => <DocsEditor config={config} patch={patch} /> },
  variables: { render: ({ config, patch }) => <VariablesEditor config={config} patch={patch} /> },
  workflow: {
    reset: config => ({ ...config, workflow: defaultWorkflow() }),
    render: ({ config, patch }) => <WorkflowEditor config={config} patch={patch} />,
  },
  'human-check': {
    reset: config => ({
      ...config,
      workflow: { ...config.workflow, humanCheck: DEFAULT_HUMAN_CHECK },
    }),
    render: ({ config, patch }) => <HumanCheckEditor config={config} patch={patch} />,
  },
  focus: {
    reset: config => ({ ...config, focus: [...TASK_FOCUS_KINDS] }),
    render: ({ config, patch }) => <FocusEditor config={config} patch={patch} />,
  },
  review: {
    reset: config => ({
      ...config,
      loop: { ...config.loop, backlogReview: defaultLoopSettings().backlogReview },
    }),
    render: ({ config, patch, rootDir }) => (
      <BacklogReviewEditor config={config} patch={patch} rootDir={rootDir} />
    ),
  },
  'code-review': {
    reset: config => ({ ...config, review: DEFAULT_CODE_REVIEW }),
    render: ({ config, patch, rootDir }) => (
      <CodeReviewEditor config={config} patch={patch} rootDir={rootDir} />
    ),
  },
  memory: {
    reset: config => ({ ...config, memory: DEFAULT_MEMORY }),
    render: ({ config, patch }) => <MemoryEditor config={config} patch={patch} />,
  },
  'agent-kind': { render: ({ config, patch }) => <AgentPicker config={config} patch={patch} /> },
  models: {
    reset: config => ({
      ...config,
      models: defaultModelsFor(config.agent.provider, config.models),
    }),
    render: ({ config, patch }) => <ModelsEditor config={config} patch={patch} />,
  },
  tags: {
    reset: config => ({ ...config, tagRules: DEFAULT_TAG_RULES }),
    render: ({ config, patch }) => <TagRulesEditor config={config} patch={patch} />,
  },
  browser: {
    reset: config => ({ ...config, browser: DEFAULT_BROWSER }),
    render: ({ config, patch }) => <BrowserEditor config={config} patch={patch} />,
  },
  subagents: {
    reset: config => ({ ...config, subagents: [] }),
    render: ({ config, patch }) => <SubagentsEditor config={config} patch={patch} />,
  },
  agent: { render: ({ config, patch }) => <AgentEditor config={config} patch={patch} /> },
  limits: { render: ({ config, patch }) => <LimitsEditor config={config} patch={patch} /> },
  loop: {
    // Лимиты, расписание и ветки живут в своих разделах: сброс «Цикла» их не трогает
    reset: config => ({
      ...config,
      loop: {
        ...defaultLoopSettings(),
        schedule: config.loop.schedule,
        pauseOnBattery: config.loop.pauseOnBattery,
        maxIterationsPerRun: config.loop.maxIterationsPerRun,
        maxCostPerRunUsd: config.loop.maxCostPerRunUsd,
        branchPrefix: config.loop.branchPrefix,
        branchMode: config.loop.branchMode,
        backlogReview: config.loop.backlogReview,
        pushBranch: config.loop.pushBranch,
        pushBranches: config.loop.pushBranches,
        agentPush: config.loop.agentPush,
        agentMerge: config.loop.agentMerge,
        coAuthor: config.loop.coAuthor,
        git: config.loop.git,
      },
    }),
    render: ({ config, patch }) => <LoopTuningEditor config={config} patch={patch} />,
  },
  branch: { render: ({ config, patch }) => <BranchEditor config={config} patch={patch} /> },
  parallel: {
    reset: config => ({
      ...config,
      parallel: {
        ...config.parallel,
        slots: DEFAULT_PARALLEL.slots,
        merge: DEFAULT_PARALLEL.merge,
      },
    }),
    render: ({ config, patch }) => <ParallelSlotsEditor config={config} patch={patch} />,
  },
  'parallel-copies': {
    reset: config => ({
      ...config,
      parallel: {
        ...config.parallel,
        copyDirs: DEFAULT_PARALLEL.copyDirs,
        setup: DEFAULT_PARALLEL.setup,
        setupWhen: DEFAULT_PARALLEL.setupWhen,
      },
    }),
    render: ({ config, patch, projectId }) => (
      <ParallelCopiesEditor config={config} patch={patch} projectId={projectId} />
    ),
  },
  'parallel-app': {
    reset: config => ({
      ...config,
      parallel: {
        ...config.parallel,
        liveAlone: DEFAULT_PARALLEL.liveAlone,
        refill: DEFAULT_PARALLEL.refill,
        refillMax: DEFAULT_PARALLEL.refillMax,
        ports: DEFAULT_PARALLEL.ports,
        portStep: DEFAULT_PARALLEL.portStep,
        start: DEFAULT_PARALLEL.start,
        stop: DEFAULT_PARALLEL.stop,
      },
    }),
    render: ({ config, patch, projectId }) => (
      <ParallelAppEditor config={config} patch={patch} projectId={projectId} />
    ),
  },
  'parallel-exclusive': {
    reset: config => ({
      ...config,
      parallel: { ...config.parallel, exclusiveTags: DEFAULT_PARALLEL.exclusiveTags },
    }),
    render: ({ config, patch }) => <ParallelExclusiveEditor config={config} patch={patch} />,
  },
  protected: {
    reset: config => ({ ...config, protectedPaths: [] }),
    render: ({ config, patch }) => <ProtectedPathsEditor config={config} patch={patch} />,
  },
  copy: {
    render: ({ patch, projectId }) => <CopyFromProject projectId={projectId} patch={patch} />,
  },
};

const NAV_PANE: PaneOptions = { initial: 200, min: 170, max: 360 };

export function ProjectSettingsScreen() {
  const { projectId } = useParams({ from: '/_app/projects/$projectId' });
  const search = useSearch({ from: '/_app/projects/$projectId/settings' });
  const navigate = useNavigate({ from: '/projects/$projectId/settings' });
  const navPane = usePane('settings.nav', NAV_PANE);
  const project = useProject(projectId);
  const save = useAction('projects.updateConfig', () => [keys.project(projectId)]);
  const remove = useAction('projects.remove');
  const toHome = useNavigate();
  const [draft, setDraft] = useState<ProjectConfig | null>(null);
  const [query, setQuery] = useState('');
  // Отключение оставляет папку .autopilot на диске, полное удаление отправляет её в корзину
  const [confirmRemove, setConfirmRemove] = useState<'detach' | 'purge' | null>(null);
  const config = project.data?.config ?? null;
  // Вкладка из адреса; раздел из палитры или поиска открывает свою вкладку
  const tab: ProjectSettingsTab = search.tab ?? sectionTab(search.section) ?? 'project';
  const searching = query.trim().length > 0;
  // Разделы вкладки видны все, но свёрнутыми карточками: раскрыт тот, что открыли (из меню, поиска или по адресу),
  // остальные раскрываются нажатием. Нет ни длинной ленты, ни страниц. Найденное поиском раскрыто целиком
  const kind = config?.kind ?? 'code';
  const tabSections = projectSettingsSections(kind).filter(section => section.tab === tab);
  const sections = searching
    ? projectSettingsSections(kind).filter(section => matchesSettings(section, query))
    : tabSections;
  const [opened, setOpened] = useState<string[]>([]);
  const firstSection = tabSections[0]?.id ?? null;
  const toggle = (id: string): void =>
    setOpened(current =>
      current.includes(id) ? current.filter(entry => entry !== id) : [...current, id],
    );

  useEffect(() => {
    setDraft(null);
  }, [projectId]);

  const loaded = config !== null;
  // Новая вкладка — раскрыт её первый раздел; раздел из меню, поиска или адреса раскрывается и встаёт в вид
  useEffect(() => {
    setOpened(firstSection ? [firstSection] : []);
  }, [tab, firstSection]);
  useEffect(() => {
    const id = search.section;
    if (!id || !loaded) return;
    setOpened(current => (current.includes(id) ? current : [...current, id]));
    requestAnimationFrame(() => {
      const target = document.getElementById(`settings-${id}`);
      if (target) scrollToElement(target, 'smooth');
    });
  }, [search.section, loaded, tab]);

  if (!project.data) return null;
  if (!config) {
    return (
      <div className="px-8 py-6">
        <Banner tone="fail" title={t('editors:screen.nothing')}>
          {t('editors:screen.broken', {
            error: project.data.configError,
            path: project.data.loopDir,
          })}
        </Banner>
      </div>
    );
  }
  const data = project.data;
  const value = draft ?? config;
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(config);
  const patch: Patch = change => setDraft(change(value));
  // Черновик проверяется той же схемой, что и при записи: ошибка видна до сохранения и с названием поля
  const invalid = dirty ? configIssue(value) : null;
  const running = data.status.phase !== 'stopped';
  // Открыть вкладку и раздел в ней (без раздела — первый): экран встаёт к началу
  const openTab = (nextTab: ProjectSettingsTab, section?: string): void => {
    setQuery('');
    void navigate({ search: { tab: nextTab, section }, replace: true });
    const top = document.getElementById('project-settings-top');
    if (top) scrollToElement(top);
  };

  return (
    <div id="project-settings-top" className="mx-auto flex max-w-[1200px] flex-col px-8 pb-6">
      <div
        id="project-settings-header"
        className="sticky top-0 z-30 -mx-8 mb-6 flex flex-col gap-3 border-b border-line bg-surface px-8 pt-4 pb-0">
        <div className="flex items-center gap-3">
          <div className="relative w-[min(420px,100%)]">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-3"
              aria-hidden
            />
            <Input
              value={query}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Escape') setQuery('');
              }}
              placeholder={t('editors:screen.search')}
              aria-label={t('editors:screen.searchLabel')}
              className="pl-9"
            />
          </div>
          {searching ? (
            <p className="text-[12.5px] text-text-3">
              {sections.length > 0
                ? t('editors:screen.found', { count: sections.length })
                : t('editors:screen.nothingFound')}
            </p>
          ) : null}
        </div>
        <div
          role="tablist"
          aria-label={t('editors:screen.groups')}
          className="flex gap-1 overflow-x-auto [scrollbar-width:none]">
          {projectSettingsTabs(kind).map(item => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={!searching && tab === item.id}
              onClick={() => openTab(item.id)}
              className="-mb-px shrink-0 rounded-t-md border-b-2 border-transparent px-3 py-2 outline-none focus-visible:bg-raised text-[13.5px] whitespace-nowrap text-text-2 transition-colors hover:text-text aria-selected:border-ink aria-selected:font-medium aria-selected:text-text">
              {item.title}
            </button>
          ))}
        </div>
      </div>
      <div className="flex max-lg:flex-col">
        <nav
          aria-label={t('editors:screen.sections')}
          className="sticky top-32 flex shrink-0 flex-col gap-0.5 self-start max-lg:hidden"
          style={{ width: navPane.size }}>
          {sections.map(section => (
            <a
              key={section.id}
              href={`#settings-${section.id}`}
              onClick={event => {
                event.preventDefault();
                openTab(section.tab, section.id);
              }}
              aria-current={!searching && search.section === section.id ? 'location' : undefined}
              className="rounded-md border-l-2 border-transparent px-2.5 py-1.5 text-[13.5px] text-text-2 no-underline transition-colors hover:bg-raised hover:text-text aria-[current]:border-ink aria-[current]:bg-raised aria-[current]:font-medium aria-[current]:text-text">
              {section.title}
            </a>
          ))}
        </nav>
        <ResizeHandle
          pane={navPane}
          label={t('editors:screen.menuWidth')}
          className="mx-5 self-stretch max-lg:hidden"
        />
        <div className="flex min-w-0 flex-1 flex-col gap-3 pb-28">
          {running ? (
            <Banner tone="info" title={t('editors:screen.running')}>
              {t('editors:screen.runningAbout')}
            </Banner>
          ) : null}
          {sections.map(section => {
            const view = VIEWS[section.id];
            const danger = section.id === 'danger';
            const open = searching || opened.includes(section.id);
            return (
              <section
                key={section.id}
                id={`settings-${section.id}`}
                aria-labelledby={`settings-${section.id}-title`}
                className={`scroll-mt-36 overflow-hidden rounded-xl border bg-surface transition-colors ${danger ? 'border-fail/30' : open ? 'border-line-strong' : 'border-line hover:border-line-strong'}`}>
                <header
                  className={`flex items-start justify-between gap-4 bg-sunken/60 px-6 ${open ? 'border-b border-line py-4' : 'py-3.5'}`}>
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={`settings-${section.id}-body`}
                    disabled={searching}
                    onClick={() => toggle(section.id)}
                    className="flex min-w-0 flex-1 items-start gap-3 text-left">
                    <ChevronRight
                      aria-hidden
                      className={`mt-1 size-4 shrink-0 text-text-3 transition-transform duration-150 ${open ? 'rotate-90' : ''} ${searching ? 'hidden' : ''}`}
                    />
                    <span className="min-w-0">
                      {searching ? (
                        <span className="mb-0.5 block text-[11.5px] tracking-wide text-text-3 uppercase">
                          {projectSettingsTabs().find(item => item.id === section.tab)?.title}
                        </span>
                      ) : null}
                      <h2
                        id={`settings-${section.id}-title`}
                        className={`font-semibold ${open ? 'text-[16px]' : 'text-[14.5px]'}`}>
                        {section.title}
                      </h2>
                      <span
                        className={`mt-1 max-w-[72ch] text-[13px] leading-relaxed text-text-2 ${open ? 'block' : 'line-clamp-1'}`}>
                        {section.about}
                      </span>
                    </span>
                  </button>
                  {open && view?.reset ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={RotateCcw}
                      onClick={() => setDraft(view.reset ? view.reset(value) : value)}
                      title={t('editors:screen.resetTitle')}>
                      {t('editors:screen.reset')}
                    </Button>
                  ) : null}
                </header>
                {open ? (
                  <div id={`settings-${section.id}-body`} className="px-6 py-6">
                    {danger ? (
                      <>
                        <p className="mt-1 max-w-[70ch] text-[13px] leading-relaxed text-text-2">
                          <Trans
                            t={t}
                            i18nKey="editors:screen.detachAbout"
                            components={{ b: <span className="font-medium text-text" /> }}
                          />
                        </p>
                        <p className="mt-2 max-w-[70ch] text-[13px] leading-relaxed text-text-2">
                          <Trans
                            t={t}
                            i18nKey="editors:screen.purgeAbout"
                            components={{ b: <span className="font-medium text-text" /> }}
                          />
                        </p>
                        {running ? (
                          <p className="mt-2 text-[13px] text-warn">
                            {t('editors:screen.stopFirst')}
                          </p>
                        ) : null}
                        {remove.error ? (
                          <p className="mt-2 text-[13px] text-fail">{errorText(remove.error)}</p>
                        ) : null}
                        <div className="mt-4 flex gap-2">
                          <Button
                            variant="danger"
                            disabled={running}
                            onClick={() => setConfirmRemove('detach')}>
                            {t('editors:screen.detach')}
                          </Button>
                          <Button
                            variant="danger"
                            disabled={running}
                            onClick={() => setConfirmRemove('purge')}>
                            {t('editors:screen.purge')}
                          </Button>
                        </div>
                      </>
                    ) : (
                      view?.render({ config: value, patch, rootDir: data.rootDir, projectId })
                    )}
                  </div>
                ) : null}
              </section>
            );
          })}
          <p className="text-[12.5px] text-text-3">
            <Trans
              t={t}
              i18nKey="editors:screen.file"
              values={{ path: data.loopDir }}
              components={{
                path: <span className="font-mono" />,
                prompts: (
                  <Link
                    to="/projects/$projectId/files"
                    params={{ projectId }}
                    className="text-ink hover:underline"
                  />
                ),
              }}
            />
          </p>
        </div>
      </div>
      {dirty ? (
        <div className="fixed right-8 bottom-6 left-[calc(var(--sidebar-w,244px)+2rem)] z-20 mx-auto flex max-w-[900px] items-center justify-between gap-4 rounded-xl border border-line bg-raised px-5 py-3 shadow-pop">
          <p className="min-w-0 text-[13px] text-text-2">
            {invalid ? (
              <span className="text-fail">{invalid}</span>
            ) : save.error ? (
              <span className="text-fail">{errorText(save.error)}</span>
            ) : (
              t('editors:screen.unsaved')
            )}
          </p>
          <div className="flex shrink-0 gap-2">
            <Button variant="ghost" onClick={() => setDraft(null)}>
              {t('editors:screen.discard')}
            </Button>
            <Button
              variant="primary"
              busy={save.isPending}
              disabled={invalid !== null}
              onClick={() =>
                save.mutate({ projectId, config: value }, { onSuccess: () => setDraft(null) })
              }>
              {t('editors:screen.save')}
            </Button>
          </div>
        </div>
      ) : null}
      <ConfirmDialog
        open={confirmRemove !== null}
        onOpenChange={open => {
          if (!open) setConfirmRemove(null);
        }}
        title={
          confirmRemove === 'purge'
            ? t('editors:screen.purgeTitle', { name: config.name })
            : t('editors:screen.detachTitle', { name: config.name })
        }
        confirmLabel={
          confirmRemove === 'purge'
            ? t('editors:screen.purgeConfirm')
            : t('editors:screen.detachConfirm')
        }
        busy={remove.isPending}
        onConfirm={() =>
          remove.mutate(
            { projectId, purge: confirmRemove === 'purge' },
            { onSuccess: () => void toHome({ to: '/' }), onSettled: () => setConfirmRemove(null) },
          )
        }>
        {confirmRemove === 'purge' ? (
          <>
            <Trans
              t={t}
              i18nKey="editors:screen.purgeConfirmAbout"
              values={{ path: data.loopDir }}
              components={{ path: <span className="font-mono" /> }}
            />
          </>
        ) : (
          <>{t('editors:screen.detachConfirmAbout', { path: data.loopDir })}</>
        )}
      </ConfirmDialog>
    </div>
  );
}

// Первая ошибка черновика настроек человеческим текстом: путь поля и сообщение схемы
function configIssue(config: ProjectConfig): string | null {
  const parsed = projectConfigSchema.safeParse(config);
  if (parsed.success) return null;
  const issue = parsed.error.issues[0];
  if (!issue) return null;
  return t('editors:screen.invalid', { issue: issueWithPath(issue) });
}
