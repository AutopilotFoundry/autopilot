import { z } from 'zod';

import { v } from './i18n/validation';

// Библиотека видео-проекта: материалы человека, из которых собираются ролики. Файлы лежат в .autopilot/library
// (вне git), перед рендером шаблон копирует их в public/library — композиция берёт их через staticFile()
export const LIBRARY_KINDS = [
  'character',
  'brand',
  'product',
  'footage',
  'background',
  'music',
  'voice',
  'font',
  'other',
] as const;
export type LibraryKind = (typeof LIBRARY_KINDS)[number];

// asset — вставлять в ролик как есть; reference — образец для генератора (облик персонажа, первый кадр);
// style — пример стиля, которому подражать, но не вставлять
export const LIBRARY_USES = ['asset', 'reference', 'style'] as const;
export type LibraryUse = (typeof LIBRARY_USES)[number];

// Какие файлы принимает каждый вид: расширения в нижнем регистре
export const LIBRARY_EXTENSIONS: Record<LibraryKind, readonly string[]> = {
  character: ['png', 'jpg', 'jpeg', 'webp'],
  brand: ['png', 'jpg', 'jpeg', 'webp', 'svg'],
  product: ['png', 'jpg', 'jpeg', 'webp', 'mp4', 'mov', 'webm'],
  footage: ['mp4', 'mov', 'webm', 'png', 'jpg', 'jpeg', 'webp', 'gif'],
  background: ['png', 'jpg', 'jpeg', 'webp', 'mp4', 'webm'],
  music: ['mp3', 'wav', 'm4a', 'aac', 'ogg'],
  voice: ['mp3', 'wav', 'm4a', 'ogg'],
  font: ['ttf', 'otf', 'woff', 'woff2'],
  other: [
    'png',
    'jpg',
    'jpeg',
    'webp',
    'gif',
    'svg',
    'mp4',
    'mov',
    'webm',
    'mp3',
    'wav',
    'm4a',
    'json',
    'txt',
  ],
};

// Футаж бывает большим, но файл идёт в главный процесс одним сообщением
export const MAX_LIBRARY_BYTES = 200 * 1024 * 1024;

// Путь файла внутри библиотеки: <вид>/<имя>.<расш>, без выхода наружу
export const libraryFileSchema = z
  .string()
  .regex(/^[a-z]+\/[\w.-]{1,120}$/, v('libraryFile'))
  .refine(file => !file.includes('..'), v('libraryFile'));

export const libraryItemSchema = z.object({
  file: libraryFileSchema,
  kind: z.enum(LIBRARY_KINDS),
  name: z.string().trim().min(1).max(80),
  // Что на файле и когда его брать: агент читает это описание
  description: z.string().trim().max(1000).default(''),
  use: z.enum(LIBRARY_USES).default('asset'),
  // Рубрики, для которых материал; пусто — для всех
  series: z.array(z.string().trim().min(1)).default([]),
});
export type LibraryItem = z.infer<typeof libraryItemSchema>;

// Файл библиотеки на диске: окно сверяет его с описаниями и открывает по абсолютному пути
export interface LibraryFileInfo {
  file: string;
  bytes: number;
  path: string;
}

// Путь, по которому материал видят композиция и агент в рабочей папке
export const LIBRARY_PUBLIC_DIR = 'public/library';
// Переменная окружения с абсолютным путём библиотеки: шаблон копирует из неё перед рендером
export const LIBRARY_ENV = 'AUTOPILOT_LIBRARY';

export function libraryPublicPath(file: string): string {
  return `${LIBRARY_PUBLIC_DIR}/${file}`;
}

export function extensionOf(file: string): string {
  return file.split('.').pop()?.toLowerCase() ?? '';
}

export function isLibraryImage(file: string): boolean {
  return ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(extensionOf(file));
}

// Вид по расширению для перетащенного файла: картинка без подсказки — other, видео — footage, звук — music
export function guessLibraryKind(file: string): LibraryKind {
  const extension = extensionOf(file);
  if (['mp4', 'mov', 'webm'].includes(extension)) return 'footage';
  if (['mp3', 'wav', 'm4a', 'aac', 'ogg'].includes(extension)) return 'music';
  if (['ttf', 'otf', 'woff', 'woff2'].includes(extension)) return 'font';
  return 'other';
}
