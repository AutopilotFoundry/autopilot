import type { AgentEvent } from '@shared/loop';
import type { CustomAgent } from '@shared/project-config';

import type { ProcessRunner } from '../../../../../platform/process/process-runner';
import { t } from '../../../../../shared/i18n';
import type {
  AgentRunnerPort,
  AgentSessionRequest,
  AgentSessionResult,
  CompletionRequest,
  CompletionResult,
} from '../../../application/ports/agent-runner.port';
import type { AgentOutputParser } from '../cli-session';
import { LineBuffer, runCliSession } from '../cli-session';

// Любой CLI агент: команда из конфигурации проекта, аргументы с подстановками {model}, {effort}, {cwd}.
// Промпт приходит на stdin, каждая строка stdout становится сообщением в ленте сессии
export class CustomRunner implements AgentRunnerPort {
  public readonly label: string;
  public readonly nativeSubagents = false;
  public readonly browser = false;

  public constructor(
    private readonly processes: ProcessRunner,
    private readonly agent: CustomAgent,
  ) {
    this.label = agent.name ?? agent.command;
  }

  public run(request: AgentSessionRequest): Promise<AgentSessionResult> {
    const args = [
      ...this.agent.args.map(arg =>
        this.substitute(arg, request.model, request.effort, request.cwd),
      ),
      ...request.extraArgs,
    ];
    return runCliSession(
      this.processes,
      {
        binary: this.agent.command,
        args,
        input: request.prompt,
        parser: emit => new PlainTextParser(emit),
      },
      request,
    );
  }

  public async probe(model: string, cwd: string, env?: Record<string, string>): Promise<string> {
    const args = this.agent.args.map(arg => this.substitute(arg, model, 'low', cwd));
    const result = await this.processes.run(this.agent.command, args, {
      cwd,
      ...(env ? { env } : {}),
      input: t('agent:probe'),
      timeoutMs: 120_000,
    });
    return result.output;
  }

  public async complete(request: CompletionRequest): Promise<CompletionResult> {
    const args = this.agent.args.map(arg =>
      this.substitute(arg, request.model, request.effort, request.cwd),
    );
    const result = await this.processes.run(this.agent.command, args, {
      cwd: request.cwd,
      ...(request.env ? { env: request.env } : {}),
      input: request.prompt,
      timeoutMs: request.timeoutMs,
    });
    if (result.timedOut)
      throw new Error(
        t('journal:agent.noAnswer', { agent: this.label, seconds: request.timeoutMs / 1000 }),
      );
    return { text: result.output.trim(), costUsd: null };
  }

  // Свой CLI может не знать --version: агент считается найденным, если команда запускается
  public async version(): Promise<string | null> {
    const result = await this.processes.run(this.agent.command, ['--version'], {
      cwd: process.cwd(),
      timeoutMs: 15_000,
    });
    return result.code === null ? null : result.output.trim().split('\n')[0] || this.agent.command;
  }

  private substitute(arg: string, model: string, effort: string, cwd: string): string {
    return arg.replaceAll('{model}', model).replaceAll('{effort}', effort).replaceAll('{cwd}', cwd);
  }
}

const TAIL_LINES = 20;

class PlainTextParser implements AgentOutputParser {
  public readonly usage = { costUsd: null, turns: null };
  // Произвольный вывод не сообщает итог: сессия кончается выходом процесса
  public readonly finished = false;
  public readonly sessionId = null;
  // Свой CLI не сообщает лимит событием и не отделяет ошибки: лимит ищется по последним строкам вывода и stderr
  public readonly limit = null;
  public readonly errors: string[] = [];
  // Ответ своего CLI — его вывод, отдельно итог он не сообщает
  public readonly answer = null;
  // Свой CLI токены не сообщает
  public readonly tokens = null;
  private readonly lines: LineBuffer;

  public constructor(emit: (event: AgentEvent) => void) {
    this.lines = new LineBuffer(line => {
      if (line.trim()) {
        this.errors.push(line.trim());
        if (this.errors.length > TAIL_LINES) this.errors.shift();
      }
      if (line.trim())
        emit({
          seq: 0,
          at: new Date().toISOString(),
          kind: 'text',
          text: line,
          tool: null,
          isError: false,
        });
    });
  }

  public push(chunk: string): void {
    this.lines.push(chunk);
  }

  public flush(): void {
    this.lines.flush();
  }
}
