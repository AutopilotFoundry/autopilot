import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { RotateCcw, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Trans } from 'react-i18next';

import { issueWithPath } from '@shared/i18n';
import {
  DEFAULT_BROWSER,
  DEFAULT_CODE_REVIEW,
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
  ParallelAppEditor,
  ParallelCopiesEditor,
  ParallelExclusiveEditor,
  ParallelSlotsEditor,
} from '../components/parallel-editors';
import { ResizeHandle, usePane } from '../components/resizable';
import type { PaneOptions } from '../components/resizable';
import { CopyFromProject, PresetPicker, VariablesEditor } from '../components/settings-extras';
import { Banner, Button, Input } from '../components/ui';
import { BrowserEditor, WorkflowEditor } from '../components/workflow-editors';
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
  mode: { render: ({ config, patch }) => <PresetPicker config={config} patch={patch} /> },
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
        agentPush: config.loop.agentPush,
        agentMerge: config.loop.agentMerge,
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
        ports: DEFAULT_PARALLEL.ports,
        portStep: DEFAULT_PARALLEL.portStep,
      },
    }),
    render: ({ config, patch }) => <ParallelAppEditor config={config} patch={patch} />,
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

// Раздел считается текущим, когда его верх ближе этого к шапке с вкладками
const ACTIVE_OFFSET = 48;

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
  const sections = searching
    ? projectSettingsSections().filter(section => matchesSettings(section, query))
    : projectSettingsSections().filter(section => section.tab === tab);
  // Разделы появляются вместе с конфигурацией: до неё следить не за чем
  const { active, pin } = useActiveSection(
    config ? sections.map(section => `settings-${section.id}`) : [],
  );

  useEffect(() => {
    setDraft(null);
  }, [projectId]);

  const loaded = config !== null;
  // Переход к разделу по адресу: прокрутка после того, как вкладка отрисовалась
  useEffect(() => {
    if (!search.section || !loaded) return;
    const target = document.getElementById(`settings-${search.section}`);
    if (target) scrollToElement(target, 'smooth');
  }, [search.section, loaded]);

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
  const openTab = (next: ProjectSettingsTab, section?: string): void => {
    setQuery('');
    void navigate({ search: { tab: next, section }, replace: true });
    if (!section) {
      const top = document.getElementById('project-settings-top');
      if (top) scrollToElement(top);
    }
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
          {projectSettingsTabs().map(item => (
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
                const target = document.getElementById(`settings-${section.id}`);
                pin(section.id);
                if (target) scrollToElement(target, 'smooth');
              }}
              aria-current={active === section.id ? 'location' : undefined}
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
        <div className="flex min-w-0 flex-1 flex-col gap-8 pb-28">
          {running ? (
            <Banner tone="info" title={t('editors:screen.running')}>
              {t('editors:screen.runningAbout')}
            </Banner>
          ) : null}
          {sections.map(section => {
            const view = VIEWS[section.id];
            const danger = section.id === 'danger';
            return (
              <section
                key={section.id}
                id={`settings-${section.id}`}
                aria-labelledby={`settings-${section.id}-title`}
                className={`scroll-mt-36 overflow-hidden rounded-xl border bg-surface ${danger ? 'border-fail/30' : 'border-line'}`}>
                <header className="flex items-start justify-between gap-4 border-b border-line bg-sunken/60 px-6 py-4">
                  <div className="min-w-0">
                    {searching ? (
                      <p className="mb-0.5 text-[11.5px] tracking-wide text-text-3 uppercase">
                        {projectSettingsTabs().find(item => item.id === section.tab)?.title}
                      </p>
                    ) : null}
                    <h2 id={`settings-${section.id}-title`} className="text-[16px] font-semibold">
                      {section.title}
                    </h2>
                    <p className="mt-1 max-w-[72ch] text-[13px] leading-relaxed text-text-2">
                      {section.about}
                    </p>
                  </div>
                  {view?.reset ? (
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
                <div className="px-6 py-6">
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

// Раздел, который сейчас читают: последний, чей верх уже дошёл до шапки с вкладками; у самого низа страницы —
// последний раздел (короткие нижние разделы до шапки не доезжают). Считается на каждом кадре прокрутки.
// Пункт меню, по которому кликнули, остаётся выбранным, пока человек сам не прокрутит страницу
function useActiveSection(ids: string[]): { active: string | null; pin: (id: string) => void } {
  const [active, setActive] = useState<string | null>(null);
  const pinned = useRef<string | null>(null);
  const key = ids.join(',');
  useEffect(() => {
    const list = key.split(',').filter(Boolean);
    let frame = 0;
    const measure = (): void => {
      frame = 0;
      if (pinned.current !== null) return;
      const header = document.getElementById('project-settings-header');
      const line = (header?.getBoundingClientRect().bottom ?? 0) + ACTIVE_OFFSET;
      const pane = header ? scrollParent(header) : null;
      const atBottom =
        pane !== null &&
        pane.scrollTop > 0 &&
        pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 2;
      let current = list[0] ?? null;
      if (atBottom) current = list[list.length - 1] ?? current;
      else
        for (const id of list) {
          const element = document.getElementById(id);
          if (element && element.getBoundingClientRect().top <= line) current = id;
        }
      setActive(current ? current.replace(/^settings-/, '') : null);
    };
    const schedule = (): void => {
      if (frame === 0) frame = requestAnimationFrame(measure);
    };
    // Прокрутку начал человек: выбор кликом снимается
    const release = (): void => {
      if (pinned.current === null) return;
      pinned.current = null;
      schedule();
    };
    measure();
    // Прокручивается не окно, а панель экрана: слушаем прокрутку любого предка в фазе перехвата
    document.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    window.addEventListener('wheel', release, { passive: true });
    window.addEventListener('touchmove', release, { passive: true });
    window.addEventListener('keydown', release);
    // Перетаскивание полосы прокрутки; клик по меню тоже начинается с него, но выбор ставится уже после
    window.addEventListener('pointerdown', release);
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame);
      document.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('wheel', release);
      window.removeEventListener('touchmove', release);
      window.removeEventListener('keydown', release);
      window.removeEventListener('pointerdown', release);
    };
  }, [key]);
  const pin = (id: string): void => {
    pinned.current = id;
    setActive(id);
  };
  return { active, pin };
}

function scrollParent(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight)
      return node;
  }
  return null;
}
