import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type {
  AssistAnswer,
  AssistChoice,
  AssistEnvironmentAnswer,
  AssistField,
  AssistMode,
  AssistSetupAnswer,
  AssistTarget,
} from '@shared/assist';
import { agentChain, agentKey, projectConfigSchema, withAccounts } from '@shared/project-config';
import type { WorkStyle } from '@shared/work-style';

import type { Clock } from '../../../shared/clock';
import { DomainError } from '../../../shared/domain-error';
import { t } from '../../../shared/i18n';
import { Project } from '../../project';
import type { ProjectService } from '../../project';
import type { AssistPolicy } from '../domain/assist.policy';

import type { ReadOnlyAgent, ReadOnlyAnswer, ReadOnlyWorkspace } from './read-only-agent';

const ASSIST_TIMEOUT_MS = 10 * 60_000;

export interface AssistServiceDeps {
  projects: ProjectService;
  reader: ReadOnlyAgent;
  policy: AssistPolicy;
  clock: Clock;
}

// Подсказки ИИ в формах настроек и мастера нового проекта: черновик поля или быстрая настройка целиком.
// Агент и модель выбирает человек в окне подтверждения; агент только читает папку проекта
export class AssistService {
  private readonly running = new Map<string, AbortController>();

  public constructor(private readonly deps: AssistServiceDeps) {}

  public async field(input: {
    requestId: string;
    target: AssistTarget;
    field: AssistField;
    current: string;
    wish: string;
    choice: AssistChoice;
  }): Promise<AssistAnswer> {
    const project = await this.resolve(input.target);
    const reply = await this.ask(input.requestId, project, input.choice, 'assist', repos =>
      this.deps.policy.fieldPrompt({
        field: input.field,
        config: project.config,
        repos,
        current: input.current,
        wish: input.wish,
      }),
    );
    return {
      text: this.deps.policy.cleanField(reply.answer),
      agent: reply.agent,
      costUsd: reply.costUsd,
    };
  }

  public async setup(input: {
    requestId: string;
    target: AssistTarget;
    wish: string;
    choice: AssistChoice;
    mode: AssistMode;
    style: WorkStyle;
  }): Promise<AssistSetupAnswer> {
    const project = await this.resolve(input.target);
    const reply = await this.ask(input.requestId, project, input.choice, 'setup', repos =>
      this.deps.policy.setupPrompt({
        config: project.config,
        repos,
        wish: input.wish,
        mode: input.mode,
        style: input.style,
      }),
    );
    const setup = this.deps.policy.parseSetup(reply.answer);
    if (setup === null) throw new DomainError('assist-unreadable', t('errors:assistUnreadable'));
    return { setup, agent: reply.agent, costUsd: reply.costUsd };
  }

  public async environment(input: {
    requestId: string;
    target: AssistTarget;
    wish: string;
    choice: AssistChoice;
  }): Promise<AssistEnvironmentAnswer> {
    const project = await this.resolve(input.target);
    const reply = await this.ask(input.requestId, project, input.choice, 'environment', repos =>
      this.deps.policy.environmentPrompt({ config: project.config, repos, wish: input.wish }),
    );
    const environment = this.deps.policy.parseEnvironment(reply.answer);
    if (environment === null)
      throw new DomainError('assist-unreadable', t('errors:assistUnreadable'));
    return { environment, agent: reply.agent, costUsd: reply.costUsd };
  }

  public cancel(requestId: string): void {
    this.running.get(requestId)?.abort();
  }

  private async ask(
    requestId: string,
    project: Project,
    choice: AssistChoice,
    prefix: string,
    prompt: (repos: { name: string; dir: string }[]) => string,
  ): Promise<ReadOnlyAnswer> {
    const setup = withAccounts(agentChain(project.config), project.config.agent.accounts).find(
      item => agentKey(item) === choice.agent,
    );
    if (!setup) throw new DomainError('assist-agent', t('errors:assistAgent'));
    const repos = project.config.repos.map(repo => ({
      name: repo.name,
      dir: project.repoDir(repo),
    }));
    const stop = new AbortController();
    this.running.set(requestId, stop);
    try {
      const reply = await this.deps.reader.ask(this.workspace(project, repos, prefix), {
        setup,
        model: choice.model,
        effort: choice.effort,
        prompt: prompt(repos),
        resumeSessionId: null,
        signal: stop.signal,
        timeoutMs: ASSIST_TIMEOUT_MS,
        onEvent: () => undefined,
      });
      if (reply.aborted) throw new DomainError('assist-stopped', t('errors:assistStopped'));
      if (reply.failure !== null) throw new DomainError('assist-failed', reply.failure);
      return reply;
    } finally {
      this.running.delete(requestId);
    }
  }

  // Подключённый проект — как есть; черновик мастера — проект без записи в базу, лог сессии во временной папке
  private async resolve(target: AssistTarget): Promise<Project> {
    if ('projectId' in target) return this.deps.projects.get(target.projectId);
    const config = projectConfigSchema.parse(target.config);
    return new Project('draft', target.rootDir, this.deps.clock.now().toISOString(), config, null);
  }

  private workspace(
    project: Project,
    repos: { name: string; dir: string }[],
    prefix: string,
  ): ReadOnlyWorkspace {
    const stamp = this.deps.clock.now().toISOString().replace(/[:.]/g, '-');
    const logs = project.id === 'draft' ? tmpdir() : project.logsDir;
    return {
      workDir: project.workDir,
      dirs: repos.map(repo => repo.dir),
      env: project.config.agent.env,
      logPath: join(logs, `autopilot-${prefix}-${stamp}.jsonl`),
    };
  }
}
