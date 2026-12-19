import { DomainError } from '../../../../shared/domain-error';
import { t } from '../../../../shared/i18n';
import type {
  GenerationInput,
  GenerationOutput,
  GeneratorPort,
} from '../../application/ports/generator.port';

import { request } from './http';

const API = 'https://api.elevenlabs.io/v1';
// Голос по умолчанию из библиотеки ElevenLabs, если ни агент, ни настройки его не назвали
const DEFAULT_VOICE = 'JBFqnCBsd6RMkjVDRZzb';

// ElevenLabs: озвучка реплик и музыка по описанию
export class ElevenLabsGenerator implements GeneratorPort {
  public readonly provider = 'elevenlabs';

  public async generate(input: GenerationInput): Promise<GenerationOutput> {
    const { request: media, generator, apiKey, signal } = input;
    const headers = { 'xi-api-key': apiKey, 'Content-Type': 'application/json' };
    if (media.kind === 'voice') {
      const voice = media.voice ?? stringParam(generator.params.voice) ?? DEFAULT_VOICE;
      const response = await request(
        `${API}/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            text: media.prompt,
            model_id: generator.model || 'eleven_multilingual_v2',
          }),
          signal,
        },
        this.provider,
      );
      return { data: Buffer.from(await response.arrayBuffer()), extension: 'mp3' };
    }
    if (media.kind === 'music') {
      const response = await request(
        `${API}/music`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            prompt: media.prompt,
            music_length_ms: Math.round((media.seconds ?? 30) * 1000),
          }),
          signal,
        },
        this.provider,
      );
      return { data: Buffer.from(await response.arrayBuffer()), extension: 'mp3' };
    }
    throw new DomainError(
      'generator-kind',
      t('errors:generatorKind', { provider: this.provider, kind: media.kind }),
    );
  }
}

function stringParam(value: string | number | boolean | undefined): string | null {
  return typeof value === 'string' && value ? value : null;
}
