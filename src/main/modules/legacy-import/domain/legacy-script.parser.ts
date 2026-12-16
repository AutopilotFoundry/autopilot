import { EFFORTS } from '@shared/project-config';
import type { Effort, ModelProfile } from '@shared/project-config';

import { DomainError } from '../../../shared/domain-error';
import { t } from '../../../shared/i18n';

// Настройки старого loop.bash: репозитории, лимиты, префикс ветки и окружение сессии агента
export interface LegacyScript {
  repos: string[];
  libs: Set<string>;
  timeoutMin: number | null;
  maxFails: number | null;
  fixAttempts: number | null;
  branchPrefix: string | null;
  env: Record<string, string>;
  compactTokens: number | null;
}

export interface LegacyModels {
  task: ModelProfile | null;
  simple: ModelProfile | null;
  plan: ModelProfile | null;
}

const COMPACT_VARIABLE = 'CLAUDE_CODE_AUTO_COMPACT_WINDOW';

export class LegacyScriptParser {
  public parse(script: string): LegacyScript {
    const repos = this.array(script, 'REPOS');
    if (repos.length === 0) throw new DomainError('legacy-repos', t('errors:legacyRepos'));
    const timeoutSeconds = this.number(script, 'ITERATION_TIMEOUT_S');
    const env: Record<string, string> = {};
    for (const match of script.matchAll(/\b(CLAUDE_CODE_[A-Z_]+)=(\S+)/g)) {
      const [, name, value] = match;
      if (name && value && name !== COMPACT_VARIABLE) env[name] = value;
    }
    const compact = new RegExp(`${COMPACT_VARIABLE}=(\\d+)`).exec(script)?.[1];
    return {
      repos,
      libs: new Set(this.array(script, 'LIBS')),
      timeoutMin: timeoutSeconds === null ? null : Math.round(timeoutSeconds / 60),
      maxFails: this.number(script, 'MAX_FAILS'),
      fixAttempts: this.number(script, 'FIX_ATTEMPTS'),
      branchPrefix: /BRANCH="([\w./-]+)\//.exec(script)?.[1] ?? null,
      env,
      compactTokens: compact ? Number(compact) : null,
    };
  }

  // model.conf: MODEL/EFFORT для задач, SIMPLE_* для меток, PLAN_* для планирования
  public parseModels(conf: string): LegacyModels {
    const values: Record<string, string> = {};
    for (const line of conf.split('\n')) {
      const match = /^\s*([A-Z_]+)=([\w.-]+)/.exec(line);
      if (match?.[1] && match[2]) values[match[1]] = match[2];
    }
    const profile = (model: string | undefined, effort: string | undefined): ModelProfile | null =>
      model && effort && isEffort(effort) ? { model, effort } : null;
    return {
      task: profile(values.MODEL, values.EFFORT),
      simple: profile(values.SIMPLE_MODEL, values.SIMPLE_EFFORT),
      plan: profile(values.PLAN_MODEL, values.PLAN_EFFORT),
    };
  }

  private array(script: string, name: string): string[] {
    const match = new RegExp(`^${name}=\\(([^)]*)\\)`, 'm').exec(script);
    return match?.[1]?.trim().split(/\s+/).filter(Boolean) ?? [];
  }

  // Число или произведение вида $((90 * 60))
  private number(script: string, name: string): number | null {
    const match = new RegExp(`^${name}=(?:\\$\\(\\()?([\\d\\s*]+)`, 'm').exec(script);
    if (!match?.[1]) return null;
    return match[1].split('*').reduce((product, part) => product * Number(part.trim()), 1);
  }
}

function isEffort(value: string): value is Effort {
  return EFFORTS.some(effort => effort === value);
}
