import { AUTOPILOT_DOWNLOAD_URL, AUTOPILOT_REPOSITORY } from '@shared/brand';
import { INTL_TAGS, NAMESPACES } from '@shared/i18n';
import type { Locale } from '@shared/i18n';
import type { ProjectReport, ReportRange } from '@shared/report';

import { duration, usd } from './format';
import { i18nInstance, t } from './i18n';

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;
const BADGE_COLOR = '1f8a52';
// Шрифт и начертания окна (fonts.css грузит Golos Text 400–700): карточка набрана тем же
const FONT = '"Golos Text", system-ui, sans-serif';
const FONT_FACES = ['400', '500', '600'].map(weight => `${weight} 32px "Golos Text"`);
const PAD = 80;

// Цвета карточки — почти чёрный фон, белый и серый текст, изумруд только в знаке и точке: картинка уходит за
// пределы приложения и от темы окна не зависит
const C = {
  bg: '#09090a',
  glow: 'rgba(56, 168, 104, 0.16)',
  emeraldFrom: '#38a868',
  emeraldTo: '#1a5a33',
  silver: '#e8eae9',
  text: '#f5f5f4',
  dim: '#71717a',
  hairline: 'rgba(255, 255, 255, 0.08)',
};

// Знак Autopilot в сетке 100×100: буква A носом вверх и шеврон набора высоты вместо перекладины
const MARK_GLYPH = 'M50 14 L86 84 L69 84 L50 46 L31 84 L14 84 Z';
const MARK_CHEVRON = 'M41 79 L50 70 L59 79';

export interface ShareNumbers {
  tasks: number;
  commits: number;
  // Доля принятых итераций среди принятых и откаченных, в процентах; null — ни тех, ни других
  greenRate: number | null;
  workMs: number;
  costUsd: number;
}

export function reportNumbers(report: ProjectReport): ShareNumbers {
  return {
    tasks: report.doneTasks.length,
    commits: report.commits.reduce((sum, group) => sum + group.subjects.length, 0),
    greenRate: greenRate(report.outcomes.committed, report.outcomes['rolled-back']),
    workMs: report.workMs,
    costUsd: report.costUsd,
  };
}

export function greenRate(committed: number, rolledBack: number): number | null {
  const total = committed + rolledBack;
  return total === 0 ? null : Math.round((committed / total) * 100);
}

// Бейдж shields.io: в его пути дефис и подчёркивание — разделители, их удваивают
export function badgeMarkdown(value: string): string {
  const part = (text: string): string =>
    encodeURIComponent(text.replaceAll('-', '--').replaceAll('_', '__'));
  const image = `https://img.shields.io/badge/${part('Autopilot')}-${part(value)}-${BADGE_COLOR}`;
  return `[![Autopilot](${image})](${AUTOPILOT_DOWNLOAD_URL})`;
}

export interface ShareCardInput {
  project: string;
  range: ReportRange;
  numbers: ShareNumbers;
  showCost: boolean;
  // Язык карточки: человек выбирает его отдельно от языка окна, под ту аудиторию, которой делится
  locale: Locale;
}

// Начертания карточки загружаются до рисования: canvas не ждёт шрифт сам и рисует запасным
export async function loadCardFonts(): Promise<void> {
  await Promise.all(FONT_FACES.map(face => document.fonts.load(face, 'Aa Яя 0123')));
}

