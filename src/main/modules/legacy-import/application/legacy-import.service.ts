import { dirname, join, relative, resolve } from 'node:path';

import type { LegacyImportPreview } from '@shared/api';
import type { IterationRecord, LoopFileKey } from '@shared/loop';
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
import type { Check, ProjectConfig, RepoConfig } from '@shared/project-config';

import { DomainError } from '../../../shared/domain-error';
import type { BacklogMarkdownPolicy, BacklogService } from '../../backlog';
import type { IterationRepositoryPort } from '../../iteration';
import type { FolderInspectorPort, LoopFilesPort, Project, ProjectService } from '../../project';
import type { LegacyJournalParser } from '../domain/legacy-journal.parser';
import type { LegacyScript, LegacyScriptParser } from '../domain/legacy-script.parser';

import type { LegacySource, LegacySourcePort } from './ports/legacy-source.port';

// Файлы старого цикла, которые переезжают как есть; бэклог с историей переносится в базу
const COPIED_FILES: [string, LoopFileKey][] = [
  ['decisions.md', 'decisions'],
  ['analysis.md', 'analysis'],
  ['failures.md', 'failures'],
];

const DEFAULT_BUILD = 'npm run -s build';

// Перенос старого bash цикла в приложение: настройки из loop.bash и model.conf, файлы цикла и история итераций.
// Исходная папка только читается, работающий скрипт не трогается
export class LegacyImportService {
  public constructor(
    private readonly source: LegacySourcePort,
    private readonly scriptParser: LegacyScriptParser,
    private readonly journalParser: LegacyJournalParser,
    private readonly inspector: FolderInspectorPort,
    private readonly projects: ProjectService,
    private readonly files: LoopFilesPort,
    private readonly iterations: IterationRepositoryPort,
    private readonly backlog: BacklogService,
    private readonly markdown: BacklogMarkdownPolicy,
  ) {}

  public async preview(sourceDirInput: string, rootDirInput: string): Promise<LegacyImportPreview> {
    const sourceDir = resolve(sourceDirInput);
    const rootDir = resolve(rootDirInput);
    const legacy = await this.source.read(sourceDir);
    const warnings = [
      'Проверки репозиториев выведены по их структуре (tsconfig, eslint, скрипты): сверь их в настройках',
    ];
    if (!legacy.texts['prompt.md'])
      warnings.push('prompt.md не найден: промпт придётся написать заново');
    const files: Partial<Record<LoopFileKey, string>> = {
      prompt: this.relocate(legacy.texts['prompt.md'] ?? ''),
      fixPrompt: this.relocate(legacy.texts['fix-prompt.md'] ?? ''),
    };
    for (const [name, key] of COPIED_FILES) files[key] = legacy.texts[name] ?? '';
    const backlog = this.markdown.drafts(legacy.texts['backlog.md'] ?? '');
    return {
      sourceDir,
      rootDir,
      config: await this.buildConfig(legacy, rootDir),
      files,
      tasks: {
        open: backlog.open.length,
        done: backlog.done.length + this.markdown.drafts(legacy.texts['done.md'] ?? '').done.length,
        blocked:
          backlog.blocked.length +
          this.markdown.drafts(legacy.texts['blocked.md'] ?? '').blocked.length,
      },
      iterations: this.history(legacy, '').length,
      warnings,
    };
  }

  public async import(sourceDir: string, rootDir: string): Promise<Project> {
    const preview = await this.preview(sourceDir, rootDir);
    // История разбирается до создания проекта: ошибка разбора не оставит полупустой проект
    const legacy = await this.source.read(preview.sourceDir);
    const history = this.history(legacy, '');
    const project = await this.projects.create({
      rootDir: preview.rootDir,
      config: preview.config,
      prompt: preview.files.prompt ?? '',
      fixPrompt: preview.files.fixPrompt ?? '',
      backlog: '',
    });
    try {
      for (const [, key] of COPIED_FILES) {
        const content = preview.files[key];
        if (content) await this.files.write(project, key, content);
      }
      await this.backlog.importFiles(
        project.id,
        {
          backlog: legacy.texts['backlog.md'] ?? '',
          done: legacy.texts['done.md'] ?? '',
          blocked: legacy.texts['blocked.md'] ?? '',
        },
        new Date().toISOString(),
      );
      await this.iterations.saveMany(history.map(record => ({ ...record, projectId: project.id })));
    } catch (error) {
      // Проект без истории не регистрируется; папка .autopilot остаётся, её можно подключить или удалить
      await this.projects.remove(project.id, false);
      throw error;
    }
    return project;
  }

