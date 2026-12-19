import { z } from 'zod';

import { DomainError } from '../../../../shared/domain-error';
import { t } from '../../../../shared/i18n';
import type {
  GenerationInput,
  GenerationOutput,
  GeneratorPort,
} from '../../application/ports/generator.port';

import { dataUri, download, extensionOf, json, pause, request } from './http';

const QUEUE = 'https://queue.fal.run';
const POLL_MS = 3000;
// Видео у fal генерируется минутами; дольше — задание считается зависшим
const WAIT_MS = 15 * 60_000;

const submitSchema = z.object({ status_url: z.string().url(), response_url: z.string().url() });
const statusSchema = z.object({ status: z.string() });
const fileSchema = z.object({ url: z.string().url() });
// У разных моделей файл результата лежит под разными именами
const resultSchema = z.object({
  images: z.array(fileSchema).optional(),
  image: fileSchema.optional(),
  video: fileSchema.optional(),
  audio: fileSchema.optional(),
  audio_file: fileSchema.optional(),
});

const FALLBACK_EXTENSION = {
  image: 'png',
  video: 'mp4',
  voice: 'mp3',
  music: 'mp3',
  lipsync: 'mp4',
} as const;

// fal.ai: одна очередь для сотен моделей — Flux, Kling, Veo, MiniMax, Stable Audio. Модель — id из каталога fal
// (fal-ai/flux/schnell, fal-ai/kling-video/v2/master/image-to-video …); params из настроек идут во вход модели
export class FalGenerator implements GeneratorPort {
  public readonly provider = 'fal';

  public async generate(input: GenerationInput): Promise<GenerationOutput> {
    const { request: media, generator, apiKey, signal } = input;
    if (!generator.model)
      throw new DomainError(
        'generator-model',
        t('errors:generatorModel', { provider: this.provider }),
      );
    const headers = { Authorization: `Key ${apiKey}`, 'Content-Type': 'application/json' };
    const [first] = input.references;
    const body = {
      prompt: media.prompt,
      aspect_ratio: input.format.aspect,
      ...(media.seconds ? { duration: String(Math.round(media.seconds)) } : {}),
      // Первый образец — начальный кадр: image_url у Veo и Flux, start_image_url у Kling 3
      ...(first
        ? {
            image_url: dataUri(first.mime, first.data),
            start_image_url: dataUri(first.mime, first.data),
          }
        : {}),
      ...(input.video ? { video_url: dataUri(input.video.mime, input.video.data) } : {}),
      ...(input.audio ? { audio_url: dataUri(input.audio.mime, input.audio.data) } : {}),
      ...(input.references.length > 1
        ? { image_urls: input.references.map(ref => dataUri(ref.mime, ref.data)) }
        : {}),
      ...generator.params,
    };
    const submitted = submitSchema.parse(
      await json(
        await request(
          `${QUEUE}/${generator.model}`,
          { method: 'POST', headers, body: JSON.stringify(body), signal },
          this.provider,
        ),
      ),
    );
    const deadline = Date.now() + WAIT_MS;
    for (;;) {
      const status = statusSchema.parse(
        await json(await request(submitted.status_url, { headers, signal }, this.provider)),
      );
      if (status.status === 'COMPLETED') break;
      if (Date.now() > deadline)
        throw new DomainError(
          'generator-timeout',
          t('errors:generatorTimeout', { provider: this.provider }),
        );
      await pause(POLL_MS, signal);
    }
    const result = resultSchema.parse(
      await json(await request(submitted.response_url, { headers, signal }, this.provider)),
    );
    const file =
      result.images?.[0] ?? result.image ?? result.video ?? result.audio ?? result.audio_file;
    if (!file)
      throw new DomainError(
        'generator-empty',
        t('errors:generatorEmpty', { provider: this.provider }),
      );
    return {
      data: await download(file.url, signal, this.provider),
      extension: extensionOf(file.url, FALLBACK_EXTENSION[media.kind]),
    };
  }
}
