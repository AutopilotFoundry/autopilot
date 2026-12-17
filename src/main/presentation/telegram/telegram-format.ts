import type { ProjectSummary } from '@shared/api';
import { iterationRole, iterationTitle, KIND_EMOJI, kindLabel } from '@shared/iteration-labels';
import type { IterationRecord, LoopPhase, MergeEntryView, SlotStatus } from '@shared/loop';
import type { ProjectReport } from '@shared/report';

import { escapeHtml } from '../../platform/telegram/telegram-client';
import type { InlineButton, OutgoingMessage } from '../../platform/telegram/telegram-client';
import { formatTime, t } from '../../shared/i18n';

// Тексты и кнопки бота. Данные кнопок: «действие:id проекта[:аргумент]», Telegram ограничивает их 64 байтами
const PHASE_ICONS: Record<LoopPhase, string> = {
  stopped: '⚪️',
  starting: '🟡',
  working: '🟢',
  verifying: '🔵',
  fixing: '🟠',
  'rolling-back': '🟠',
  'idle-pause': '⏸',
  'fail-pause': '⏸',
  'waiting-limit': '⏳',
  'waiting-schedule': '🌙',
  'waiting-power': '🔌',
  'waiting-check': '👀',
  stopping: '🟡',
};

function phaseOf(phase: LoopPhase): { icon: string; text: string } {
  return { icon: PHASE_ICONS[phase], text: t(`telegram:phase.${phase}`) };
}

const WAITING: LoopPhase[] = [
  'idle-pause',
  'fail-pause',
  'waiting-limit',
  'waiting-schedule',
  'waiting-power',
  'waiting-check',
];

// Список проектов: у каждого статус, текущая задача и очередь — понятно без захода в карточку
export function projectsMessage(
  projects: ProjectSummary[],
  target: 'card' | 'backlog' = 'card',
): OutgoingMessage {
  if (projects.length === 0)
    return {
      text: t('telegram:projects.empty'),
    };
  const blocks = projects.map(project => {
    const phase = phaseOf(project.status.phase);
    const lines = [`${phase.icon} <b>${escapeHtml(project.name)}</b> · ${phase.text}`];
    const task = currentTask(project);
    if (task) lines.push(`<i>${escapeHtml(cut(task, 90))}</i>`);
    lines.push(`🗺 ${tasksCount(project.openTasks)}`);
    return lines.join('\n');
  });
  const title =
    target === 'backlog' ? t('telegram:projects.backlogTitle') : t('telegram:projects.title');
  return {
    text: [title, '', blocks.join('\n\n')].join('\n'),
    buttons: chunk(
      projects.map(project => ({
        text: `${phaseOf(project.status.phase).icon} ${project.name}`,
        data: `${target === 'backlog' ? 'bl' : 'card'}:${project.id}`,
      })),
      2,
    ),
  };
}

