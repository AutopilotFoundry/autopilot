import { z } from 'zod';

import type { SessionSubagent } from '@shared/project-config';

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

import { ClaudeStreamParser } from './claude-stream.parser';

// Сессия только для чтения: без правки файлов и без команд, которые меняют репозиторий
const READ_ONLY_DENIED = [
  'Edit',
  'Write',
  'NotebookEdit',
  'Bash(git commit:*)',
  'Bash(git push:*)',
  'Bash(git reset:*)',
  'Bash(git checkout:*)',
  'Bash(rm:*)',
  'Bash(mv:*)',
];

// Claude Code: `claude -p` с потоком stream-json, промпт на stdin
const NO_ATTRIBUTION = JSON.stringify({
  includeCoAuthoredBy: false,
  attribution: { commit: '', pr: '' },
});

export class ClaudeRunner implements AgentRunnerPort {
  public readonly label = 'Claude Code';
  public readonly nativeSubagents = true;
  public readonly browser = true;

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
      // Сообщения человека приходят на ввод посреди работы: Claude учитывает их в той же сессии
      ...(request.inbox ? ['--input-format', 'stream-json'] : []),
      ...(request.resumeSessionId ? ['--resume', request.resumeSessionId] : []),
      ...(request.maxBudgetUsd ? ['--max-budget-usd', String(request.maxBudgetUsd)] : []),
      ...tools,
      // Без подписи соавтором Claude не дописывает Co-Authored-By и ссылку на себя в коммиты и PR
      ...(request.coAuthor ? [] : ['--settings', NO_ATTRIBUTION]),
      ...request.addDirs.flatMap(dir => ['--add-dir', dir]),
      ...(request.subagents.length > 0 ? ['--agents', agentsJson(request.subagents)] : []),
      ...(request.deniedPaths.length > 0 || request.deniedCommands.length > 0 || request.readOnly
        ? [
            '--disallowedTools',
            ...deniedRules(request.deniedPaths),
            ...request.deniedCommands,
            ...(request.readOnly ? READ_ONLY_DENIED : []),
          ]
        : []),
      ...request.extraArgs,
    ];
    return runCliSession(
      this.processes,
      {
        binary: this.binary(),
        args,
        input: request.inbox ? userMessage(request.prompt) : request.prompt,
        parser: emit => new ClaudeStreamParser(emit),
        ...(request.inbox ? { message: userMessage } : {}),
      },
      request,
    );
  }

  public async probe(model: string, cwd: string, env?: Record<string, string>): Promise<string> {
    const result = await this.processes.run(
      this.binary(),
      ['-p', '--model', model, '--effort', 'low'],
      {
        cwd,
        ...(env ? { env } : {}),
        input: t('agent:probe'),
        timeoutMs: 120_000,
      },
    );
    return result.output;
  }

  // Один ход без инструментов и MCP: ответ и стоимость из JSON итога
  public async complete(request: CompletionRequest): Promise<CompletionResult> {
    const images = request.images ?? [];
    const args = [
      '-p',
      '--model',
      request.model,
      '--effort',
      request.effort,
      '--output-format',
      'json',
      // Потолок из запроса: короткий ответ не станет дорогим
      '--max-budget-usd',
      String(request.maxBudgetUsd),
      // С картинками — только чтение файлов: Claude открывает кадры по путям из промпта
      '--tools',
      images.length > 0 ? 'Read' : '',
      ...(images.length > 0 ? ['--allowedTools', 'Read'] : []),
      '--strict-mcp-config',
      '--mcp-config',
      '{"mcpServers":{}}',
      '--disable-slash-commands',
    ];
    const result = await this.processes.run(this.binary(), args, {
      cwd: request.cwd,
      ...(request.env ? { env: request.env } : {}),
      input: images.length > 0 ? `${request.prompt}\n\n${images.join('\n')}` : request.prompt,
      timeoutMs: request.timeoutMs,
    });
    const parsed = completionSchema.safeParse(parseJson(result.output));
    // Без JSON итога ответ — сообщение CLI (лимит, ошибка): его разбирает вызывающий; оборванный ответ — ошибка
    if (result.timedOut)
      throw new Error(
        t('journal:agent.noAnswer', { agent: 'Claude', seconds: request.timeoutMs / 1000 }),
      );
    if (!parsed.success) return { text: result.output.trim(), costUsd: null };
    if (parsed.data.is_error)
      throw new Error(parsed.data.result.trim() || t('journal:agent.claudeError'));
    return { text: parsed.data.result.trim(), costUsd: parsed.data.total_cost_usd ?? null };
  }

  // Видит ли headless сессия расширение Claude in Chrome: короткий ход дешёвой модели с одним вызовом инструмента
  // вкладок. Сессии цикла запускаются так же, поэтому ответ верен и для них
  public async checkBrowser(cwd: string): Promise<{ connected: boolean; detail: string }> {
    const result = await this.processes.run(
      this.binary(),
      [
        '-p',
        '--model',
        'haiku',
        '--effort',
        'low',
        '--chrome',
        '--output-format',
        'json',
        '--max-budget-usd',
        '0.1',
        '--allowedTools',
        'mcp__claude-in-chrome__tabs_context_mcp',
      ],
      {
        cwd,
        input: t('agent:browserProbe'),
        timeoutMs: 120_000,
      },
    );
    if (result.timedOut) return { connected: false, detail: t('journal:agent.browserTimeout') };
    const parsed = completionSchema.safeParse(parseJson(result.output));
    const text = parsed.success ? parsed.data.result.trim() : result.output.trim();
    if (parsed.success && !parsed.data.is_error && /^CONNECTED\b/.test(text))
      return {
        connected: true,
        detail: t('journal:agent.browserConnected'),
      };
    return {
      connected: false,
      detail: text.replace(/^ERROR:\s*/, '') || t('journal:agent.browserNoAnswer'),
    };
  }

  public async version(): Promise<string | null> {
    const result = await this.processes.run(this.binary(), ['--version'], {
      cwd: process.cwd(),
      timeoutMs: 15_000,
    });
    return result.code === 0 ? result.output.trim() : null;
  }
}

const completionSchema = z.object({
  result: z.string(),
  is_error: z.boolean().optional(),
  total_cost_usd: z.number().optional(),
});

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

// Сообщение человека строкой потока stream-json
function userMessage(text: string): string {
  return `${JSON.stringify({ type: 'user', message: { role: 'user', content: text } })}\n`;
}
