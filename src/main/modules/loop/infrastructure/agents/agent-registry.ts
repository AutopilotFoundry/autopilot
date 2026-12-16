import { basename } from 'node:path';

import type { AgentSetup, ProjectConfig } from '@shared/project-config';

import type { ProcessRunner } from '../../../../platform/process/process-runner';
import { DomainError } from '../../../../shared/domain-error';
import { t } from '../../../../shared/i18n';
import type { SettingsRepository } from '../../../settings';
import type { AgentRegistryPort, AgentRunnerPort } from '../../application/ports/agent-runner.port';

import { ClaudeRunner } from './claude/claude.runner';
import { CodexRunner } from './codex/codex.runner';
import { CustomRunner } from './custom/custom.runner';
import { OpenCodeRunner } from './opencode/opencode.runner';

// Агенты приложения: встроенные берут путь к CLI из настроек, свой — из конфигурации проекта
export class AgentRegistry implements AgentRegistryPort {
  public readonly claude: ClaudeRunner;
  public readonly codex: CodexRunner;
  public readonly opencode: OpenCodeRunner;

  public constructor(
    private readonly processes: ProcessRunner,
    private readonly settings: SettingsRepository,
  ) {
    this.claude = new ClaudeRunner(processes, () => settings.get().agentPaths.claude);
    this.codex = new CodexRunner(processes, () => settings.get().agentPaths.codex);
    this.opencode = new OpenCodeRunner(processes, () => settings.get().agentPaths.opencode);
  }

  public runnerFor(agent: Pick<AgentSetup, 'provider' | 'custom'>): AgentRunnerPort {
    switch (agent.provider) {
      case 'claude':
        return this.claude;
      case 'codex':
        return this.codex;
      case 'opencode':
        return this.opencode;
      case 'custom':
        if (!agent.custom)
          throw new DomainError('agent-custom-missing', t('errors:agentCustomMissing'));
        return new CustomRunner(this.processes, agent.custom);
    }
  }

  // Запускается ли команда своего агента: для библиотеки в настройках и полей проекта, до запуска цикла
  public probe(command: string): Promise<string | null> {
    return new CustomRunner(this.processes, {
      name: null,
      command,
      args: [],
      limitPattern: '',
      limitExitCodes: [],
    }).version();
  }

  public binaryName(agent: ProjectConfig['agent']): string {
    const paths = this.settings.get().agentPaths;
    switch (agent.provider) {
      case 'claude':
        return basename(paths.claude);
      case 'codex':
        return basename(paths.codex);
      case 'opencode':
        return basename(paths.opencode);
      case 'custom':
        return agent.custom ? basename(agent.custom.command) : '';
    }
  }
}
