import { agentChain } from '@shared/project-config';
import type { ModelProfileKey, ProjectConfig } from '@shared/project-config';

import { DomainError } from '../../../shared/domain-error';
import type { LimitPolicy } from '../domain/polices/limit.policy';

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
    request: { prompt: string; cwd: string },
  ): Promise<AgentCompletion> {
    const failures: string[] = [];
    for (const setup of agentChain(config)) {
      const runner = this.agents.runnerFor(setup);
      const { model, effort } = setup.models[profile];
      try {
        const result = await runner.complete({ ...request, model, effort });
        const limit = this.limits.detect(result.text);
        if (limit !== null) failures.push(`${runner.label}: лимит подписки, ${limit}`);
        else if (!result.text.trim())
          failures.push(`${runner.label}: пустой ответ модели ${model}`);
        else return { ...result, agent: runner.label, model };
      } catch (error) {
        failures.push(`${runner.label}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    throw new DomainError(
      'agent-completion-failed',
      `Ни один агент очереди не ответил. ${failures.join('; ')}`,
    );
  }
}
