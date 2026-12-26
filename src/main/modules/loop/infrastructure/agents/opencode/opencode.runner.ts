import type { ProcessRunner } from '../../../../../platform/process/process-runner';
import { t } from '../../../../../shared/i18n';
import type {
  AgentRunnerPort,
  AgentSessionRequest,
  AgentSessionResult,
  CompletionRequest,
  CompletionResult,
} from '../../../application/ports/agent-runner.port';
import { runCliSession } from '../cli-session';

import { OpenCodeStreamParser } from './opencode-stream.parser';

// OpenCode CLI: `opencode run --format json`, промпт на stdin. Модель — `провайдер/модель`, уровень рассуждений
// задаётся вариантом в её имени (`провайдер/модель#high`): варианты у каждой модели свои, поэтому усилие цикла
// в вариант не переводится. Разрешения подтверждаются сами (--auto) — цикл сам проверяет и откатывает работу;
// сессия только для чтения идёт встроенным агентом plan, который файлы не правит
export class OpenCodeRunner implements AgentRunnerPort {
  public readonly label = 'OpenCode';
  public readonly nativeSubagents = false;
  // OpenCode 2 не принимает MCP сервер на одну сессию (ни флагом, ни переменной): только файлом в проекте
  public readonly browser = false;

  public constructor(
    private readonly processes: ProcessRunner,
    private readonly binary: () => string,
  ) {}

  public run(request: AgentSessionRequest): Promise<AgentSessionResult> {
    const args = [
      'run',
      '--format',
      'json',
      '--model',
      request.model,
      ...(request.readOnly ? ['--agent', 'plan'] : ['--auto']),
      ...(request.resumeSessionId ? ['--session', request.resumeSessionId] : []),
      '--archived',
      ...request.extraArgs,
    ];
    return runCliSession(
      this.processes,
      {
        binary: this.binary(),
        args,
        input: request.prompt,
        parser: emit => new OpenCodeStreamParser(emit, request.model),
      },
      request,
    );
  }

  public async probe(model: string, cwd: string, env?: Record<string, string>): Promise<string> {
    const result = await this.processes.run(
      this.binary(),
      ['run', '--model', model, '--agent', 'plan', '--archived'],
      { cwd, ...(env ? { env } : {}), input: t('agent:probe'), timeoutMs: 120_000 },
    );
    return result.output;
  }

  // Агент plan не правит файлы; ответ — текст последнего сообщения из потока, без хода работы
  public async complete(request: CompletionRequest): Promise<CompletionResult> {
    const parser = new OpenCodeStreamParser(() => undefined, request.model);
    const result = await this.processes.run(
      this.binary(),
      ['run', '--format', 'json', '--model', request.model, '--agent', 'plan', '--archived'],
      {
        cwd: request.cwd,
        ...(request.env ? { env: request.env } : {}),
        input: request.prompt,
        timeoutMs: request.timeoutMs,
        onStdout: chunk => parser.push(chunk),
      },
    );
    parser.flush();
    if (result.timedOut)
      throw new Error(
        t('journal:agent.noAnswer', { agent: 'OpenCode', seconds: request.timeoutMs / 1000 }),
      );
    if (result.code !== 0 || !parser.answer)
      return { text: [...parser.errors, result.output].join('\n').trim(), costUsd: null };
    return { text: parser.answer, costUsd: parser.usage.costUsd };
  }

  public async version(): Promise<string | null> {
    const result = await this.processes.run(this.binary(), ['--version'], {
      cwd: process.cwd(),
      timeoutMs: 15_000,
    });
    return result.code === 0 ? result.output.trim() : null;
  }

  // Модели, которые CLI видит с подключёнными провайдерами: `opencode models`, по одной `провайдер/модель` в строке
  public async models(): Promise<string[]> {
    const result = await this.processes.run(this.binary(), ['models'], {
      cwd: process.cwd(),
      timeoutMs: 30_000,
    });
    if (result.code !== 0) return [];
    return result.output
      .split('\n')
      .map(line => line.trim())
      .filter(line => /^[\w.-]+\/\S+$/.test(line));
  }
}