// Карточка проекта — пульт. Блоки через пустую строку: статус; кто сейчас работает и над чем; что дальше и
// очередь; служебная строка. Обновляется на месте
// Карточка проекта. merges — очередь слияния параллельной работы: ветки, которым нужен человек, получают кнопки
export function projectCard(
  project: ProjectSummary,
  notice?: string,
  single = false,
  merges: MergeEntryView[] = [],
): OutgoingMessage {
  const status = project.status;
  const phase = phaseOf(status.phase);
  const stopping =
    status.stopRequested && status.phase !== 'stopped' ? t('telegram:card.stopping') : '';
  const blocks: string[] = [
    `${phase.icon} <b>${escapeHtml(project.name)}</b> · ${phase.text}${stopping}`,
  ];
  if (status.slots.length > 0) {
    blocks.push([t('telegram:card.slots'), ...status.slots.map(slot => slotLine(slot))].join('\n'));
  } else if (status.iteration !== null && status.phase !== 'stopped') {
    const kind = status.kind ?? 'task';
    const work = [
      `${KIND_EMOJI[kind]} <b>${t('desktop:tray.iteration', { number: status.iteration })}</b> · ${kindLabel(kind)}`,
      `<blockquote>${status.task ? escapeHtml(cut(status.task, 220)) : t('telegram:card.planning')}</blockquote>`,
    ];
    if (status.activeTool)
      work.push(
        `⚙️ <code>${escapeHtml(cut(`${status.activeTool.tool} ${status.activeTool.text}`, 80))}</code>`,
      );
    blocks.push(work.join('\n'));
  } else if (project.nextTask) {
    blocks.push(
      `${t('telegram:card.nextTitle')}\n<blockquote>${escapeHtml(cut(project.nextTask.title, 200))}</blockquote>`,
    );
  }
  if (merges.length > 0)
    blocks.push(
      [
        t('telegram:card.merges', { count: merges.length }),
        ...merges.slice(0, MERGES_SHOWN).map(entry => mergeLine(entry)),
      ].join('\n'),
    );
  const facts: string[] = [];
  if (status.resumeAt && WAITING.includes(status.phase))
    facts.push(t('telegram:card.resumeAt', { time: time(status.resumeAt) }));
  if (status.phase === 'stopped' && status.message)
    facts.push(`<i>${escapeHtml(cut(status.message, 200))}</i>`);
  facts.push(`🗺 ${tasksCount(project.openTasks)}`);
  if (project.lastIteration && project.lastIteration.outcome !== 'running') {
    const last = outcomeOf(project.lastIteration.outcome);
    facts.push(`${last.icon} ${t('telegram:card.last', { outcome: last.text })}`);
  }
  if (project.configError) facts.push(`⚠️ ${escapeHtml(cut(project.configError, 200))}`);
  blocks.push(facts.join('\n'));
  blocks.push(
    notice
      ? `✔︎ ${escapeHtml(notice)}`
      : `<i>${t('telegram:card.updated', { time: time(new Date().toISOString()) })}</i>`,
  );
  return { text: blocks.join('\n\n'), buttons: cardButtons(project, single, merges) };
}

// Сколько веток очереди слияния показывает карточка; остальные — в окне приложения
const MERGES_SHOWN = 5;

// Слот одной строкой: номер, вид работы и задача или «свободен»
function slotLine(slot: SlotStatus): string {
  if (slot.iteration === null) return t('telegram:card.slotIdle', { slot: slot.slot });
  const kind = slot.kind ?? 'task';
  return t('telegram:card.slotBusy', {
    slot: slot.slot,
    icon: KIND_EMOJI[kind],
    number: slot.iteration,
    task: escapeHtml(cut(slot.task ?? kindLabel(kind), 90)),
  });
}

const MERGE_ICONS: Record<MergeEntryView['step'], string> = {
  queued: '⏳',
  rebasing: '🔁',
  resolving: '🧩',
  verifying: '🧪',
  awaiting: '🙋',
  merging: '🔀',
  failed: '⚠️',
};

function mergeLine(entry: MergeEntryView): string {
  return `${MERGE_ICONS[entry.step]} ${escapeHtml(cut(entry.title, 70))} · <i>${t(`progress:merge.step.${entry.step}`)}</i>`;
}

// Метка ветки в кнопке: начало id задачи, чтобы кнопка из старой карточки не задела другую ветку
export function mergeTag(entry: MergeEntryView): string {
  return (entry.itemId ?? entry.id).slice(0, 8);
}

function currentTask(project: ProjectSummary): string | null {
  if (project.status.phase !== 'stopped' && project.status.iteration !== null)
    return `${KIND_EMOJI[project.status.kind ?? 'task']} ${t('desktop:tray.iteration', { number: project.status.iteration })} · ${project.status.task ?? t('telegram:card.planning')}`;
  return project.nextTask ? t('telegram:card.nextShort', { task: project.nextTask.title }) : null;
}

export function tasksCount(count: number): string {
  if (count === 0) return t('telegram:backlogEmpty');
  return t('telegram:tasks', { count });
}

