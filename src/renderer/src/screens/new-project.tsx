import { useNavigate } from '@tanstack/react-router';
import { Check, FolderOpen, GitFork } from 'lucide-react';
import { useEffect, useState } from 'react';

import type { FolderInspection } from '@shared/api';
import type { AssistSetup } from '@shared/assist';
import {
  DEFAULT_BROWSER,
  DEFAULT_CODE_REVIEW,
  DEFAULT_DOCS,
  DEFAULT_LOOP_SETTINGS,
  DEFAULT_MEMORY,
  DEFAULT_MODELS,
  DEFAULT_TAG_RULES,
  DEFAULT_WORKFLOW,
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
import { Hint } from '../components/hint';
import { MarkdownEditor } from '../components/markdown-editor';
import { applySetup, QuickSetupCard, SetupSummary } from '../components/quick-setup';
import { ScreenHeader } from '../components/shell';
import { Banner, Button, Input } from '../components/ui';
import { call, errorText } from '../lib/api';
import { shortPath } from '../lib/format';
import { useAction } from '../lib/queries';

const STEPS = ['Папка', 'Идея', 'Репозитории', 'Агент', 'Промпты'] as const;

function configFor(inspection: FolderInspection): ProjectConfig {
  const name = inspection.path.split('/').at(-1) ?? 'Проект';
  return {
    version: 1,
    name,
    idea: '',
    goals: '',
    workDir: inspection.repos[0]?.path ?? '.',
    repos: inspection.repos.map(repo => ({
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
    workflow: DEFAULT_WORKFLOW,
    browser: DEFAULT_BROWSER,
    docs: DEFAULT_DOCS,
    focus: [...TASK_FOCUS_KINDS],
    variables: {},
    loop: DEFAULT_LOOP_SETTINGS,
    agent: {
      provider: 'claude',
      custom: null,
      fallbacks: [],
      env: {
        CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
        CLAUDE_CODE_SUBAGENT_MODEL: 'sonnet',
      },
      extraArgs: [],
    },
  };
}

export function NewProjectScreen() {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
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
    meta: { agent: string; costUsd: number | null };
  } | null>(null);
  const attach = useAction('projects.attach');

  useEffect(() => {
    void call('projects.defaultPrompts', null).then(defaults => {
      setPrompt(defaults.prompt);
      setFixPrompt(defaults.fixPrompt);
      setBacklog(defaults.backlog);
    });
  }, []);

  const inspect = async (folder: string): Promise<void> => {
    setPath(folder);
    setInspectError(null);
    try {
      const result = await call('projects.inspectFolder', { path: folder });
      setInspection(result);
      if (result.repos.length > 0 && !result.hasLoopConfig) setConfig(configFor(result));
    } catch (error) {
      setInspection(null);
      setInspectError(errorText(error));
    }
  };

  const pick = async (): Promise<void> => {
    const folder = await call('app.pickFolder', {
      title: 'Корневая папка проекта',
    });
    if (folder) await inspect(folder);
  };

  const patch = (change: (current: ProjectConfig) => ProjectConfig): void =>
    setConfig(current => (current ? change(current) : current));
  const canNext =
    step === 0
      ? config !== null
      : step === 1
        ? (config?.name.trim().length ?? 0) > 0
        : step === 2
          ? (config?.repos.length ?? 0) > 0
          : true;

  const submit = (): void => {
    if (!config || !inspection) return;
    create.mutate(
      { rootDir: inspection.path, config, prompt, fixPrompt, backlog },
      {
        onSuccess: project =>
          void navigate({
            to: '/projects/$projectId',
            params: { projectId: project.id },
          }),
      },
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ScreenHeader
        title="Новый проект"
        subtitle="Папка, идея, репозитории с проверками, модели и промпты"
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[920px] flex-col gap-8 px-8 py-7">
          <ol className="flex items-center gap-2" aria-label="Шаги">
            {STEPS.map((title, index) => (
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
                  {title}
                </button>
                {index < STEPS.length - 1 ? (
                  <span className="h-px w-6 bg-line-strong" aria-hidden />
                ) : null}
              </li>
            ))}
          </ol>

          {assisted && step > 0 ? (
            <SetupSummary setup={assisted.setup} meta={assisted.meta} />
          ) : null}

          {step === 0 ? (
            <section className="flex flex-col gap-5">
              <div>
                <h2 className="text-[16px] font-semibold">Где живёт проект</h2>
                <p className="mt-1 max-w-[66ch] text-[13.5px] leading-relaxed text-text-2">
                  Корень — git репозиторий или папка, в которой лежат несколько репозиториев
                  проекта. Файлы цикла появятся в нём в папке .autopilot и не попадут в git.
                </p>
              </div>
              <Hint id="setup.folder" title="С чего начать">
                <p>
                  Выбери папку проекта. Если в ней несколько репозиториев, например сервер и клиент,
                  выбери их общую родительскую папку: агент будет работать во всех сразу.
                </p>
                <p>
                  Код проекта не меняется, пока ты не запустишь цикл. Каждый запуск работает в
                  отдельной ветке, поэтому main остаётся нетронутым.
                </p>
              </Hint>
              <div className="flex gap-2">
                <Input
                  value={path}
                  onChange={event => setPath(event.target.value)}
                  placeholder="/Users/me/dev/project"
                  className="font-mono text-[13px]"
                  aria-label="Путь к папке"
                  onKeyDown={event => {
                    if (event.key === 'Enter' && path.trim()) void inspect(path.trim());
                  }}
                />
                <Button
                  onClick={() => path.trim() && void inspect(path.trim())}
                  disabled={!path.trim()}>
                  Проверить
                </Button>
                <Button variant="primary" icon={FolderOpen} onClick={() => void pick()}>
                  Выбрать папку
                </Button>
              </div>
              {inspectError ? (
                <Banner tone="fail" title="Папка не читается">
                  {inspectError}
                </Banner>
              ) : null}
              {inspection && !inspection.exists ? (
                <Banner tone="fail" title="Такой папки нет">
                  {inspection.path}
                </Banner>
              ) : null}
              {inspection?.hasLoopConfig ? (
                <Banner
                  tone="info"
                  title="В папке уже есть настроенный цикл"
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
                      Подключить
                    </Button>
                  }>
                  Найден .autopilot/config.json: проект можно подключить как есть.
                  {attach.error ? (
                    <span className="mt-1 block text-fail">{errorText(attach.error)}</span>
                  ) : null}
                </Banner>
              ) : null}
              {inspection?.exists && !inspection.hasLoopConfig ? (
                inspection.repos.length === 0 ? (
                  <Banner tone="warn" title="Git репозиториев не найдено">
                    Ни сама папка, ни папки на уровень ниже не являются git репозиториями. Выполни
                    git init или выбери другую папку.
                  </Banner>
                ) : (
                  <div className="rounded-lg border border-line bg-raised shadow-card">
                    <p className="border-b border-line px-4 py-2.5 text-[13px] text-text-2">
                      Найдено в{' '}
                      <span className="font-mono text-text">{shortPath(inspection.path)}</span>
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
                            {repo.suggestedKind === 'lib' ? 'библиотека' : 'приложение'} ·{' '}
                            {repo.suggestedChecks.length} пров.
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
                    <SetupSummary setup={assisted.setup} meta={assisted.meta} />
                    <div className="flex flex-wrap gap-2">
                      <Button variant="primary" busy={create.isPending} onClick={submit}>
                        Создать проект
                      </Button>
                      <Button onClick={() => setStep(1)}>Посмотреть и поправить по шагам</Button>
                      <Button variant="ghost" onClick={() => setAssisted(null)}>
                        Настроить заново
                      </Button>
                    </div>
                    {create.error ? (
                      <p className="text-[13px] text-fail">{errorText(create.error)}</p>
                    ) : null}
                  </>
                ) : (
                  <QuickSetupCard
                    rootDir={inspection.path}
                    config={config}
                    onDone={(setup, meta) => {
                      setConfig(current => (current ? applySetup(current, setup) : current));
                      if (setup.backlog.trim()) setBacklog(`${setup.backlog.trim()}\n`);
                      setAssisted({ setup, meta });
                    }}
                  />
                )
              ) : null}
            </section>
          ) : null}

          {step === 1 && config ? (
            <section className="flex flex-col gap-4">
              <h2 className="text-[16px] font-semibold">Что строим</h2>
              <Hint id="setup.idea" title="Идея и цели — компас агента">
                <p>
                  Идея: что это за продукт и для кого, в паре абзацев. Цели: куда двигаться сейчас,
                  по пункту на строку.
                </p>
                <p>
                  Когда задачи в бэклоге кончаются, агент придумывает новые по этим полям. Чем
                  конкретнее цели, тем точнее задачи. Поправить их можно в любой момент.
                </p>
              </Hint>
              <GeneralEditor config={config} patch={patch} rootDir={inspection?.path} />
            </section>
          ) : null}

          {step === 2 && config && inspection ? (
            <section className="flex flex-col gap-4">
              <div>
                <h2 className="text-[16px] font-semibold">Репозитории и проверки</h2>
                <p className="mt-1 max-w-[70ch] text-[13.5px] leading-relaxed text-text-2">
                  После каждой итерации цикл запускает проверки в репозиториях с новыми коммитами.
                  Красная проверка — короткая починка, затем откат. Проверки подобраны по скриптам и
                  конфигам, поправь их под проект.
                </p>
              </div>
              <Hint id="setup.repos" title="Проверки — главная страховка">
                <p>
                  Проверки решают, принять ли работу агента: сборка, типы, линтер, тесты. Красная
                  проверка — агент пробует починить, не вышло — итерация откатывается.
                </p>
                <p>
                  Мы подобрали проверки по скриптам проекта. Оставь те, что проходят на текущем
                  коде: если проверка уже красная, выбери вид «Планка ошибок» или «По изменённым
                  файлам», чтобы мерить только новые ошибки.
                </p>
              </Hint>
              <ReposEditor config={config} patch={patch} rootDir={inspection.path} />
            </section>
          ) : null}

          {step === 3 && config ? (
            <section className="flex flex-col gap-8">
              <div className="flex flex-col gap-3">
                <div>
                  <h2 className="text-[16px] font-semibold">Агент</h2>
                  <p className="mt-1 text-[13px] text-text-2">
                    Кто делает задачи. Цикл, проверки и откаты одинаковы для любого агента.
                  </p>
                </div>
                <Hint id="setup.agent" title="Какой агент выбрать">
                  <p>
                    Выбери CLI, который уже установлен и в котором ты вошёл в аккаунт. Claude Code
                    сообщает расход и умеет работать с браузером, Codex работает по подписке OpenAI,
                    OpenCode подключает любых провайдеров и бесплатные модели.
                  </p>
                </Hint>
                <AgentPicker config={config} patch={patch} />
                <Hint id="setup.fallbacks" title="Чтобы ночь не простаивала">
                  <p>
                    Подписка кончилась посреди ночи — цикл ждёт сброса. Добавь запасных агентов: при
                    лимите работа сразу продолжится следующим в очереди, с моделью того же профиля.
                  </p>
                  <p>
                    Порядок меняется стрелками, а «Сделать основным» меняет агентов местами вместе с
                    их моделями.
                  </p>
                </Hint>
              </div>
              <div className="flex flex-col gap-3">
                <h3 className="text-[15px] font-semibold">Модели</h3>
                <Hint id="setup.models" title="Профили экономят подписку">
                  <p>
                    Каждый вид работы идёт своей моделью: сильной — сложные задачи, попроще —
                    починка и планирование, самой дешёвой — пересказ отчёта.
                  </p>
                  <p>
                    Значения по умолчанию подходят большинству проектов. Поле модели свободное:
                    впиши любое имя, которое понимает CLI.
                  </p>
                </Hint>
                <ModelsEditor config={config} patch={patch} />
              </div>
              <div className="flex flex-col gap-3">
                <div>
                  <h3 className="text-[15px] font-semibold">Метки задач</h3>
                  <p className="mt-1 text-[13px] text-text-2">
                    Метка в начале задачи бэклога, например «- [ ] [ui] …», меняет профиль, модель у
                    любого агента очереди или включает браузер.
                  </p>
                </div>
                <Hint id="setup.tags" title="Метки — точечная настройка задач">
                  <p>
                    Напиши в бэклоге «- [ ] [ui] Поправить шапку», и задача получит то, что
                    назначено метке [ui]: другой профиль модели или браузер для проверки интерфейса.
                  </p>
                  <p>
                    Профиль метки действует на всю очередь агентов. Если какому-то агенту нужна своя
                    модель для метки, впиши её в строке этого агента, а пустое поле оставляет модель
                    профиля.
                  </p>
                </Hint>
                <TagRulesEditor config={config} patch={patch} />
              </div>
            </section>
          ) : null}

          {step === 4 ? (
            <section className="flex flex-col gap-6">
              <div>
                <h2 className="text-[16px] font-semibold">Промпты</h2>
                <p className="mt-1 max-w-[70ch] text-[13.5px] leading-relaxed text-text-2">
                  Шаблон уже описывает цикл целиком: бэклог, проверки, коммиты, планирование. Допиши
                  правила своего проекта. Подстановки вроде {'{{repos}}'} и {'{{checks}}'}{' '}
                  заполняются перед каждой сессией.
                </p>
              </div>
              <Hint id="setup.prompts" title="Почти готово">
                <p>
                  Шаблон промпта уже рабочий, его можно не трогать. Допиши в конец правила своего
                  проекта: стиль кода, запреты, куда не лезть.
                </p>
                <p>
                  Бэклог можно оставить пустым: на первом запуске агент сам составит задачи по идее
                  и целям. После создания проекта нажми «Запустить цикл».
                </p>
              </Hint>
              <div className="flex flex-col gap-2">
                <h3 className="text-[14px] font-semibold">Промпт задачи</h3>
                <MarkdownEditor
                  value={prompt}
                  onChange={setPrompt}
                  label="Промпт задачи"
                  minHeight="360px"
                />
              </div>
              <div className="flex flex-col gap-2">
                <h3 className="text-[14px] font-semibold">Промпт починки</h3>
                <MarkdownEditor
                  value={fixPrompt}
                  onChange={setFixPrompt}
                  label="Промпт починки"
                  minHeight="200px"
                />
              </div>
              <div className="flex flex-col gap-2">
                <h3 className="text-[14px] font-semibold">Первые задачи</h3>
                <p className="text-[13px] text-text-2">
                  Можно оставить пустым: при первом запуске агент сам спланирует задачи по идее и
                  целям.
                </p>
                <MarkdownEditor
                  value={backlog}
                  onChange={setBacklog}
                  label="Бэклог"
                  minHeight="140px"
                />
              </div>
              {create.error ? (
                <Banner tone="fail" title="Проект не создан">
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
              Назад
            </Button>
            {step < STEPS.length - 1 ? (
              <Button
                variant="primary"
                disabled={!canNext}
                onClick={() => setStep(value => value + 1)}>
                Дальше
              </Button>
            ) : (
              <Button variant="primary" busy={create.isPending} onClick={submit}>
                Создать проект
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