// Карточка результата 1200×630 (размер превью ссылок в соцсетях) в духе минималистичных карточек продуктов:
// знак и имя сверху, двухтоновый заголовок, три показателя без рамок, контекст и ссылка мелко внизу
export function drawShareCard(canvas: HTMLCanvasElement, input: ShareCardInput): void {
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const tr = i18nInstance().getFixedT(input.locale, NAMESPACES);
  drawBackground(ctx);

  // Знак и имя читаются и в ленте, где карточку ужимают до трети ширины
  drawMark(ctx, PAD, PAD - 6, 52);
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.text;
  ctx.font = `600 32px ${FONT}`;
  ctx.letterSpacing = '-0.6px';
  ctx.fillText('Autopilot', PAD + 68, PAD + 21);
  ctx.textBaseline = 'alphabetic';

  // Заголовок в две строки: белым что сделано, серым — что человек при этом не делал
  ctx.font = `600 84px ${FONT}`;
  ctx.letterSpacing = '-3.5px';
  ctx.fillStyle = C.text;
  ctx.fillText(
    fit(ctx, tr('stats:share.headline', { count: input.numbers.tasks }), CARD_WIDTH - PAD * 2),
    PAD - 4,
    300,
  );
  ctx.fillStyle = C.dim;
  ctx.fillText(fit(ctx, tr('stats:share.brag'), CARD_WIDTH - PAD * 2), PAD - 4, 396);

  // Показатели строкой: значение и подпись, между ними воздух, без рамок
  let x = PAD;
  for (const item of readouts(input, tr)) {
    ctx.letterSpacing = '-0.5px';
    ctx.font = `500 30px ${FONT}`;
    ctx.fillStyle = C.text;
    ctx.fillText(item.value, x, 486);
    const valueWidth = ctx.measureText(item.value).width;
    ctx.letterSpacing = '0px';
    ctx.font = `400 18px ${FONT}`;
    ctx.fillStyle = C.dim;
    ctx.fillText(item.label, x, 516);
    x += Math.max(valueWidth, ctx.measureText(item.label).width) + 64;
  }

  // Низ: проект и период слева; справа ссылка и кнопка-призыв, как на карточках продуктов; над ними тонкая черта
  ctx.fillStyle = C.hairline;
  ctx.fillRect(PAD, 552, CARD_WIDTH - PAD * 2, 1);
  const row = 590;
  ctx.font = `400 17px ${FONT}`;
  ctx.fillStyle = C.dim;
  ctx.textBaseline = 'middle';
  ctx.fillText(`${input.project} · ${tr(`stats:range.${input.range}`).toLowerCase()}`, PAD, row);
  ctx.font = `600 17px ${FONT}`;
  const cta = `${tr('stats:share.cta')}  →`;
  const ctaWidth = ctx.measureText(cta).width + 40;
  const ctaX = CARD_WIDTH - PAD - ctaWidth;
  ctx.fillStyle = C.text;
  ctx.fill(roundRectPath(ctaX, row - 21, ctaWidth, 42, 21));
  ctx.fillStyle = C.bg;
  ctx.fillText(cta, ctaX + 20, row + 1);
  ctx.font = `400 17px ${FONT}`;
  ctx.fillStyle = C.dim;
  ctx.textAlign = 'right';
  ctx.fillText(AUTOPILOT_REPOSITORY.replace('https://', ''), ctaX - 20, row);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

function readouts(input: ShareCardInput, tr: typeof t): { value: string; label: string }[] {
  const { numbers } = input;
  return [
    {
      value: String(numbers.commits),
      label: tr('stats:share.commits', { count: numbers.commits }),
    },
    ...(numbers.greenRate === null
      ? []
      : [{ value: `${numbers.greenRate}%`, label: tr('stats:share.green') }]),
    { value: duration(numbers.workMs, tr), label: tr('stats:share.worked') },
    ...(input.showCost
      ? [{ value: usd(numbers.costUsd, INTL_TAGS[input.locale]), label: tr('stats:share.cost') }]
      : []),
  ];
}

// Почти чёрный фон, мягкое изумрудное свечение справа сверху и точечная сетка, которая гаснет к краям
function drawBackground(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  const glow = ctx.createRadialGradient(CARD_WIDTH - 120, -60, 0, CARD_WIDTH - 120, -60, 760);
  glow.addColorStop(0, C.glow);
  glow.addColorStop(1, 'rgba(56, 168, 104, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  for (let x = 24; x < CARD_WIDTH; x += 32) {
    for (let y = 24; y < CARD_HEIGHT; y += 32) {
      const fade = Math.hypot((x - CARD_WIDTH) / CARD_WIDTH, y / CARD_HEIGHT);
      const alpha = Math.max(0, 0.09 - fade * 0.075);
      if (alpha <= 0.004) continue;
      ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
      ctx.fillRect(x, y, 1.5, 1.5);
    }
  }
  // Тонкая светлая кромка сверху, как у стеклянной панели
  const edge = ctx.createLinearGradient(0, 0, CARD_WIDTH, 0);
  edge.addColorStop(0, 'rgba(255, 255, 255, 0)');
  edge.addColorStop(0.7, 'rgba(255, 255, 255, 0.14)');
  edge.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, CARD_WIDTH, 1);
}

function drawMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  const tile = ctx.createLinearGradient(0, 0, 100, 100);
  tile.addColorStop(0, C.emeraldFrom);
  tile.addColorStop(1, C.emeraldTo);
  ctx.fillStyle = tile;
  ctx.fill(roundRectPath(0, 0, 100, 100, 24));
  ctx.fillStyle = C.silver;
  ctx.fill(new Path2D(MARK_GLYPH));
  ctx.strokeStyle = 'rgba(232, 234, 233, 0.45)';
  ctx.lineWidth = 7;
  ctx.lineCap = 'square';
  ctx.stroke(new Path2D(MARK_CHEVRON));
  ctx.restore();
}

// Текст, урезанный многоточием под ширину
function fit(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

function roundRectPath(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): Path2D {
  const path = new Path2D();
  path.roundRect(x, y, width, height, radius);
  return path;
}

export function canvasPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('toBlob'))), 'image/png');
  });
}
