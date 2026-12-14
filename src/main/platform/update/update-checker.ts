import type { UpdateState } from '@shared/api';
import { compareVersions, isNewerVersion } from '@shared/version';

import type { EventBus } from '../../shared/event-bus';
import type { Notifier } from '../desktop/desktop';
import type { ProcessRunner } from '../process/process-runner';

// Репозиторий приватный: API GitHub без входа отдаёт 404. Теги видит git с доступами человека
// (связка ключей, ssh), без запроса пароля — так проверка работает у всех, кому открыт репозиторий
const REPOSITORY = 'https://github.com/Leroyalle/autopilot';
const CHECK_EVERY_MS = 30 * 60_000;
const FIRST_CHECK_MS = 10_000;
// published/vX ставит CI после того, как установщики выложены в релиз: о несобранной версии приложение молчит
const TAG = /refs\/tags\/published\/v(\d+)\.(\d+)\.(\d+)$/;

// Проверка новой версии: последний опубликованный релиз репозитория (тег published/v*) против версии приложения. Ставить обновление — человеку:
// приложение показывает версию и ссылку на релиз и один раз уведомляет о каждой новой версии
export class UpdateChecker {
  private state: UpdateState;
  private notified: string | null = null;
  private timer: NodeJS.Timeout | null = null;

  public constructor(
    private readonly deps: {
      processes: ProcessRunner;
      bus: EventBus;
      notifier: Notifier;
      currentVersion: string;
      cwd: string;
      enabled: () => boolean;
      openWindow: () => void;
    },
  ) {
    this.state = {
      current: deps.currentVersion,
      latest: null,
      url: null,
      checkedAt: null,
      error: null,
    };
  }

  public start(): void {
    this.timer = setTimeout(() => void this.tick(), FIRST_CHECK_MS);
  }

  public stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  public get(): UpdateState {
    return this.state;
  }

  public async check(): Promise<UpdateState> {
    const result = await this.deps.processes.run(
      'git',
      ['ls-remote', '--tags', '--refs', `${REPOSITORY}.git`],
      { cwd: this.deps.cwd, env: { GIT_TERMINAL_PROMPT: '0' }, timeoutMs: 30_000 },
    );
    const checkedAt = new Date().toISOString();
    if (result.code !== 0) {
      this.state = {
        ...this.state,
        checkedAt,
        error: result.timedOut
          ? 'GitHub не ответил за 30 с'
          : 'Нет доступа к репозиторию: проверь сеть и вход в GitHub для git',
      };
    } else {
      const versions = result.output
        .split('\n')
        .map(line => TAG.exec(line.trim()))
        .filter(match => match !== null)
        .map(match => `${match[1]}.${match[2]}.${match[3]}`);
      const latest = versions.sort(compareVersions).at(-1) ?? null;
      this.state = {
        current: this.deps.currentVersion,
        latest,
        url: latest ? `${REPOSITORY}/releases/tag/v${latest}` : null,
        checkedAt,
        error: null,
      };
    }
    this.deps.bus.publish({ type: 'update', state: this.state });
    this.announce();
    return this.state;
  }

  private async tick(): Promise<void> {
    if (this.deps.enabled()) await this.check().catch(() => undefined);
    this.timer = setTimeout(() => void this.tick(), CHECK_EVERY_MS);
  }

  private announce(): void {
    const { latest, current } = this.state;
    if (!latest || !isNewerVersion(latest, current) || this.notified === latest) return;
    this.notified = latest;
    this.deps.notifier.notify(
      `Вышел Autopilot ${latest}`,
      `У тебя ${current}. Ссылка на релиз — в окне приложения`,
      this.deps.openWindow,
    );
  }
}
