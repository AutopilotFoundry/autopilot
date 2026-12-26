import type { ChatMessage } from '@shared/chat';
import type { IterationRecord } from '@shared/loop';
import { effectiveTagRules } from '@shared/project-config';
import type { ProjectConfig } from '@shared/project-config';

import { t } from '../../../shared/i18n';

// Хвосты файлов цикла, которые агент получает сразу; остальное он читает сам
const TAIL_LINES = 40;
// История разговора для агентов без продолжения сессии: последние сообщения, пока влезают
const HISTORY_CHARS = 40_000;

export interface ChatContext {
  projectName: string;
  config: ProjectConfig;
  loopDir: string;
  repos: { name: string; dir: string }[];
  backlog: string;
  blocked: string;
  done: string;
  failures: string;
  iterations: IterationRecord[];
  loopPhase: string;
}

// Промпт обсуждения: роль собеседника, состояние проекта на этот ход и правила предложений
export class ChatPromptPolicy {
  public prompt(
    context: ChatContext,
    history: ChatMessage[],
    message: string,
    resumed: boolean,
  ): string {
    const state = this.state(context);
    const said = t('prompts:chat.message', { message });
    if (resumed) return `${state}${said}`;
    return `${this.role(context)}\n\n${state}${this.history(history)}${said}`;
  }

  private role(context: ChatContext): string {
    const tags =
      effectiveTagRules(context.config.tagRules)
        .map(
          rule =>
            `[${rule.tag}]${rule.profile ? t('prompts:chat.tagProfile', { profile: rule.profile }) : ''}${rule.chrome ? t('prompts:chat.tagBrowser') : ''}`,
        )
        .join(', ') || t('prompts:chat.none');
    return t('prompts:chat.role', {
      project: context.projectName,
      loopDir: context.loopDir,
      tags,
    });
  }

  private state(context: ChatContext): string {
    const repos = context.repos.map(repo => `- ${repo.name}: ${repo.dir}`).join('\n');
    const iterations = context.iterations
      .map(
        record =>
          `- №${record.number} ${record.kind} ${record.outcome}${record.task ? `: ${record.task}` : ''}${record.reason ? ` (${firstLine(record.reason)})` : ''}`,
      )
      .join('\n');
    const notWritten = t('prompts:chat.notWritten');
    const empty = t('prompts:chat.empty');
    return t('prompts:chat.state', {
      phase: context.loopPhase,
      repos,
      idea: context.config.idea || notWritten,
      goals: context.config.goals || notWritten,
      criteria: context.config.workflow.acceptance.pm.criteria.trim() || notWritten,
      layers:
        context.config.workflow.layers.map(layer => `- ${layer}`).join('\n') ||
        t('prompts:chat.noLayers'),
      config: JSON.stringify(this.safeConfig(context.config), null, 2),
      backlog: context.backlog,
      iterations: iterations || t('prompts:chat.noIterations'),
      done: context.done || empty,
      blocked: context.blocked || empty,
      failures: tail(context.failures) || empty,
    });
  }

  // Значения окружения агента могут быть ключами доступа: собеседник видит только их имена
  private safeConfig(config: ProjectConfig): unknown {
    return {
      ...config,
      agent: {
        ...config.agent,
        env: Object.keys(config.agent.env),
        accounts: config.agent.accounts.map(item => ({
          ...item,
          list: item.list.map(account => ({ ...account, env: Object.keys(account.env) })),
        })),
      },
    };
  }

  private history(messages: ChatMessage[]): string {
    const picked: string[] = [];
    let size = 0;
    for (const message of [...messages].reverse()) {
      const line = `${message.role === 'user' ? t('prompts:chat.human') : t('prompts:chat.you')}: ${message.text}`;
      if (size + line.length > HISTORY_CHARS) break;
      picked.unshift(line);
      size += line.length;
    }
    return picked.length > 0 ? t('prompts:chat.history', { lines: picked.join('\n\n') }) : '';
  }
}

function tail(text: string): string {
  return text.trim().split('\n').slice(-TAIL_LINES).join('\n');
}

function firstLine(text: string): string {
  return text.split('\n')[0] ?? '';
}
