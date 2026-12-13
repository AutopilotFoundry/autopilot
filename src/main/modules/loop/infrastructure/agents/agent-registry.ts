import { basename } from 'node:path';

import type { ProjectConfig } from '@shared/project-config';

import type { ProcessRunner } from '../../../../platform/process/process-runner';
import { DomainError } from '../../../../shared/domain-error';
import type { SettingsRepository } from '../../../settings';
import type { AgentRegistryPort, AgentRunnerPort } from '../../application/ports/agent-runner.port';
import { ClaudeRunner } from './claude/claude.runner';
import { CodexRunner } from './codex/codex.runner';
import { CustomRunner } from './custom/custom.runner';

// Агенты приложения: встроенные берут путь к CLI из настроек, свой — из конфигурации проекта
export class AgentRegistry implements AgentRegistryPort {
  public readonly claude: ClaudeRunner;
  public readonly codex: CodexRunner;

  public constructor(
    private readonly processes: ProcessRunner,
    private readonly settings: SettingsRepository,
  ) {
    this.claude = new ClaudeRunner(processes, () => settings.get().agentPaths.claude);
    this.codex = new CodexRunner(processes, () => settings.get().agentPaths.codex);
  }

  public runnerFor(agent: ProjectConfig['agent']): AgentRunnerPort {
    switch (agent.provider) {
      case 'claude':
        return this.claude;
      case 'codex':
        return this.codex;
      case 'custom':
        if (!agent.custom) throw new DomainError('agent-custom-missing', 'Для своего агента не указана команда');
        return new CustomRunner(this.processes, agent.custom);
    }
  }

  public builtIn(provider: 'claude' | 'codex'): AgentRunnerPort {
    return provider === 'claude' ? this.claude : this.codex;
  }

  public binaryName(agent: ProjectConfig['agent']): string {
    const paths = this.settings.get().agentPaths;
    switch (agent.provider) {
      case 'claude':
        return basename(paths.claude);
      case 'codex':
        return basename(paths.codex);
      case 'custom':
        return agent.custom ? basename(agent.custom.command) : '';
    }
  }
}
