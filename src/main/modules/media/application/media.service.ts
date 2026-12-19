import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';

import { LIBRARY_PUBLIC_DIR } from '@shared/library';
import { mediaRequestSchema } from '@shared/media';
import type { AgentMediaRequest, MediaAssetView, MediaRequest } from '@shared/media';

import type { Clock } from '../../../shared/clock';
import { DomainError } from '../../../shared/domain-error';
import { t } from '../../../shared/i18n';
import type { MediaCostPolicy } from '../domain/media-cost.policy';
import type { MediaPathPolicy } from '../domain/media-path.policy';

import type { GenerationInput, GeneratorRegistryPort } from './ports/generator.port';
import type { MediaRepositoryPort } from './ports/media-repository.port';
import type { MediaSession, MediaSessionPort, SecretSourcePort } from './ports/media-session.port';

const LIST_LIMIT = 40;
const VIDEO_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
};
const AUDIO_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
};
// Генерации одной сессии идут по очереди: агент не устроит параллельный залп по платному API
const GENERATION_TIMEOUT_MS = 20 * 60_000;

export interface MediaDeps {
  sessions: MediaSessionPort;
  secrets: SecretSourcePort;
  generators: GeneratorRegistryPort;
  repository: MediaRepositoryPort;
  costs: MediaCostPolicy;
  paths: MediaPathPolicy;
  clock: Clock;
  // Выпуск эпизода в каналы — модуль публикации
  releases: { release(session: MediaSession, text: string): Promise<string> };
}

// Генерация ассетов по команде агента `autopilot media …`: провайдер и модель — из настроек проекта, ключ —
// секрет приложения, бюджет проверяется до запроса. Файл ложится в рабочую папку сессии, агент коммитит его сам
export class MediaService {
  private readonly busy = new Set<string>();

  public constructor(private readonly deps: MediaDeps) {}

  public async handle(request: AgentMediaRequest): Promise<string> {
    const session = this.deps.sessions.session(request.token);
    if (!session) throw new DomainError('task-token', t('errors:taskToken'));
    switch (request.command) {
      case 'generate':
        return this.generate(session, this.parse(request.text));
      case 'list':
        return this.listText(session, request.text.trim() || null);
      case 'budget':
        return this.budgetText(session, request.text.trim() || null);
      case 'release':
        return this.deps.releases.release(session, request.text);
    }
  }

  public list(projectId: string, episode: string | null): Promise<MediaAssetView[]> {
    return this.deps.repository.list(projectId, episode, 200);
  }