// Главное действие — первым рядом, разделы — вторым, служебное — внизу. Кнопки «Все проекты» нет, если проект один
function cardButtons(
  project: ProjectSummary,
  single: boolean,
  merges: MergeEntryView[],
): InlineButton[][] {
  const id = project.id;
  const status = project.status;
  const rows: InlineButton[][] = [];
  if (status.phase === 'stopped') {
    rows.push([
      { text: t('telegram:buttons.run'), data: `run:${id}` },
      { text: t('telegram:buttons.plan'), data: `plan:${id}` },
    ]);
  } else {
    rows.push(
      status.stopRequested
        ? [{ text: t('telegram:buttons.keep'), data: `keep:${id}` }]
        : [
            { text: t('telegram:buttons.stopAfter'), data: `stop:${id}` },
            { text: t('telegram:buttons.halt'), data: `halt:${id}` },
          ],
    );
    if (WAITING.includes(status.phase))
      rows.push([{ text: t('telegram:buttons.wake'), data: `wake:${id}` }]);
    else if (status.slots.length > 0) {
      const busy = status.slots.filter(slot => slot.iteration !== null);
      if (busy.length > 0)
        rows.push(
          busy.map(slot => ({
            text: t('telegram:buttons.skipSlot', { slot: slot.slot }),
            data: `sk:${id}:${slot.slot}`,
          })),
        );
    } else if (status.iteration !== null)
      rows.push([{ text: t('telegram:buttons.skip'), data: `skip:${id}` }]);
  }
  // Ветки, которые ждут человека: слить, повторить или убрать из очереди
  merges.slice(0, MERGES_SHOWN).forEach((entry, index) => {
    if (entry.step === 'awaiting')
      rows.push([
        {
          text: t('telegram:buttons.merge', { title: cut(entry.title, 28) }),
          data: `mg:${id}:${index}:${mergeTag(entry)}`,
        },
      ]);
    if (entry.step === 'failed')
      rows.push([
        {
          text: t('telegram:buttons.mergeRetry', { title: cut(entry.title, 24) }),
          data: `mr:${id}:${index}:${mergeTag(entry)}`,
        },
        { text: t('telegram:buttons.mergeDrop'), data: `md:${id}:${index}:${mergeTag(entry)}` },
      ]);
  });
  rows.push([
    {
      text: `${t('telegram:buttons.backlog')}${project.openTasks > 0 ? ` · ${project.openTasks}` : ''}`,
      data: `bl:${id}`,
    },
    { text: t('telegram:buttons.log'), data: `log:${id}` },
    { text: t('telegram:buttons.report'), data: `rep:${id}` },
  ]);
  rows.push([
    { text: t('telegram:buttons.note'), data: `note:${id}` },
    { text: t('telegram:buttons.notes'), data: `nl:${id}` },
  ]);
  rows.push([
    ...(single ? [] : [{ text: t('telegram:buttons.projects'), data: 'list' }]),
    { text: t('telegram:buttons.refresh'), data: `card:${id}` },
  ]);
  return rows;
}

export function haltConfirm(project: ProjectSummary): OutgoingMessage {
  return {
    text: t('telegram:halt', { project: escapeHtml(project.name) }),
    buttons: [
      [
        { text: t('telegram:buttons.keepChanges'), data: `now:${project.id}` },
        { text: t('telegram:buttons.revertChanges'), data: `rev:${project.id}` },
      ],
      [{ text: t('telegram:buttons.back'), data: `card:${project.id}` }],
    ],
  };
}

export function reportRanges(project: ProjectSummary): OutgoingMessage {
  return {
    text: t('telegram:reportRange', { project: escapeHtml(project.name) }),
    buttons: [
      [
        { text: t('telegram:buttons.lastRun'), data: `rr:${project.id}:last-run` },
        { text: t('telegram:buttons.day'), data: `rr:${project.id}:24h` },
        { text: t('telegram:buttons.week'), data: `rr:${project.id}:7d` },
      ],
      [{ text: t('telegram:buttons.back'), data: `card:${project.id}` }],
    ],
  };
}

