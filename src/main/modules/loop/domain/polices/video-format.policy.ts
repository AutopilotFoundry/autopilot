import { z } from 'zod';

import type { ContentSettings } from '@shared/content';
import { frameSize } from '@shared/content-style';

const probeSchema = z.object({
  streams: z.array(
    z.object({
      codec_type: z.string(),
      width: z.number().optional(),
      height: z.number().optional(),
    }),
  ),
  format: z.object({ duration: z.string() }),
});

export interface VideoFacts {
  width: number;
  height: number;
  seconds: number;
}

export type FormatMismatch =
  { kind: 'size'; expectedWidth: number; expectedHeight: number } | { kind: 'length' };

// Ролик по формату проекта: размер кадра точно, длина в границах с допуском на округление кадров
const LENGTH_TOLERANCE_SEC = 0.5;
// Сколько кадров видит оценщик: хватает на начало, середину и концовку, а оценка остаётся дешёвой
const REVIEW_FRAMES = 6;

export class VideoFormatPolicy {
  // Вывод ffprobe -print_format json; null — файл не видео или вывод не разобрать
  public facts(probeOutput: string): VideoFacts | null {
    const start = probeOutput.indexOf('{');
    if (start < 0) return null;
    let json: unknown;
    try {
      json = JSON.parse(probeOutput.slice(start));
    } catch {
      return null;
    }
    const parsed = probeSchema.safeParse(json);
    if (!parsed.success) return null;
    const video = parsed.data.streams.find(stream => stream.codec_type === 'video');
    const seconds = Number.parseFloat(parsed.data.format.duration);
    if (!video?.width || !video.height || !Number.isFinite(seconds)) return null;
    return { width: video.width, height: video.height, seconds };
  }

  public mismatch(facts: VideoFacts, format: ContentSettings['format']): FormatMismatch | null {
    const expected = frameSize(format);
    if (facts.width !== expected.width || facts.height !== expected.height)
      return { kind: 'size', expectedWidth: expected.width, expectedHeight: expected.height };
    if (
      facts.seconds < format.minSec - LENGTH_TOLERANCE_SEC ||
      facts.seconds > format.maxSec + LENGTH_TOLERANCE_SEC
    )
      return { kind: 'length' };
    return null;
  }

  // Моменты кадров для оценщика — середины равных отрезков ролика, в секундах. Кадры снимаются по одному:
  // в ffmpeg из Remotion нет фильтров fps и select
  public frameTimes(seconds: number): number[] {
    return Array.from({ length: REVIEW_FRAMES }, (_, index) =>
      Number(((seconds * (index + 0.5)) / REVIEW_FRAMES).toFixed(2)),
    );
  }
}

// Эпизоды, затронутые изменёнными файлами: src/episodes/<slug>/… → slug
export function changedEpisodes(files: string[], episodesDir: string): string[] {
  const prefix = `${episodesDir}/`;
  const slugs = files
    .filter(file => file.startsWith(prefix))
    .map(file => file.slice(prefix.length).split('/'))
    .filter(parts => parts.length > 1)
    .map(parts => parts[0] ?? '');
  return [...new Set(slugs)].filter(slug => /^[\w-]+$/.test(slug));
}