  private parse(text: string): MediaRequest {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new DomainError('media-input', t('errors:mediaInput'));
    }
    const parsed = mediaRequestSchema.safeParse(json);
    if (!parsed.success)
      throw new DomainError(
        'media-input',
        t('errors:mediaInvalid', {
          error: parsed.error.issues.map(issue => issue.path.join('.')).join(', '),
        }),
      );
    return parsed.data;
  }

  private async generate(session: MediaSession, request: MediaRequest): Promise<string> {
    const content = session.config.content;
    if (!content) throw new DomainError('content-missing', t('errors:contentMissing'));
    const generator = content.generators[request.kind];
    if (!generator.provider)
      throw new DomainError('generator-off', t('errors:generatorOff', { kind: request.kind }));
    const adapter = this.deps.generators.find(generator.provider);
    if (!adapter)
      throw new DomainError(
        'generator-unknown',
        t('errors:generatorUnknown', { provider: generator.provider }),
      );
    const apiKey = this.deps.secrets.secret(generator.provider);
    if (!apiKey)
      throw new DomainError(
        'generator-key',
        t('errors:generatorKey', { provider: generator.provider }),
      );

    const price = this.deps.costs.estimate(generator, request);
    const verdict = this.deps.costs.check(
      content.costs,
      await this.spent(session, request.episode),
      price,
    );
    if (!verdict.ok)
      throw new DomainError(
        'media-budget',
        t(verdict.limit === 'episode' ? 'errors:mediaBudgetEpisode' : 'errors:mediaBudgetDay', {
          spent: verdict.spent.toFixed(2),
          max: verdict.max,
        }),
      );

    if (this.busy.has(session.iterationId))
      throw new DomainError('media-busy', t('errors:mediaBusy'));
    this.busy.add(session.iterationId);
    const base = {
      projectId: session.projectId,
      itemId: session.itemId,
      iterationId: session.iterationId,
      episode: request.episode,
      kind: request.kind,
      provider: generator.provider,
      model: generator.model,
      prompt: request.prompt,
      createdAt: this.deps.clock.now().toISOString(),
    };
    try {
      const input: GenerationInput = {
        request,
        generator,
        format: content.format,
        references: await this.references(session, request),
        video: request.video ? await this.input(session, request.video, VIDEO_MIME) : null,
        audio: request.audio ? await this.input(session, request.audio, AUDIO_MIME) : null,
        apiKey,
        signal: AbortSignal.timeout(GENERATION_TIMEOUT_MS),
      };
      const output = await adapter.generate(input);
      const path = this.deps.paths.path(
        request.episode,
        request.name,
        output.extension,
        candidate => existsSync(join(session.workDir, candidate)),
      );
      const target = join(session.workDir, path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, output.data);
      await this.deps.repository.add({
        ...base,
        path,
        costUsd: price,
        status: 'done',
        error: null,
      });
      return t('agent:media.generated', { path, cost: price.toFixed(2) });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // Провал тоже записывается: провайдер мог списать деньги, а человек увидит, что не вышло
      await this.deps.repository.add({
        ...base,
        path: null,
        costUsd: 0,
        status: 'failed',
        error: message,
      });
      throw error;
    } finally {
      this.busy.delete(session.iterationId);
    }
  }

  // Входной клип или реплика из рабочей папки: путь не выходит за неё, расширение задаёт тип
  private async input(
    session: MediaSession,
    path: string,
    types: Record<string, string>,
  ): Promise<{ mime: string; data: Buffer }> {
    const mime = types[path.split('.').pop()?.toLowerCase() ?? ''];
    if (!mime || path.split(/[\\/]/).includes('..') || /^([a-zA-Z]:)?[\\/]/.test(path))
      throw new DomainError('media-reference', t('errors:mediaInputFile', { path }));
    const data = await readFile(join(session.workDir, path)).catch(() => null);
    if (!data) throw new DomainError('media-reference', t('errors:mediaInputFile', { path }));
    return { mime, data };
  }

  private async references(
    session: MediaSession,
    request: MediaRequest,
  ): Promise<GenerationInput['references']> {
    return Promise.all(
      request.references.map(async path => {
        const mime = this.deps.paths.referenceMime(path);
        if (!mime) throw new DomainError('media-reference', t('errors:mediaReference', { path }));
        const prefix = `${LIBRARY_PUBLIC_DIR}/`;
        const source = path.startsWith(prefix)
          ? join(session.libraryDir, path.slice(prefix.length))
          : join(session.workDir, path);
        const data = await readFile(source).catch(() => null);
        if (!data) throw new DomainError('media-reference', t('errors:mediaReference', { path }));
        return { name: path.split('/').at(-1) ?? path, mime, data };
      }),
    );
  }

  private async spent(
    session: MediaSession,
    episode: string,
  ): Promise<{ episode: number; day: number }> {
    const [onEpisode, day] = await Promise.all([
      this.deps.repository.spentOnEpisode(session.projectId, episode),
      this.deps.repository.spentSince(
        session.projectId,
        this.deps.costs.dayStart(this.deps.clock.now()),
      ),
    ]);
    return { episode: onEpisode, day };
  }

  private async listText(session: MediaSession, episode: string | null): Promise<string> {
    const slug = episode
      ? z
          .string()
          .regex(/^[\w-]{1,60}$/)
          .safeParse(episode)
      : null;
    const assets = await this.deps.repository.list(
      session.projectId,
      slug?.success ? slug.data : null,
      LIST_LIMIT,
    );
    if (assets.length === 0) return t('agent:media.empty');
    return assets
      .map(asset =>
        asset.status === 'done'
          ? `${asset.episode} ${asset.kind} ${asset.path ?? ''} — ${asset.prompt.slice(0, 80)}`
          : `${asset.episode} ${asset.kind} ✗ ${asset.error?.slice(0, 120) ?? ''}`,
      )
      .join('\n');
  }

  private async budgetText(session: MediaSession, episode: string | null): Promise<string> {
    const content = session.config.content;
    if (!content) throw new DomainError('content-missing', t('errors:contentMissing'));
    const spent = await this.spent(session, episode ?? '');
    return t('agent:media.budget', {
      episode: spent.episode.toFixed(2),
      day: spent.day.toFixed(2),
      maxEpisode: content.costs.maxPerVideoUsd || '∞',
      maxDay: content.costs.maxPerDayUsd || '∞',
    });
  }
}