// Отчёт: цифры наверху, списки свёрнуты в раскрывающиеся цитаты — чат не превращается в полотно
export function reportText(name: string, report: ProjectReport): string {
  const head = `📊 <b>${escapeHtml(name)}</b> · ${t(`telegram:range.${report.range}`)}`;
  if (report.iterations === 0) return `${head}\n${t('telegram:report.none')}`;
  const lines = [
    head,
    `✅ ${report.outcomes.committed}   ↩️ ${report.outcomes['rolled-back']}   🗺 ${report.outcomes['backlog-updated']}   ⏱ ${duration(report.workMs)}${report.costUsd > 0 ? `   💵 $${report.costUsd.toFixed(2)}` : ''}`,
  ];
  if (report.summary)
    lines.push(expandable(report.summary.text.replace(/\*\*/g, '').replace(/`/g, '')));
  else {
    if (report.doneTasks.length > 0)
      lines.push(
        `${t('telegram:report.done')}${expandable(report.doneTasks.map(task => `• ${cut(task, 140)}`).join('\n'))}`,
      );
    if (report.rollbacks.length > 0)
      lines.push(
        `${t('telegram:report.rollbacks')}${expandable(report.rollbacks.map(rollback => `${t('desktop:tray.iteration', { number: rollback.number })} ${cut(rollback.task ?? '', 80)}\n   ${cut(firstLine(rollback.reason), 160)}`).join('\n'))}`,
      );
  }
  lines.push(
    t('telegram:report.next', {
      task: report.nextTask ? escapeHtml(cut(report.nextTask, 140)) : t('telegram:backlogEmpty'),
    }),
  );
  return lines.join('\n\n');
}

// Свёрнутая цитата Telegram: первая пара строк видна, остальное раскрывается нажатием
export function expandable(text: string): string {
  return `<blockquote expandable>${escapeHtml(text.trim())}</blockquote>`;
}

const OUTCOME_ICONS: Record<IterationRecord['outcome'], string> = {
  running: '🟢',
  committed: '✅',
  'backlog-updated': '🗺',
  empty: '⚪️',
  'rolled-back': '↩️',
  interrupted: '⏹',
};

function outcomeOf(outcome: IterationRecord['outcome']): { icon: string; text: string } {
  return { icon: OUTCOME_ICONS[outcome], text: t(`telegram:outcome.${outcome}`) };
}

// Итог итерации блоками: итог; кто работал (вид, роль подзадачи) и над чем; факты одной строкой; причина
export function iterationMessage(projectName: string, iteration: IterationRecord): OutgoingMessage {
  const outcome = outcomeOf(iteration.outcome);
  const blocks = [
    `${outcome.icon} <b>${escapeHtml(projectName)}</b> · ${t('telegram:iteration.title', { number: iteration.number, outcome: outcome.text })}`,
  ];
  const what = [`${KIND_EMOJI[iteration.kind]} <i>${escapeHtml(iterationRole(iteration))}</i>`];
  const title = iterationTitle(iteration);
  what.push(`<b>${escapeHtml(cut(title.text, 200))}</b>`);
  if (iteration.work?.subtask) what.push(`↳ ${escapeHtml(cut(iteration.work.itemTitle, 160))}`);
  blocks.push(what.join('\n'));
  const facts: string[] = [];
  if (iteration.finishedAt)
    facts.push(`⏱ ${duration(Date.parse(iteration.finishedAt) - Date.parse(iteration.startedAt))}`);
  if (iteration.costUsd !== null && iteration.costUsd > 0)
    facts.push(`💵 $${iteration.costUsd.toFixed(2)}`);
  if (iteration.commits.length > 0)
    facts.push(`📦 ${t('telegram:iteration.commits', { count: iteration.commits.length })}`);
  if (iteration.fixAttempts > 0)
    facts.push(`🔧 ${t('telegram:iteration.fixes', { count: iteration.fixAttempts })}`);
  facts.push(`🤖 ${escapeHtml(iteration.agent ?? iteration.model)}`);
  blocks.push(facts.join('  ·  '));
  if (iteration.reason && iteration.outcome !== 'committed')
    blocks.push(
      `${iteration.outcome === 'rolled-back' ? t('telegram:iteration.whyRollback') : t('telegram:iteration.reason')}${expandable(iteration.reason)}`,
    );
  if (iteration.failedBranch)
    blocks.push(
      t('telegram:iteration.failedBranch', { branch: escapeHtml(iteration.failedBranch) }),
    );
  return {
    text: blocks.join('\n\n'),
    buttons: [[{ text: t('telegram:buttons.openProject'), data: `open:${iteration.projectId}` }]],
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
  return formatTime(new Date(iso));
}

export function duration(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 60) return t('telegram:duration.minutes', { minutes });
  return t('telegram:duration.hours', { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
}
