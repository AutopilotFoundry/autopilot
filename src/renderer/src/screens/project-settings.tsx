import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { ArrowLeft, ArrowRight, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';

import {
  DEFAULT_CODE_REVIEW,
  DEFAULT_LOOP_SETTINGS,
  DEFAULT_MEMORY,
  DEFAULT_TAG_RULES,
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
import { ResizeHandle, usePane } from '../components/resizable';
import type { PaneOptions } from '../components/resizable';
import { CopyFromProject, PresetPicker, VariablesEditor } from '../components/settings-extras';
import { Banner, Button } from '../components/ui';
import { errorText } from '../lib/api';
import { keys, useAction, useProject } from '../lib/queries';
import { scrollToElement } from '../lib/scroll';

type Patch = (change: (current: ProjectConfig) => ProjectConfig) => void;

interface Section {
  id: string;
  title: string;
  about: string;
  // Сброс раздела к значениям по умолчанию, если у раздела они есть
  reset?: (config: ProjectConfig) => ProjectConfig;
  render: (props: {
    config: ProjectConfig;
    patch: Patch;
    rootDir: string;
    projectId: string;
  }) => React.ReactNode;
}

const BASIC: Section[] = [
  {
    id: 'mode',
    title: 'Режим работы',
    about: 'Готовые сочетания моделей и порогов экономии. Выбор меняет модели и пороги ниже.',
    render: ({ config, patch }) => <PresetPicker config={config} patch={patch} />,
  },
  {
    id: 'general',
    title: 'Проект',
    about: 'Название, идея и цели попадают в промпты.',
    render: ({ config, patch, rootDir }) => (
      <GeneralEditor config={config} patch={patch} rootDir={rootDir} />
    ),
  },
  {
    id: 'agent-kind',
    title: 'Агент',
    about: 'Кто делает задачи и кто подменяет его при лимите подписки.',
    render: ({ config, patch }) => <AgentPicker config={config} patch={patch} />,
  },
  {
    id: 'models',
    title: 'Модели',
    about: 'Модель и усилие по видам сессий.',
    reset: config => ({
      ...config,
      models: defaultModelsFor(config.agent.provider, config.models),
    }),
    render: ({ config, patch }) => <ModelsEditor config={config} patch={patch} />,
  },
  {
    id: 'tags',
    title: 'Метки задач',
    about:
      'Метка в начале задачи, например [ui], меняет профиль, модель у любого агента очереди или включает браузер.',
    reset: config => ({ ...config, tagRules: DEFAULT_TAG_RULES }),
    render: ({ config, patch }) => <TagRulesEditor config={config} patch={patch} />,
  },
  {
    id: 'protected',
    title: 'Запретные файлы',
    about: 'Пути, которые агенты не меняют или не трогают вовсе. По умолчанию запретов нет.',
    reset: config => ({ ...config, protectedPaths: [] }),
    render: ({ config, patch }) => <ProtectedPathsEditor config={config} patch={patch} />,
  },
  {
    id: 'subagents',
    title: 'Субагенты',
    about:
      'Помощники, которым агент поручает часть задачи: ревью, поиск, тесты. Модель — отдельно у каждого агента очереди.',
    reset: config => ({ ...config, subagents: [] }),
    render: ({ config, patch }) => <SubagentsEditor config={config} patch={patch} />,
  },
  {
    id: 'limits',
    title: 'Лимиты и расписание',
    about: 'Сколько циклу можно потратить и когда работать.',
    render: ({ config, patch }) => <LimitsEditor config={config} patch={patch} />,
  },
  {
    id: 'focus',
    title: 'Фокус задач',
    about:
      'Какие задачи агент заводит сам при планировании. Уже стоящие в бэклоге он делает как есть.',
    reset: config => ({ ...config, focus: [...TASK_FOCUS_KINDS] }),
    render: ({ config, patch }) => <FocusEditor config={config} patch={patch} />,
  },
  {
    id: 'review',
    title: 'Проверка бэклога',
    about:
      'Дешёвая модель сверяет задачи, которые агент дописал, с фокусом, blocked.md и твоими правилами.',
    reset: config => ({
      ...config,
      loop: { ...config.loop, backlogReview: DEFAULT_LOOP_SETTINGS.backlogReview },
    }),
    render: ({ config, patch, rootDir }) => (
      <BacklogReviewEditor config={config} patch={patch} rootDir={rootDir} />
    ),
  },
  {
    id: 'code-review',
    title: 'Ревью кода',
    about:
      'Независимый ревьюер раз в несколько итераций ищет дефекты в коммитах цикла; найденное цикл исправляет первым.',
    reset: config => ({ ...config, review: DEFAULT_CODE_REVIEW }),
    render: ({ config, patch, rootDir }) => (
      <CodeReviewEditor config={config} patch={patch} rootDir={rootDir} />
    ),
  },
  {
    id: 'docs',
    title: 'Документ проекта',
    about:
      'Агент время от времени сверяет общий документ с кодом, чтобы любая следующая сессия и любой агент начинали с верной картины.',
    render: ({ config, patch }) => <DocsEditor config={config} patch={patch} />,
  },
  {
    id: 'memory',
    title: 'Память цикла',
    about:
      'decisions.md и analysis.md агент дописывает каждую итерацию: старшие записи цикл сам переносит в архив.',
    reset: config => ({ ...config, memory: DEFAULT_MEMORY }),
    render: ({ config, patch }) => <MemoryEditor config={config} patch={patch} />,
  },
  {
    id: 'branch',
    title: 'Ветки, пуш и слияние',
    about:
      'Куда цикл коммитит и можно ли агенту пушить и вливать в основные ветки. По умолчанию нельзя.',
    render: ({ config, patch }) => <BranchEditor config={config} patch={patch} />,
  },
  {
    id: 'repos',
    title: 'Репозитории и проверки',
    about:
      'После каждой итерации цикл проверяет репозитории с новыми коммитами: сначала библиотеки, потом приложения.',
    render: ({ config, patch, rootDir }) => (
      <ReposEditor config={config} patch={patch} rootDir={rootDir} />
    ),
  },
];

const ADVANCED: Section[] = [
  {
    id: 'loop',
    title: 'Цикл',
    about: 'Таймауты, паузы, починки, пороги экономии, отправка ветки и сон.',
    // Основные настройки (лимиты, расписание, ветки) сброс расширенного раздела не трогает
    reset: config => ({
      ...config,
      loop: {
        ...DEFAULT_LOOP_SETTINGS,
        schedule: config.loop.schedule,
        pauseOnBattery: config.loop.pauseOnBattery,
        maxIterationsPerRun: config.loop.maxIterationsPerRun,
        maxCostPerRunUsd: config.loop.maxCostPerRunUsd,
        branchPrefix: config.loop.branchPrefix,
        newBranchPerRun: config.loop.newBranchPerRun,
        backlogReview: config.loop.backlogReview,
      },
    }),
    render: ({ config, patch }) => <LoopTuningEditor config={config} patch={patch} />,
  },
  {
    id: 'variables',
    title: 'Переменные промптов',
    about: 'Свои подстановки {{имя}} для промптов задачи и починки.',
    render: ({ config, patch }) => <VariablesEditor config={config} patch={patch} />,
  },
  {
    id: 'agent',
    title: 'Окружение агента',
    about: 'Переменные окружения и дополнительные аргументы CLI агента.',
    render: ({ config, patch }) => <AgentEditor config={config} patch={patch} />,
  },
  {
    id: 'copy',
    title: 'Скопировать из проекта',
    about: 'Взять модели, цикл, метки или агента у другого проекта.',
    render: ({ patch, projectId }) => <CopyFromProject projectId={projectId} patch={patch} />,
  },
];

const NAV_PANE: PaneOptions = { initial: 200, min: 170, max: 360 };

export function ProjectSettingsScreen() {
  const { projectId } = useParams({ from: '/_app/projects/$projectId' });
  const search = useSearch({ from: '/_app/projects/$projectId/settings' });
  const navigate = useNavigate({ from: '/projects/$projectId/settings' });
  const advanced = search.mode === 'advanced';
  const navPane = usePane('settings.nav', NAV_PANE);
  const project = useProject(projectId);
  const save = useAction('projects.updateConfig', () => [keys.project(projectId)]);
  const remove = useAction('projects.remove');
  const toHome = useNavigate();
  const [draft, setDraft] = useState<ProjectConfig | null>(null);
  // Отключение оставляет папку .autopilot на диске, полное удаление отправляет её в корзину
  const [confirmRemove, setConfirmRemove] = useState<'detach' | 'purge' | null>(null);
  const config = project.data?.config ?? null;
  // Разделы появляются вместе с конфигурацией: до неё следить не за чем
  const active = useActiveSection(
    config ? (advanced ? ADVANCED : BASIC).map(section => `settings-${section.id}`) : [],
  );

  useEffect(() => {
    setDraft(null);
  }, [projectId]);

  if (!project.data) return null;
  if (!config) {
    return (
      <div className="px-8 py-6">
        <Banner tone="fail" title="Нечего настраивать">
          Конфигурация проекта не читается: {project.data.configError}. Исправь файл{' '}
          {project.data.loopDir}/config.json вручную.
        </Banner>
      </div>
    );
  }
  const value = draft ?? config;
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(config);
  const patch: Patch = change => setDraft(change(value));
  // Черновик проверяется той же схемой, что и при записи: ошибка видна до сохранения и с названием поля
  const invalid = dirty ? configIssue(value) : null;
  const running = project.data.status.phase !== 'stopped';
  const sections = advanced ? ADVANCED : BASIC;
  const switchMode = (mode: 'advanced' | undefined): void => {
    void navigate({ search: { mode }, replace: true });
    const top = document.getElementById('project-settings-top');
    if (top) scrollToElement(top);
  };

  return (
    <div
      id="project-settings-top"
      className="mx-auto flex max-w-[1200px] px-8 py-6 max-lg:flex-col">
      <nav
        aria-label="Разделы настроек"
        className="sticky top-6 flex shrink-0 flex-col gap-0.5 self-start max-lg:hidden"
        style={{ width: navPane.size }}>
        <div
          className="mb-3 flex rounded-md border border-line bg-raised p-0.5"
          role="group"
          aria-label="Уровень настроек">
          <button
            type="button"
            aria-pressed={!advanced}
            onClick={() => switchMode(undefined)}
            className="flex-1 rounded px-2 py-1 text-[12.5px] text-text-2 aria-pressed:bg-sunken aria-pressed:font-medium aria-pressed:text-text">
            Основные
          </button>
          <button
            type="button"
            aria-pressed={advanced}
            onClick={() => switchMode('advanced')}
            className="flex-1 rounded px-2 py-1 text-[12.5px] text-text-2 aria-pressed:bg-sunken aria-pressed:font-medium aria-pressed:text-text">
            Расширенные
          </button>
        </div>
        {sections.map(section => (
          <a
            key={section.id}
            href={`#settings-${section.id}`}
            onClick={event => {
              event.preventDefault();
              const target = document.getElementById(`settings-${section.id}`);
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
        label="Ширина меню настроек"
        className="mx-5 self-stretch max-lg:hidden"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-8 pb-28">
        {running ? (
          <Banner tone="info" title="Цикл работает">
            Сохранённые настройки подхватятся со следующей итерации.
          </Banner>
        ) : null}
        {advanced ? (
          <button
            type="button"
            onClick={() => switchMode(undefined)}
            className="flex items-center gap-1.5 self-start text-[13px] text-text-2 hover:text-text">
            <ArrowLeft className="size-4" aria-hidden />
            Основные настройки
          </button>
        ) : null}
        {sections.map(section => (
          <section
            key={section.id}
            id={`settings-${section.id}`}
            aria-labelledby={`settings-${section.id}-title`}
            className="scroll-mt-6 overflow-hidden rounded-xl border border-line bg-surface">
            <header className="flex items-start justify-between gap-4 border-b border-line bg-sunken/60 px-6 py-4">
              <div className="min-w-0">
                <h2 id={`settings-${section.id}-title`} className="text-[16px] font-semibold">
                  {section.title}
                </h2>
                <p className="mt-1 max-w-[72ch] text-[13px] leading-relaxed text-text-2">
                  {section.about}
                </p>
              </div>
              {section.reset ? (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={RotateCcw}
                  onClick={() => setDraft(section.reset ? section.reset(value) : value)}
                  title="Вернуть значения по умолчанию в черновик">
                  По умолчанию
                </Button>
              ) : null}
            </header>
            <div className="px-6 py-6">
              {section.render({ config: value, patch, rootDir: project.data.rootDir, projectId })}
            </div>
          </section>
        ))}
        {!advanced ? (
          <button
            type="button"
            onClick={() => switchMode('advanced')}
            className="flex items-center justify-between rounded-lg border border-line bg-raised px-5 py-4 text-left transition-colors hover:border-line-strong">
            <span>
              <span className="block text-[14px] font-semibold">Расширенные настройки</span>
              <span className="block text-[12.5px] text-text-3">
                Таймауты и паузы, метки задач, переменные промптов, окружение агента, копирование из
                другого проекта
              </span>
            </span>
            <ArrowRight className="size-4 text-text-3" aria-hidden />
          </button>
        ) : (
          <section
            id="settings-danger"
            aria-labelledby="settings-danger-title"
            className="scroll-mt-6 rounded-lg border border-fail/30 p-5">
            <h2 id="settings-danger-title" className="text-[15px] font-semibold">
              Отключение и удаление
            </h2>
            <p className="mt-1 max-w-[70ch] text-[13px] leading-relaxed text-text-2">
              <span className="font-medium text-text">Отключить</span> — проект пропадёт из
              приложения вместе с историей итераций, отчётами и аналитикой. Папка .autopilot с
              бэклогом, промптами, памятью и логами останется на диске: проект можно подключить
              снова.
            </p>
            <p className="mt-2 max-w-[70ch] text-[13px] leading-relaxed text-text-2">
              <span className="font-medium text-text">Удалить все данные</span> — то же, плюс папка
              .autopilot уйдёт в корзину. Код репозиториев, коммиты и ветки цикла не трогаются.
            </p>
            {running ? (
              <p className="mt-2 text-[13px] text-warn">Сначала останови цикл проекта.</p>
            ) : null}
            {remove.error ? (
              <p className="mt-2 text-[13px] text-fail">{errorText(remove.error)}</p>
            ) : null}
            <div className="mt-4 flex gap-2">
              <Button
                variant="danger"
                disabled={running}
                onClick={() => setConfirmRemove('detach')}>
                Отключить проект
              </Button>
              <Button variant="danger" disabled={running} onClick={() => setConfirmRemove('purge')}>
                Удалить все данные проекта
              </Button>
            </div>
          </section>
        )}
        <p className="text-[12.5px] text-text-3">
          Файл настроек: <span className="font-mono">{project.data.loopDir}/config.json</span> ·{' '}
          <Link
            to="/projects/$projectId/files"
            params={{ projectId }}
            className="text-ink hover:underline">
            промпты
          </Link>
        </p>
      </div>
      {dirty ? (
        <div className="fixed right-8 bottom-6 left-[calc(var(--sidebar-w,244px)+2rem)] z-20 mx-auto flex max-w-[900px] items-center justify-between gap-4 rounded-xl border border-line bg-raised px-5 py-3 shadow-pop">
          <p className="min-w-0 text-[13px] text-text-2">
            {invalid ? (
              <span className="text-fail">{invalid}</span>
            ) : save.error ? (
              <span className="text-fail">{errorText(save.error)}</span>
            ) : (
              'Есть несохранённые изменения'
            )}
          </p>
          <div className="flex shrink-0 gap-2">
            <Button variant="ghost" onClick={() => setDraft(null)}>
              Отменить
            </Button>
            <Button
              variant="primary"
              busy={save.isPending}
              disabled={invalid !== null}
              onClick={() =>
                save.mutate({ projectId, config: value }, { onSuccess: () => setDraft(null) })
              }>
              Сохранить настройки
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
            ? `Удалить все данные «${config.name}»?`
            : `Отключить «${config.name}»?`
        }
        confirmLabel={confirmRemove === 'purge' ? 'Удалить данные' : 'Отключить'}
        busy={remove.isPending}
        onConfirm={() =>
          remove.mutate(
            { projectId, purge: confirmRemove === 'purge' },
            { onSuccess: () => void toHome({ to: '/' }), onSettled: () => setConfirmRemove(null) },
          )
        }>
        {confirmRemove === 'purge' ? (
          <>
            История итераций, отчёты и журнал удалятся из приложения насовсем. Папка{' '}
            <span className="font-mono">{project.data.loopDir}</span> с бэклогом, промптами, памятью
            и логами уйдёт в корзину — оттуда её можно вернуть. Код и ветки репозиториев останутся.
          </>
        ) : (
          <>История итераций удалится из приложения. Файлы в {project.data.loopDir} останутся.</>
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
  const path = issue.path.join('.');
  const message =
    issue.code === 'too_small'
      ? `не меньше ${String(issue.minimum)}`
      : issue.code === 'too_big'
        ? `не больше ${String(issue.maximum)}`
        : issue.message;
  return `Не сохранится: ${path ? `${path} — ` : ''}${message}`;
}

// Раздел, который сейчас читают: верхний из видимых в окне. Меню подсвечивает его, чтобы длинный экран не терялся
function useActiveSection(ids: string[]): string | null {
  const [active, setActive] = useState<string | null>(null);
  const key = ids.join(',');
  useEffect(() => {
    const visible = new Map<string, number>();
    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.set(entry.target.id, entry.boundingClientRect.top);
          else visible.delete(entry.target.id);
        }
        const top = [...visible.entries()].sort((a, b) => a[1] - b[1])[0];
        if (top) setActive(top[0].replace(/^settings-/, ''));
      },
      { rootMargin: '0px 0px -55% 0px' },
    );
    for (const id of key.split(',').filter(Boolean)) {
      const element = document.getElementById(id);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [key]);
  return active;
}
