import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ProcessRunner } from '../../../../../platform/process/process-runner';
import { t } from '../../../../../shared/i18n';
import type {
  AgentRunnerPort,
  AgentSessionRequest,
  AgentSessionResult,
  CompletionRequest,
  CompletionResult,
} from '../../../application/ports/agent-runner.port';
import { BROWSER_MCP_ARGS, BROWSER_MCP_COMMAND, BROWSER_MCP_NAME } from '../browser-mcp';
import { runCliSession } from '../cli-session';

import { CodexStreamParser } from './codex-stream.parser';

// Усилие цикла в терминах Codex: у него нет уровня выше high
const REASONING_EFFORT: Record<string, string> = {
  low: 'low',
  medium: 'medium',
  high: 'high',
  xhigh: 'high',
  max: 'high',
};

// OpenAI Codex CLI: `codex exec --json`, промпт на stdin (аргумент «-»), без песочницы и подтверждений —
// цикл сам проверяет и откатывает работу
export class CodexRunner implements AgentRunnerPort {
  public readonly label = 'Codex';
  public readonly nativeSubagents = false;
  public readonly browser = true;

  public constructor(
    private readonly processes: ProcessRunner,
    private readonly binary: () => string,
  ) {}

  public run(request: AgentSessionRequest): Promise<AgentSessionResult> {
    // Продолжение потока принимает не все флаги exec: папка — рабочая папка процесса, песочница — настройкой
    const resume = request.resumeSessionId;
    const args = [
      'exec',
      ...(resume ? ['resume', resume] : []),
      '--json',
      '--model',
      request.model,
      '-c',
      `model_reasoning_effort="${REASONING_EFFORT[request.effort] ?? 'medium'}"`,
      ...(request.readOnly
        ? resume
          ? ['-c', 'sandbox_mode="read-only"']
          : ['--sandbox', 'read-only']
        : ['--dangerously-bypass-approvals-and-sandbox']),
      '--skip-git-repo-check',
      ...(resume
        ? []
        : ['--cd', request.cwd, ...request.addDirs.flatMap(dir => ['--add-dir', dir])]),
      // Задаче с браузером — браузер через MCP, значения в синтаксисе TOML
      ...(request.chrome
        ? [
            '-c',
            `mcp_servers.${BROWSER_MCP_NAME}.command=${JSON.stringify(BROWSER_MCP_COMMAND)}`,
            '-c',
            `mcp_servers.${BROWSER_MCP_NAME}.args=${JSON.stringify(BROWSER_MCP_ARGS)}`,
          ]
        : []),
      ...request.extraArgs,
      '-',
    ];
    return runCliSession(
      this.processes,
      {
        binary: this.binary(),
        args,
        input: request.prompt,
        parser: emit => new CodexStreamParser(emit, request.model),
      },
      request,
    );
  }

  public async probe(model: string, cwd: string, env?: Record<string, string>): Promise<string> {
    const result = await this.processes.run(
      this.binary(),
      ['exec', '--model', model, '--skip-git-repo-check', '-'],
      {
        cwd,
        ...(env ? { env } : {}),
        input: t('agent:probe'),
        timeoutMs: 120_000,
      },
    );
    return result.output;
  }

  // Только чтение и без подтверждений: агент отвечает текстом, последний ответ — в stdout
  public async complete(request: CompletionRequest): Promise<CompletionResult> {
    const dir = await mkdtemp(join(tmpdir(), 'autopilot-codex-'));
    const answerPath = join(dir, 'answer.md');
    const args = [
      'exec',
      '--model',
      request.model,
      '-c',
      `model_reasoning_effort="${REASONING_EFFORT[request.effort] ?? 'low'}"`,
      '--sandbox',
      'read-only',
      '--skip-git-repo-check',
      '--output-last-message',
      answerPath,
      ...(request.images ?? []).flatMap(image => ['--image', image]),
      '-',
    ];
    try {
      const result = await this.processes.run(this.binary(), args, {
        cwd: request.cwd,
        ...(request.env ? { env: request.env } : {}),
        input: request.prompt,
        timeoutMs: request.timeoutMs,
      });
      if (result.timedOut)
        throw new Error(
          t('journal:agent.noAnswer', { agent: 'Codex', seconds: request.timeoutMs / 1000 }),
        );
      // Ответ — только последнее сообщение модели; общий вывод с ходом работы и stderr — для разбора ошибки и лимита
      const answer = await readFile(answerPath, 'utf8').catch(() => '');
      if (result.code !== 0 || !answer.trim()) return { text: result.output.trim(), costUsd: null };
      return { text: answer.trim(), costUsd: null };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  public async version(): Promise<string | null> {
    const result = await this.processes.run(this.binary(), ['--version'], {
      cwd: process.cwd(),
      timeoutMs: 15_000,
    });
    return result.code === 0 ? result.output.trim() : null;
  }
}
