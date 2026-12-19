import { randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { RELEASES_DIR } from '@shared/content';
import type { ProjectConfig } from '@shared/project-config';
import { releaseRequestSchema } from '@shared/publish';
import type { PublicationAction, PublicationView, ReleaseRequest } from '@shared/publish';

import type { Clock } from '../../../shared/clock';
import { DomainError } from '../../../shared/domain-error';
import type { EventBus } from '../../../shared/event-bus';
import { t } from '../../../shared/i18n';
import type { Project } from '../../project';
import type { Publication } from '../domain/publication';
import type { PublishSchedulePolicy } from '../domain/publish-schedule.policy';

import type { PublicationRepositoryPort } from './ports/publication-repository.port';
import type { PublisherPort } from './ports/publisher.port';

const TICK_MS = 60_000;
const UPLOAD_TIMEOUT_MS = 20 * 60_000;
const SUMMARY_TOP = 5;

export interface PublishDeps {
  repository: PublicationRepositoryPort;
  publishers: PublisherPort[];
  policy: PublishSchedulePolicy;
  projects: { get(projectId: string): Promise<Project> };
  secrets: { secret(name: string): string | null };
  bus: EventBus;
  clock: Clock;
}

export interface ReleaseSession {
  projectId: string;
  itemId: string | null;
  config: ProjectConfig;
}

// Публикация роликов: агент выпускает эпизод (autopilot media release), запись ждёт рендера, прошедшего проверки,
// затем одобрения человека или сразу встаёт в расписание канала. Раз в минуту вышедшие по времени заливаются,
// раз в несколько часов у свежих роликов обновляется статистика — она же уходит в планирование эпизодов
export class PublishService {
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;
  private readonly summaries = new Map<string, string>();

  public constructor(private readonly deps: PublishDeps) {}

  public async start(): Promise<void> {
    await this.deps.repository.resetUploading();
    this.timer = setInterval(() => void this.tick(), TICK_MS);
  }

  public stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  public async release(session: ReleaseSession, text: string): Promise<string> {
    const content = session.config.content;
    if (!content) throw new DomainError('content-missing', t('errors:contentMissing'));
    const request = this.parse(text);
    if (content.publish.mode === 'manual')
      return t('agent:media.releaseManual', { episode: request.episode });
    const series = request.series
      ? content.series.find(entry => entry.name === request.series)
      : undefined;
    const names = series && series.channels.length > 0 ? series.channels : null;
    const channels = content.publish.channels.filter(
      channel => !names || names.includes(channel.name),
    );
    if (channels.length === 0)
      return t('agent:media.releaseNoChannels', { episode: request.episode });
    const now = this.deps.clock.now().toISOString();
    for (const channel of channels) {
      await this.deps.repository.save({
        id: randomUUID(),
        projectId: session.projectId,
        itemId: session.itemId,
        episode: request.episode,
        series: series?.name ?? null,
        channel: channel.name,
        platform: channel.platform,
        videoPath: join(RELEASES_DIR, `${request.episode}.mp4`),
        text: {
          title: request.title,
          description: request.description,
          hashtags: [...request.hashtags, ...channel.hashtags],
        },
        status: 'draft',
        remoteId: null,
        url: null,
        error: null,
        scheduledAt: now,
        publishedAt: null,
        views: null,
        likes: null,
        comments: null,
        statsAt: null,
        createdAt: now,
      });
    }
    this.deps.bus.publish({ type: 'media', projectId: session.projectId });
    return t('agent:media.released', {
      episode: request.episode,
      channels: channels.map(channel => channel.name).join(', '),
    });
  }

  public async list(projectId: string): Promise<PublicationView[]> {
    const project = await this.deps.projects.get(projectId);
    const rows = await this.deps.repository.list(projectId, 200);
    return Promise.all(rows.map(async row => this.view(row, await this.video(project, row))));
  }

  public async url(projectId: string, id: string): Promise<string | null> {
    const publication = await this.deps.repository.get(id);
    if (!publication || publication.projectId !== projectId) return null;
    return publication.url?.startsWith('https://') ? publication.url : null;
  }

  public async act(projectId: string, id: string, action: PublicationAction): Promise<void> {
    const publication = await this.deps.repository.get(id);
    if (!publication || publication.projectId !== projectId)
      throw new DomainError('publication-not-found', t('errors:publicationNotFound'));
    const next = this.deps.policy.apply(action, publication.status);
    if (!next) throw new DomainError('publication-state', t('errors:publicationState'));
    const now = this.deps.clock.now();
    const scheduledAt =
      next === 'scheduled' && action !== 'now'
        ? await this.slot(publication, now)
        : now.toISOString();
    await this.deps.repository.save({ ...publication, status: next, scheduledAt, error: null });
    this.deps.bus.publish({ type: 'media', projectId });
    if (next === 'scheduled' && action === 'now') void this.tick();
  }

  // Что зашло по просмотрам за окно статистики: строка в промпт планирования. Из памяти: промпт собирается синхронно
  public summary(projectId: string): string {
    return this.summaries.get(projectId) ?? '';
  }

  public async refreshSummary(projectId: string): Promise<void> {
    const since = new Date(
      this.deps.clock.now().getTime() - this.deps.policy.statsWindowDays * 86_400_000,
    );
    const rows = (await this.deps.repository.publishedOf(projectId, since.toISOString()))
      .filter(row => row.views !== null)
      .slice(0, SUMMARY_TOP);
    this.summaries.set(
      projectId,
      rows
        .map(
          row =>
            `${row.text.title} (${[row.series, row.platform].filter(Boolean).join(', ')}): ${row.views}`,
        )
        .join('; '),
    );
  }

  private parse(text: string): ReleaseRequest {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new DomainError('media-input', t('errors:mediaInput'));
    }
    const parsed = releaseRequestSchema.safeParse(json);
    if (!parsed.success)
      throw new DomainError(
        'media-input',
        t('errors:mediaInvalid', {
          error: parsed.error.issues.map(issue => issue.path.join('.')).join(', '),
        }),
      );
    return parsed.data;
  }

  private async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      await this.promoteDrafts();
      await this.uploadDue();
      await this.syncStats();
    } catch (error) {
      console.error('[publish]', error);
    } finally {
      this.ticking = false;
    }
  }

  // Черновик с готовым рендером, свежее выпуска, идёт на одобрение или в расписание
  private async promoteDrafts(): Promise<void> {
    for (const draft of await this.deps.repository.drafts()) {
      const project = await this.deps.projects.get(draft.projectId).catch(() => null);
      const content = project?.maybeConfig?.content;
      if (!project || !content) continue;
      const file = join(project.loopDir, draft.videoPath);
      const info = await stat(file).catch(() => null);
      if (!info || info.mtime.toISOString() < draft.createdAt) continue;
      const status = this.deps.policy.afterRender(content.publish.mode);
      const now = this.deps.clock.now();
      await this.deps.repository.save({
        ...draft,
        status,
        scheduledAt: status === 'scheduled' ? await this.slot(draft, now) : now.toISOString(),
      });
      this.deps.bus.publish({ type: 'media', projectId: draft.projectId });
    }
  }

  private async uploadDue(): Promise<void> {
    for (const publication of await this.deps.repository.due(this.deps.clock.now().toISOString())) {
      await this.upload(publication);
    }
  }

  private async upload(publication: Publication): Promise<void> {
    const fail = async (error: string): Promise<void> => {
      await this.deps.repository.save({ ...publication, status: 'failed', error });
      this.deps.bus.publish({ type: 'media', projectId: publication.projectId });
    };
    const project = await this.deps.projects.get(publication.projectId).catch(() => null);
    const channel = project?.maybeConfig?.content?.publish.channels.find(
      entry => entry.name === publication.channel,
    );
    if (!project || !channel)
      return fail(t('errors:publishChannelGone', { channel: publication.channel }));
    const publisher = this.deps.publishers.find(entry => entry.platform === channel.platform);
    const credentials = this.deps.secrets.secret(`${channel.platform}:${channel.account}`);
    if (!publisher || !credentials)
      return fail(
        t('errors:publishNoAccess', { platform: channel.platform, account: channel.account }),
      );
    await this.deps.repository.save({ ...publication, status: 'uploading', error: null });
    this.deps.bus.publish({ type: 'media', projectId: publication.projectId });
    try {
      const video = await readFile(join(project.loopDir, publication.videoPath));
      const result = await publisher.upload({
        credentials,
        video,
        title: publication.text.title,
        description: publication.text.description,
        hashtags: publication.text.hashtags,
        privacy: channel.privacy,
        signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
      });
      await this.deps.repository.save({
        ...publication,
        status: 'published',
        remoteId: result.remoteId,
        url: result.url,
        error: null,
        publishedAt: this.deps.clock.now().toISOString(),
      });
      this.deps.bus.publish({ type: 'media', projectId: publication.projectId });
    } catch (error) {
      await fail(error instanceof Error ? error.message : String(error));
    }
  }

  private async syncStats(): Promise<void> {
    const now = this.deps.clock.now();
    const since = new Date(
      now.getTime() - this.deps.policy.statsWindowDays * 86_400_000,
    ).toISOString();
    const touched = new Set<string>();
    for (const publication of await this.deps.repository.published(since)) {
      if (!publication.publishedAt || !publication.remoteId) continue;
      if (!this.deps.policy.statsDue(publication.publishedAt, publication.statsAt, now)) continue;
      const project = await this.deps.projects.get(publication.projectId).catch(() => null);
      const channel = project?.maybeConfig?.content?.publish.channels.find(
        entry => entry.name === publication.channel,
      );
      const publisher = this.deps.publishers.find(entry => entry.platform === publication.platform);
      const credentials = channel
        ? this.deps.secrets.secret(`${channel.platform}:${channel.account}`)
        : null;
      if (!publisher || !credentials) continue;
      const stats = await publisher
        .stats(credentials, publication.remoteId, AbortSignal.timeout(60_000))
        .catch((error: unknown) => {
          console.error('[publish-stats]', error);
          return null;
        });
      if (!stats) continue;
      await this.deps.repository.save({
        ...publication,
        views: stats.views,
        likes: stats.likes,
        comments: stats.comments,
        remoteId: stats.remoteId ?? publication.remoteId,
        url: stats.url ?? publication.url,
        statsAt: now.toISOString(),
      });
      touched.add(publication.projectId);
    }
    for (const projectId of touched) {
      await this.refreshSummary(projectId);
      this.deps.bus.publish({ type: 'media', projectId });
    }
  }

  private async slot(publication: Publication, now: Date): Promise<string> {
    const project = await this.deps.projects.get(publication.projectId);
    const channel = project.maybeConfig?.content?.publish.channels.find(
      entry => entry.name === publication.channel,
    );
    if (!channel) return now.toISOString();
    const taken = await this.deps.repository.taken(
      publication.projectId,
      channel.name,
      now.toISOString(),
    );
    return this.deps.policy.nextSlot(channel, taken, now);
  }

  private async video(project: Project, publication: Publication): Promise<string | null> {
    const file = join(project.loopDir, publication.videoPath);
    return (await stat(file).catch(() => null)) ? file : null;
  }

  private view(publication: Publication, videoFile: string | null): PublicationView {
    return {
      id: publication.id,
      itemId: publication.itemId,
      episode: publication.episode,
      series: publication.series,
      channel: publication.channel,
      platform: publication.platform,
      title: publication.text.title,
      status: publication.status,
      url: publication.url,
      error: publication.error,
      scheduledAt: publication.scheduledAt,
      publishedAt: publication.publishedAt,
      views: publication.views,
      likes: publication.likes,
      comments: publication.comments,
      statsAt: publication.statsAt,
      videoFile,
    };
  }
}