  // Пути к файлам цикла в промптах становятся подстановкой {{loopDir}}
  private relocate(prompt: string): string {
    return prompt.replaceAll('ai-loop/', '{{loopDir}}/');
  }

  private history(legacy: LegacySource, projectId: string): IterationRecord[] {
    const dates = new Map(
      legacy.iterationLogs.map(entry => [entry.number, new Date(entry.mtimeMs)]),
    );
    return this.journalParser.parse(legacy.texts['logs/loop.log'] ?? '', dates, projectId);
  }

  private async buildConfig(legacy: LegacySource, rootDir: string): Promise<ProjectConfig> {
    const script = this.scriptParser.parse(legacy.texts['loop.bash'] ?? '');
    const models = this.scriptParser.parseModels(legacy.texts['model.conf'] ?? '');
    // В старом скрипте рабочая папка — родитель папки цикла, а репозитории лежат рядом с ней
    const workDir = dirname(legacy.dir);
    const task = models.task ?? DEFAULT_MODELS.task;
    return {
      version: 1,
      name: rootDir.split('/').at(-1) ?? 'Проект',
      idea: '',
      goals: '',
      workDir: relative(rootDir, workDir) || '.',
      repos: await Promise.all(
        script.repos.map(name => this.repoConfig(name, script, dirname(workDir), rootDir)),
      ),
      models: {
        task,
        simple: models.simple ?? DEFAULT_MODELS.simple,
        hard: task,
        plan: models.plan ?? DEFAULT_MODELS.plan,
        // Старый цикл чинил проверку той же моделью, что и задачу
        fix: task,
        summary: DEFAULT_MODELS.summary,
      },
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
      loop: {
        ...DEFAULT_LOOP_SETTINGS,
        iterationTimeoutMin: script.timeoutMin ?? DEFAULT_LOOP_SETTINGS.iterationTimeoutMin,
        maxConsecutiveFails: script.maxFails ?? DEFAULT_LOOP_SETTINGS.maxConsecutiveFails,
        fixAttempts: script.fixAttempts ?? DEFAULT_LOOP_SETTINGS.fixAttempts,
        branchPrefix: script.branchPrefix ?? DEFAULT_LOOP_SETTINGS.branchPrefix,
        autoCompactTokens: script.compactTokens ?? DEFAULT_LOOP_SETTINGS.autoCompactTokens,
      },
      // Старый цикл работал только с Claude Code
      agent: {
        provider: 'claude',
        custom: null,
        fallbacks: [],
        env: script.env,
        extraArgs: [],
      },
    };
  }

  private async repoConfig(
    name: string,
    script: LegacyScript,
    scriptRoot: string,
    rootDir: string,
  ): Promise<RepoConfig> {
    const dir = join(scriptRoot, name);
    const path = relative(rootDir, dir) || '.';
    if (path.startsWith('..'))
      throw new DomainError('legacy-outside', `Репозиторий ${name} лежит вне выбранного корня`);
    const detected = await this.inspector.inspectRepo(rootDir, dir);
    if (!script.libs.has(name))
      return { name, path, kind: 'app', checks: detected.suggestedChecks };
    return {
      name,
      path,
      kind: 'lib',
      checks: this.withBuildCheck(detected.suggestedChecks),
      rebuildCommand: detected.suggestedRebuild ?? DEFAULT_BUILD,
    };
  }

  // Старый цикл проверял библиотеку сборкой после typecheck: потребители видят её через dist
  private withBuildCheck(checks: Check[]): Check[] {
    if (checks.some(check => check.name === 'build')) return checks;
    const lintIndex = checks.findIndex(check => check.name === 'eslint');
    const at = lintIndex === -1 ? checks.length : lintIndex;
    return [
      ...checks.slice(0, at),
      { kind: 'command', name: 'build', command: DEFAULT_BUILD },
      ...checks.slice(at),
    ];
  }
}
