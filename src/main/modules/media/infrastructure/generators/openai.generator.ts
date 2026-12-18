import { z } from 'zod';

import { DomainError } from '../../../../shared/domain-error';
import { t } from '../../../../shared/i18n';
import type {
  GenerationInput,
  GenerationOutput,
  GeneratorPort,
} from '../../application/ports/generator.port';

import { json, request } from './http';

const API = 'https://api.openai.com/v1';
const imageSchema = z.object({ data: z.array(z.object({ b64_json: z.string() })).min(1) });
// Размеры gpt-image по соотношению сторон кадра
const IMAGE_SIZE = { '9:16': '1024x1536', '1:1': '1024x1024', '16:9': '1536x1024' } as const;

// OpenAI: картинки (gpt-image-1, с образцами — через правку) и озвучка (gpt-4o-mini-tts)
export class OpenAiGenerator implements GeneratorPort {
  public readonly provider = 'openai';

  public async generate(input: GenerationInput): Promise<GenerationOutput> {
    switch (input.request.kind) {
      case 'image':
        return this.image(input);
      case 'voice':
        return this.voice(input);
      default:
        throw new DomainError(
          'generator-kind',
          t('errors:generatorKind', { provider: this.provider, kind: input.request.kind }),
        );
    }
  }

  private async image(input: GenerationInput): Promise<GenerationOutput> {
    const { request: media, generator, apiKey, signal } = input;
    const model = generator.model || 'gpt-image-1';
    const size = IMAGE_SIZE[input.format.aspect];
    let response: Response;
    if (input.references.length > 0) {
      const form = new FormData();
      form.set('model', model);
      form.set('prompt', media.prompt);
      form.set('size', size);
      for (const ref of input.references)
        form.append('image[]', new Blob([ref.data], { type: ref.mime }), ref.name);
      response = await request(
        `${API}/images/edits`,
        { method: 'POST', headers: { Authorization: `Bearer ${apiKey}` }, body: form, signal },
        this.provider,
      );
    } else {
      response = await request(
        `${API}/images/generations`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, prompt: media.prompt, size, ...generator.params }),
          signal,
        },
        this.provider,
      );
    }
    const parsed = imageSchema.parse(await json(response));
    return { data: Buffer.from(parsed.data[0]?.b64_json ?? '', 'base64'), extension: 'png' };
  }

  private async voice(input: GenerationInput): Promise<GenerationOutput> {
    const { request: media, generator, apiKey, signal } = input;
    const response = await request(
      `${API}/audio/speech`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: generator.model || 'gpt-4o-mini-tts',
          voice: media.voice ?? 'alloy',
          input: media.prompt,
          response_format: 'mp3',
          ...generator.params,
        }),
        signal,
      },
      this.provider,
    );
    return { data: Buffer.from(await response.arrayBuffer()), extension: 'mp3' };
  }
}
