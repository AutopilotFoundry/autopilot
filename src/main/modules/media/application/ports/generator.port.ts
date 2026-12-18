import type { ContentSettings, GeneratorSettings } from '@shared/content';
import type { MediaRequest } from '@shared/media';

export interface GenerationInput {
  request: MediaRequest;
  generator: GeneratorSettings;
  format: ContentSettings['format'];
  // Образцы картинок: содержимое файлов, а не пути — провайдер получает их в запросе
  references: { name: string; mime: string; data: Buffer }[];
  // Клип и реплика для lipsync: содержимое файлов из рабочей папки
  video: { mime: string; data: Buffer } | null;
  audio: { mime: string; data: Buffer } | null;
  apiKey: string;
  signal: AbortSignal;
}

export interface GenerationOutput {
  data: Buffer;
  // Расширение файла без точки: png, mp4, mp3
  extension: string;
}

// Адаптер провайдера генерации: отправить задание, дождаться результата, вернуть файл
export interface GeneratorPort {
  readonly provider: string;
  generate(input: GenerationInput): Promise<GenerationOutput>;
}

export interface GeneratorRegistryPort {
  find(provider: string): GeneratorPort | null;
}
