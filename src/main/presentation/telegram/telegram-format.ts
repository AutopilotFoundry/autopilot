import type { ProjectSummary } from '@shared/api';
import type { IterationRecord, LoopPhase } from '@shared/loop';
import type { ProjectReport } from '@shared/report';

import { escapeHtml } from '../../platform/telegram/telegram-client';
import type { InlineButton, OutgoingMessage } from '../../platform/telegram/telegram-client';

// Тексты и кнопки бота. Данные кнопок: «действие:id проекта[:аргумент]», Telegram ограничивает их 64 байтами
const PHASES: Record<LoopPhase, { icon: string; text: string }> = {
  stopped: { icon: '⚪️', text: 'остановлен' },
  starting: { icon: '🟡', text: 'запускается' },
  working: { icon: '🟢', text: 'работает' },
  verifying: { icon: '🔵', text: 'проверка' },
  fixing: { icon: '🟠', text: 'починка' },
  'rolling-back': { icon: '🟠', text: 'откат' },
  'idle-pause': { icon: '⏸', text: 'пауза' },
  'fail-pause': { icon: '⏸', text: 'пауза после отката' },
  'waiting-limit': { icon: '⏳', text: 'ждёт сброса лимита' },
  'waiting-schedule': { icon: '🌙', text: 'ждёт рабочего окна' },
  'waiting-power': { icon: '🔌', text: 'ждёт зарядки' },
  stopping: { icon: '🟡', text: 'останавливается' },
};

const WAITING: LoopPhase[] = [
  'idle-pause',
  'fail-pause',
  'waiting-limit',
  'waiting-schedule',
  'waiting-power',
];

// Список проектов: у каждого статус, текущая задача и очередь — понятно без захода в карточку
export function projectsMessage(
  projects: ProjectSummary[],
  target: 'card' | 'backlog' = 'card',
): OutgoingMessage {
  if (projects.length === 0)
    return {
      text: '📋 <b>Проекты</b>\n\nПока пусто. Заведи первый проект в приложении — он сразу появится здесь.',
    };
  const blocks = projects.map(project => {
    const phase = PHASES[project.status.phase];
    const lines = [`${phase.icon} <b>${escapeHtml(project.name)}</b> · ${phase.text}`];
    const task = currentTask(project);
    if (task) lines.push(`<i>${escapeHtml(cut(task, 90))}</i>`);
    lines.push(`🗺 ${tasksCount(project.openTasks)}`);
    return lines.join('\n');
  });
  const title = target === 'backlog' ? '🗺 <b>Бэклог</b> · какого проекта?' : '📋 <b>Проекты</b>';
  return {
    text: [title, '', blocks.join('\n\n')].join('\n'),
    buttons: chunk(
      projects.map(project => ({
        text: `${PHASES[project.status.phase].icon} ${project.name}`,
        data: `${target === 'backlog' ? 'bl' : 'card'}:${project.id}`,
      })),
      2,
    ),
  };
}

// Карточка проекта — пульт: статус, текущая задача цитатой, очередь, внизу кнопки. Обновляется на месте
export function projectCard(
  project: ProjectSummary,
  notice?: string,
  single = false,
): OutgoingMessage {
  const status = project.status;
  const phase = PHASES[status.phase];
  const stopping =
    status.stopRequested && status.phase !== 'stopped'
      ? ' · <i>остановится после итерации</i>'
      : '';
  const lines = [`${phase.icon} <b>${escapeHtml(project.name)}</b> · ${phase.text}${stopping}`];
  if (status.iteration !== null && status.phase !== 'stopped') {
    const quote = [
      `<b>№${status.iteration}</b> · ${status.task ? escapeHtml(cut(status.task, 220)) : 'планирует бэклог'}`,
    ];
    if (status.activeTool)
      quote.push(
        `<code>${escapeHtml(cut(`${status.activeTool.tool} ${status.activeTool.text}`, 80))}</code>`,
      );
    lines.push(`<blockquote>${quote.join('\n')}</blockquote>`);
  } else if (project.nextTask) {
    lines.push(`<blockquote>Следующая: ${escapeHtml(cut(project.nextTask, 200))}</blockquote>`);
  }
  if (status.resumeAt && WAITING.includes(status.phase))
    lines.push(`⏱ продолжит в <b>${time(status.resumeAt)}</b>`);
  if (status.phase === 'stopped' && status.message)
    lines.push(`<i>${escapeHtml(cut(status.message, 200))}</i>`);
  const facts = [`🗺 ${tasksCount(project.openTasks)}`];
  if (project.lastIteration && project.lastIteration.outcome !== 'running') {
    const last = OUTCOME_TEXT[project.lastIteration.outcome];
    facts.push(`${last.icon} последняя: ${last.text}`);
  }
  lines.push(facts.join('  ·  '));
  if (project.configError) lines.push(`⚠️ ${escapeHtml(cut(project.configError, 200))}`);
  lines.push(
    notice ? `\n✔︎ ${escapeHtml(notice)}` : `<i>обновлено ${time(new Date().toISOString())}</i>`,
  );
  return { text: lines.join('\n'), buttons: cardButtons(project, single) };
}

