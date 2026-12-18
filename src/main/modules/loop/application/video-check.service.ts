import { copyFile, mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { EPISODES_DIR, RELEASES_DIR } from '@shared/content';
import type { ContentSettings } from '@shared/content';
import type { Check } from '@shared/project-config';

import type { GitClient } from '../../../platform/git/git.client';
import type { ProcessRunner } from '../../../platform/process/process-runner';
import { t } from '../../../shared/i18n';
import type { Project } from '../../project';
import type { FrameReviewPolicy } from '../domain/polices/frame-review.policy';
import { changedEpisodes } from '../domain/polices/video-format.policy';
import type { VideoFormatPolicy } from '../domain/polices/video-format.policy';

import type { AgentCompletionService } from './agent-completion.service';

type VideoCheck = Extract<Check, { kind: 'video' }>;

const TOOL_TIMEOUT_MS = 120_000;
const REVIEW_TIMEOUT_MS = 300_000;
// Оценка кадров дороже текстового ответа: картинки, но это всё ещё центы
const REVIEW_BUDGET_USD = 0.5;

export interface VideoCheckInput {
  project: Project;
  check: VideoCheck;
  content: ContentSettings;
  dir: string;
  base: string;
  label: string;
  signal: AbortSignal;
  run: (command: string) => Promise<{ code: number | null; output: string; timedOut: boolean }>;
}

// Проверка видео-проекта: эпизоды, изменённые итерацией, рендерятся; ролик проверяется ffprobe по формату и длине,
// затем его кадры смотрит модель профиля «Отчёт» по критериям качества. Причина провала уходит в сессию починки.
// ffmpeg и ffprobe — те, что идут с Remotion: отдельная установка не нужна
export class VideoCheckService {
  public constructor(
    private readonly git: GitClient,
    private readonly processes: ProcessRunner,
    private readonly completions: AgentCompletionService,
    private readonly format: VideoFormatPolicy,
    private readonly review: FrameReviewPolicy,
  ) {}

  public async verify(input: VideoCheckInput): Promise<string | null> {
    const files = await this.git.changedFiles(input.dir, input.base, [`${EPISODES_DIR}/`]);
    for (const slug of changedEpisodes(files, EPISODES_DIR)) {
      const reason = await this.episode(input, slug);
      if (reason) return reason;
    }
    return null;
  }

  private async episode(input: VideoCheckInput, slug: string): Promise<string | null> {
    const { label, check, content } = input;
    const render = await input.run(check.render.replaceAll('{slug}', slug));
    if (render.code !== 0)
      return `${label}: ${slug}${render.timedOut ? t('journal:verify.timeout') : ''}\n${tail(render.output)}`;
    const file = check.output.replaceAll('{slug}', slug);
    const video = join(input.dir, file);
    if (!(await exists(video))) return t('journal:verify.videoNone', { label, file });

    const probe = await this.tool(input, 'ffprobe', [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      video,
    ]);
    const facts = this.format.facts(probe.output);
    if (!facts) return t('journal:verify.videoProbe', { label, file });
    const mismatch = this.format.mismatch(facts, content.format);
    if (mismatch?.kind === 'size')
      return t('journal:verify.videoSize', {
        label,
        slug,
        width: facts.width,
        height: facts.height,
        expectedWidth: mismatch.expectedWidth,
        expectedHeight: mismatch.expectedHeight,
      });
    if (mismatch?.kind === 'length')
      return t('journal:verify.videoLength', {
        label,
        slug,
        seconds: facts.seconds.toFixed(1),
        minSec: content.format.minSec,
        maxSec: content.format.maxSec,
      });
    if (content.quality.criteria.length === 0) return this.keep(input, slug, video);

    const frames = await this.frames(input, slug, video, facts.seconds);
    if (frames.length === 0) return t('journal:verify.videoFrames', { label, slug });
    const script = await readFile(join(input.dir, EPISODES_DIR, slug, 'script.md'), 'utf8').catch(
      () => '',
    );
    const answer = await this.completions
      .complete(input.project.config, 'summary', {
        prompt: this.review.prompt(content.quality, script),
        cwd: join(input.project.loopDir, 'frames', slug),
        images: frames,
        timeoutMs: REVIEW_TIMEOUT_MS,
        maxBudgetUsd: REVIEW_BUDGET_USD,
      })
      .catch((error: unknown) => (error instanceof Error ? error.message : String(error)));
    if (typeof answer === 'string')
      return t('journal:verify.videoReview', { label, slug, error: answer });
    const verdict = this.review.parse(answer.text);
    if (!verdict) return t('journal:verify.videoUnreadable', { label, slug });
    if (this.review.passes(verdict, content.quality)) return this.keep(input, slug, video);
    return t('journal:verify.videoScore', {
      label,
      slug,
      score: verdict.score,
      minScore: content.quality.minScore,
      issues: verdict.issues.map(issue => `- ${issue}`).join('\n'),
    });
  }

  // Рендер, прошедший проверки, — готовый ролик эпизода: публикация берёт его из папки цикла
  private async keep(input: VideoCheckInput, slug: string, video: string): Promise<null> {
    const dir = join(input.project.loopDir, RELEASES_DIR);
    await mkdir(dir, { recursive: true });
    await copyFile(video, join(dir, `${slug}.mp4`));
    return null;
  }

  // Кадры ролика для оценщика в папке цикла: прошлые кадры эпизода заменяются
  private async frames(
    input: VideoCheckInput,
    slug: string,
    video: string,
    seconds: number,
  ): Promise<string[]> {
    const dir = join(input.project.loopDir, 'frames', slug);
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    const times = this.format.frameTimes(seconds);
    for (const [index, at] of times.entries()) {
      const result = await this.tool(input, 'ffmpeg', [
        '-y',
        '-v',
        'error',
        '-ss',
        String(at),
        '-i',
        video,
        '-frames:v',
        '1',
        '-vf',
        'scale=540:-2',
        join(dir, `frame-${String(index + 1).padStart(2, '0')}.png`),
      ]);
      if (result.code !== 0) return [];
    }
    const names = await readdir(dir);
    return names
      .filter(name => name.endsWith('.png'))
      .sort()
      .map(name => join(dir, name));
  }

  private tool(
    input: VideoCheckInput,
    tool: 'ffmpeg' | 'ffprobe',
    args: string[],
  ): Promise<{ code: number | null; output: string }> {
    return this.processes.run('npx', ['remotion', tool, ...args], {
      cwd: input.dir,
      env: input.project.env,
      timeoutMs: tool === 'ffmpeg' ? TOOL_TIMEOUT_MS : TOOL_TIMEOUT_MS / 2,
      signal: input.signal,
    });
  }
}

function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

function tail(text: string): string {
  return text.trimEnd().split('\n').slice(-40).join('\n');
}
