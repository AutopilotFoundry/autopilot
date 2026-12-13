import { z } from 'zod';

import type { SessionSubagent } from '@shared/project-config';

import type { ProcessRunner } from '../../../../../platform/process/process-runner';
import type {
  AgentRunnerPort,
  AgentSessionRequest,
  AgentSessionResult,
  CompletionRequest,
  CompletionResult,
} from '../../../application/ports/agent-runner.port';
import { runCliSession } from '../cli-session';

import { ClaudeStreamParser } from './claude-stream.parser';

// Claude Code: `claude -p` с потоком stream-json, промпт на stdin
export class ClaudeRunner implements AgentRunnerPort {
  public readonly label = 'Claude Code';
  public readonly nativeSubagents = true;

  public constructor(
    private readonly processes: ProcessRunner,
    // Путь к CLI берётся из настроек при каждом запуске: правка действует без перезапуска приложения
    private readonly binary: () => string,
  ) {}

  public run(request: AgentSessionRequest): Promise<AgentSessionResult> {
    // Без браузера сессия не получает MCP серверы и навыки: их описания удорожают каждый запрос
    const tools = request.chrome
      ? ['--chrome']
      : ['--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--disable-slash-commands'];
    const args = [
      '-p',
      '--model',
      request.model,
      '--effort',
      request.effort,
      '--output-format',
      'stream-json',
      '--verbose',
      '--dangerously-skip-permissions',
      ...(request.resumeSessionId ? ['--resume', request.resumeSessionId] : []),
      ...(request.maxBudgetUsd ? ['--max-budget-usd', String(request.maxBudgetUsd)] : []),
      ...tools,
      ...request.addDirs.flatMap(dir => ['--add-dir', dir]),
      ...(request.subagents.length > 0 ? ['--agents', agentsJson(request.subagents)] : []),
      ...(request.deniedPaths.length > 0 || request.deniedCommands.length > 0
        ? ['--disallowedTools', ...deniedRules(request.deniedPaths), ...request.deniedCommands]
        : []),
      ...request.extraArgs,
    ];
    return runCliSession(
      this.processes,
      {
        binary: this.binary(),
        args,
        input: request.prompt,
        parser: emit => new ClaudeStreamParser(emit),
      },
      request,
    );
  }

  public async probe(model: string, cwd: string): Promise<string> {
    const result = await this.processes.run(
      this.binary(),
      ['-p', '--model', model, '--effort', 'low'],
      {
        cwd,
        input: 'Ответь одним словом: ok',
        timeoutMs: 120_000,
      },
    );
    return result.output;
  }

  // Один ход без инструментов и MCP: ответ и стоимость из JSON итога
  public async complete(request: CompletionRequest): Promise<CompletionResult> {
    const args = [
      '-p',
      '--model',
      request.model,
      '--effort',
      request.effort,
      '--output-format',
      'json',
      // Пересказ стоит центы: потолок не даст ему стать дорогим
      '--max-budget-usd',
      String(SUMMARY_BUDGET_USD),
      '--tools',
      '',
      '--strict-mcp-config',
      '--mcp-config',
      '{"mcpServers":{}}',
      '--disable-slash-commands',
    ];
    const result = await this.processes.run(this.binary(), args, {
      cwd: request.cwd,
      input: request.prompt,
      timeoutMs: 180_000,
    });
    const parsed = completionSchema.safeParse(parseJson(result.output));
    if (!parsed.success) return { text: result.output.trim(), costUsd: null };
    return { text: parsed.data.result.trim(), costUsd: parsed.data.total_cost_usd ?? null };
  }

  public async version(): Promise<string | null> {
    const result = await this.processes.run(this.binary(), ['--version'], {
      cwd: process.cwd(),
      timeoutMs: 15_000,
    });
    return result.code === 0 ? result.output.trim() : null;
  }
}

const SUMMARY_BUDGET_USD = 0.25;

const completionSchema = z.object({ result: z.string(), total_cost_usd: z.number().optional() });

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// Правила запрета Claude: //абсолютный/путь — от корня файловой системы
function deniedRules(paths: { glob: string; read: boolean }[]): string[] {
  return paths.flatMap(path => {
    const target = `/${path.glob}`;
    return [
      `Edit(${target})`,
      `Write(${target})`,
      `NotebookEdit(${target})`,
      ...(path.read ? [`Read(${target})`] : []),
    ];
  });
}

// Субагенты в формате --agents: имя → описание, инструкция, инструменты и модель (inherit — модель сессии)
function agentsJson(subagents: SessionSubagent[]): string {
  return JSON.stringify(
    Object.fromEntries(
      subagents.map(subagent => [
        subagent.name,
        {
          description: subagent.description,
          prompt: subagent.prompt,
          ...(subagent.tools.length > 0 ? { tools: subagent.tools } : {}),
          model: subagent.model ?? 'inherit',
        },
      ]),
    ),
  );
}