function currentTask(project: ProjectSummary): string | null {
  if (project.status.phase !== 'stopped' && project.status.iteration !== null)
    return `№${project.status.iteration} · ${project.status.task ?? 'планирует бэклог'}`;
  return project.nextTask ? `следующая: ${project.nextTask}` : null;
}

export function tasksCount(count: number): string {
  if (count === 0) return 'бэклог пуст';
  const mod10 = count % 10;
  const mod100 = count % 100;
  const word =
    mod10 === 1 && mod100 !== 11
      ? 'задача'
      : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)
        ? 'задачи'
        : 'задач';
  return `${count} ${word} в очереди`;
}

// Главное действие — первым рядом, разделы — вторым, служебное — внизу. Кнопки «Все проекты» нет, если проект один
function cardButtons(project: ProjectSummary, single: boolean): InlineButton[][] {
  const id = project.id;
  const status = project.status;
  const rows: InlineButton[][] = [];
  if (status.phase === 'stopped') {
    rows.push([
      { text: '▶️ Запустить', data: `run:${id}` },
      { text: '🧭 Спланировать', data: `plan:${id}` },
    ]);
  } else {
    rows.push(
      status.stopRequested
        ? [{ text: '↩️ Не останавливать', data: `keep:${id}` }]
        : [
            { text: '⏸ После итерации', data: `stop:${id}` },
            { text: '⏹ Стоп…', data: `halt:${id}` },
          ],
    );
    if (WAITING.includes(status.phase)) rows.push([{ text: '⏩ Не ждать', data: `wake:${id}` }]);
    else if (status.iteration !== null)
      rows.push([{ text: '⏭ Пропустить итерацию', data: `skip:${id}` }]);
  }
  rows.push([
    { text: `🗺 Бэклог${project.openTasks > 0 ? ` · ${project.openTasks}` : ''}`, data: `bl:${id}` },
    { text: '📜 Журнал', data: `log:${id}` },
    { text: '📊 Отчёт', data: `rep:${id}` },
  ]);
  rows.push([
    { text: '✍️ Указание', data: `note:${id}` },
    { text: '📌 Указания', data: `nl:${id}` },
  ]);
  rows.push([
    ...(single ? [] : [{ text: '‹ Проекты', data: 'list' }]),
    { text: '🔄 Обновить', data: `card:${id}` },
  ]);
  return rows;
}

export function haltConfirm(project: ProjectSummary): OutgoingMessage {
  return {
    text: `<b>${escapeHtml(project.name)}</b> · остановить сейчас?\n\nСессия агента оборвётся. Правки текущей итерации можно оставить в рабочих папках или откатить.`,
    buttons: [
      [
        { text: 'Оставить правки', data: `now:${project.id}` },
        { text: 'Откатить правки', data: `rev:${project.id}` },
      ],
      [{ text: '‹ Назад', data: `card:${project.id}` }],
    ],
  };
}

export function reportRanges(project: ProjectSummary): OutgoingMessage {
  return {
    text: `📊 <b>${escapeHtml(project.name)}</b> · отчёт за какой период?`,
    buttons: [
      [
        { text: 'Последний запуск', data: `rr:${project.id}:last-run` },
        { text: 'Сутки', data: `rr:${project.id}:24h` },
        { text: 'Неделя', data: `rr:${project.id}:7d` },
      ],
      [{ text: '‹ Назад', data: `card:${project.id}` }],
    ],
  };
}

