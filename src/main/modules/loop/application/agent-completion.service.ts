import { agentChain, withAccounts } from '@shared/project-config';
import type { ModelProfileKey, ProjectConfig } from '@shared/project-config';

import { DomainError } from '../../../shared/domain-error';
import { t } from '../../../shared/i18n';
import { accountEnv } from '../domain/polices/account.policy';
import type { LimitPolicy } from '../domain/polices/limit.policy';

import { COMPLETION_BUDGET_USD, COMPLETION_TIMEOUT_MS } from './ports/agent-runner.port';
import type { AgentRegistryPort, CompletionResult } from './ports/agent-runner.port';

export interface AgentCompletion extends CompletionResult {
  // Агент и модель, которые ответили: при лимите основного это запасной из очереди
  agent: string;
  model: string;
}

// Короткий ответ без инструментов (пересказ отчёта, проверка бэклога, сжатие памяти) по очереди агентов проекта:
// лимит или сбой агента передаёт запрос следующему с моделью того же профиля
export class AgentCompletionService {
  public constructor(
    private readonly agents: AgentRegistryPort,
    private readonly limits: LimitPolicy,
  ) {}

  public async complete(
    config: ProjectConfig,
    profile: ModelProfileKey,
    request: {
      prompt: string;
      cwd: string;
      timeoutMs?: number;
      maxBudgetUsd?: number;
      images?: string[];
    },
  ): Promise<AgentCompletion> {
    const failures: string[] = [];
    for (const setup of withAccounts(agentChain(config), config.agent.accounts)) {
      const runner = this.agents.runnerFor(setup);
      const { model, effort } = setup.models[profile];
      try {
        const result = await runner.complete({
          prompt: request.prompt,
          cwd: request.cwd,
          timeoutMs: request.timeoutMs ?? COMPLETION_TIMEOUT_MS,
          maxBudgetUsd: request.maxBudgetUsd ?? COMPLETION_BUDGET_USD,
          images: request.images,
          env: { ...config.agent.env, ...accountEnv(setup) },
          model,
          effort,
        });
        const limit = this.limits.detect(result.text);
        if (limit !== null)
          failures.push(t('journal:completion.limit', { agent: runner.label, limit }));
        else if (!result.text.trim())
          failures.push(t('journal:completion.empty', { agent: runner.label, model }));
        else return { ...result, agent: runner.label, model };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const limit = this.limits.detect(message);
        failures.push(
          limit === null
            ? t('journal:completion.failed', { agent: runner.label, message })
            : t('journal:completion.limit', { agent: runner.label, limit }),
        );
      }
    }
    throw new DomainError(
      'agent-completion-failed',
      t('errors:agentCompletionFailed', { failures: failures.join('; ') }),
    );
  }
}
