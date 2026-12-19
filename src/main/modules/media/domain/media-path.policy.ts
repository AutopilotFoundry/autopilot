import { extname } from 'node:path';

// Где лежит сгенерированный файл: public/media/<эпизод>/<имя>.<расш>; повторная генерация того же имени
// получает суффикс версии, чтобы прошлый вариант остался для сравнения
export const MEDIA_DIR = 'public/media';

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

export class MediaPathPolicy {
  public path(
    episode: string,
    name: string,
    extension: string,
    taken: (path: string) => boolean,
  ): string {
    for (let version = 1; ; version++) {
      const path = `${MEDIA_DIR}/${episode}/${version === 1 ? name : `${name}-v${version}`}.${extension}`;
      if (!taken(path)) return path;
    }
  }

  // Образец — картинка внутри рабочей папки; null — путь выходит за неё или это не картинка
  public referenceMime(path: string): string | null {
    if (path.split(/[\\/]/).includes('..') || /^([a-zA-Z]:)?[\\/]/.test(path)) return null;
    return MIME[extname(path).toLowerCase()] ?? null;
  }
}