const RANGE_TEXT: Record<ProjectReport['range'], string> = {
  'since-last': 'с прошлого просмотра',
  'last-run': 'последний запуск',
  '24h': 'за сутки',
  '7d': 'за неделю',
};

// Отчёт: цифры наверху, списки свёрнуты в раскрывающиеся цитаты — чат не превращается в полотно
export function reportText(name: string, report: ProjectReport): string {
  const head = `📊 <b>${escapeHtml(name)}</b> · ${RANGE_TEXT[report.range]}`;
  if (report.iterations === 0) return `${head}\nИтераций не было.`;
  const lines = [
    head,
    `✅ ${report.outcomes.committed}   ↩️ ${report.outcomes['rolled-back']}   🗺 ${report.outcomes['backlog-updated']}   ⏱ ${duration(report.workMs)}${report.costUsd > 0 ? `   💵 $${report.costUsd.toFixed(2)}` : ''}`,
  ];
  if (report.summary)
    lines.push(expandable(report.summary.text.replace(/\*\*/g, '').replace(/`/g, '')));
  else {
    if (report.doneTasks.length > 0)
      lines.push(
        `<b>Готово</b>${expandable(report.doneTasks.map(task => `• ${cut(task, 140)}`).join('\n'))}`,
      );
    if (report.rollbacks.length > 0)
      lines.push(
        `<b>Откаты</b>${expandable(report.rollbacks.map(rollback => `№${rollback.number} ${cut(rollback.task ?? '', 80)}\n   ${cut(firstLine(rollback.reason), 160)}`).join('\n'))}`,
      );
  }
  lines.push(`Дальше: ${report.nextTask ? escapeHtml(cut(report.nextTask, 140)) : 'бэклог пуст'}`);
  return lines.join('\n');
}

// Свёрнутая цитата Telegram: первая пара строк видна, остальное раскрывается нажатием
export function expandable(text: string): string {
  return `<blockquote expandable>${escapeHtml(text.trim())}</blockquote>`;
}

const OUTCOME_TEXT: Record<IterationRecord['outcome'], { icon: string; text: string }> = {
  running: { icon: '🟢', text: 'идёт' },
  committed: { icon: '✅', text: 'готово' },
  'backlog-updated': { icon: '🗺', text: 'бэклог обновлён' },
  empty: { icon: '⚪️', text: 'без изменений' },
  'rolled-back': { icon: '↩️', text: 'откат' },
  interrupted: { icon: '⏹', text: 'прервана' },
};

// Итог итерации: что за задача, чем кончилась и в одну строку — коммиты, время, расход, агент
export function iterationMessage(projectName: string, iteration: IterationRecord): OutgoingMessage {
  const outcome = OUTCOME_TEXT[iteration.outcome];
  const lines = [
    `${outcome.icon} <b>${escapeHtml(projectName)}</b> · №${iteration.number} ${outcome.text}`,
  ];
  if (iteration.task) lines.push(escapeHtml(cut(iteration.task, 200)));
  const facts: string[] = [];
  if (iteration.commits.length > 0) facts.push(`${iteration.commits.length} коммит.`);
  if (iteration.finishedAt)
    facts.push(duration(Date.parse(iteration.finishedAt) - Date.parse(iteration.startedAt)));
  if (iteration.costUsd !== null && iteration.costUsd > 0)
    facts.push(`$${iteration.costUsd.toFixed(2)}`);
  facts.push(escapeHtml(iteration.agent ?? iteration.model));
  lines.push(`<i>${facts.join(' · ')}</i>`);
  if (iteration.outcome === 'rolled-back' && iteration.reason)
    lines.push(expandable(iteration.reason));
  return {
    text: lines.join('\n'),
    buttons: [[{ text: '📋 Открыть проект', data: `open:${iteration.projectId}` }]],
  };
}

export function chunk<T>(items: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let index = 0; index < items.length; index += size)
    rows.push(items.slice(index, index + size));
  return rows;
}

export function cut(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

function firstLine(text: string): string {
  return text.split('\n').find(line => line.trim()) ?? '';
}

function time(iso: string): string {
  return new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

export function duration(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} мин`;
  return `${Math.floor(minutes / 60)} ч ${minutes % 60} мин`;
}
