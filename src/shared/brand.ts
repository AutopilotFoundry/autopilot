// Где взять Autopilot: ссылки в трейлере коммитов, бейдже README и карточке ночи ведут на последний релиз
export const AUTOPILOT_REPOSITORY = 'https://github.com/autopilot-foundry/autopilot';
export const AUTOPILOT_ISSUES_URL = `${AUTOPILOT_REPOSITORY}/issues/new`;
export const AUTOPILOT_CONTRIBUTING_URL = `${AUTOPILOT_REPOSITORY}/blob/main/CONTRIBUTING.md`;
export const AUTOPILOT_DOWNLOAD_URL = `${AUTOPILOT_REPOSITORY}/releases/latest`;
// Страницы проекта, которые окно открывает по имени: адрес собирает главный процесс, не окно
export const AUTOPILOT_LINKS = {
  repository: AUTOPILOT_REPOSITORY,
  contributing: AUTOPILOT_CONTRIBUTING_URL,
  issues: AUTOPILOT_ISSUES_URL,
} as const;
export type AutopilotLink = keyof typeof AUTOPILOT_LINKS;
export const AUTOPILOT_LINK_NAMES = [
  'repository',
  'contributing',
  'issues',
] as const satisfies readonly AutopilotLink[];

// Куда «Поделиться» отправляет текст поста со ссылкой: окно публикации сервиса, картинку человек прикладывает сам
export const SHARE_TARGETS = ['x', 'linkedin', 'telegram'] as const;
export type ShareTarget = (typeof SHARE_TARGETS)[number];

export function shareUrl(target: ShareTarget, text: string): string {
  const url = encodeURIComponent(AUTOPILOT_REPOSITORY);
  const body = encodeURIComponent(text);
  if (target === 'x') return `https://x.com/intent/post?text=${body}&url=${url}`;
  if (target === 'linkedin') return `https://www.linkedin.com/sharing/share-offsite/?url=${url}`;
  return `https://t.me/share/url?url=${url}&text=${body}`;
}

// Трейлер принятых коммитов: стандартная строка git в конце сообщения, автор коммита не меняется
export const AUTOPILOT_TRAILER = `Shipped-With: Autopilot <${AUTOPILOT_DOWNLOAD_URL}>`;
