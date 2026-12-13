import type { ApiResult, ProjectSummary, TelegramIterationEvents } from '@shared/api';
import type { NoteScope } from '@shared/loop';
import { reportRangeSchema } from '@shared/report';

import type { SettingsRepository } from '../../modules/settings';
import { escapeHtml } from '../../platform/telegram/telegram-client';
import type { OutgoingMessage } from '../../platform/telegram/telegram-client';
import type { ApiRouter } from '../ipc/api-router';
import { cut, expandable, haltConfirm, projectCard, projectsMessage, reportRanges, reportText } from './telegram-format';

// Ответ на сообщение: новое сообщение или правка того, под которым нажали кнопку
export interface Reply {
  send(message: OutgoingMessage): Promise<void>;
  update(message: OutgoingMessage): Promise<void>;
  toast(text: string): Promise<void>;
}

export const BOT_COMMANDS = [
  { command: 'status', description: 'Проекты и что они делают' },
  { command: 'run', description: 'Запустить цикл' },
  { command: 'stop', description: 'Остановить после текущей итерации' },
  { command: 'skip', description: 'Прервать итерацию, цикл продолжится' },
  { command: 'plan', description: 'Одна сессия планирования' },
  { command: 'note', description: 'Указание агенту на следующую итерацию' },
  { command: 'steer', description: 'Поправить агента прямо сейчас' },
  { command: 'log', description: 'Последние строки журнала' },
  { command: 'report', description: 'Отчёт за запуск, сутки или неделю' },
  { command: 'notify', description: 'Какие события присылать' },
  { command: 'help', description: 'Как управлять' },
];

// Кнопки внизу чата: главные действия всегда под рукой, команды помнить не нужно
export const MENU = { projects: '📋 Проекты', notify: '🔔 Уведомления', help: '❓ Как пользоваться' } as const;
export const MENU_KEYBOARD = [[MENU.projects], [MENU.notify, MENU.help]];

export const HELP_TEXT = [
  '<b>Как пользоваться</b>',
  '',
  '📋 <b>Проекты</b> — нажми кнопку внизу и выбери проект. В карточке всё управление: запустить, остановить, пропустить итерацию, журнал, отчёт.',
  '',
  '✍️ <b>Указание агенту</b> — просто напиши текст. Бот спросит, когда его применить: сейчас, на следующей итерации или всегда.',
  '',
  '🔔 <b>Уведомления</b> — итоги итераций, остановки и лимиты приходят сами. Что присылать, выбирается кнопкой внизу.',
  '',
  '<i>Бот работает, пока Автопилот запущен на компьютере.</i>',
  expandableHelp(),
].join('\n');

function expandableHelp(): string {
  return `<blockquote expandable><b>Команды для тех, кто любит печатать</b>
/run, /stop, /skip, /plan — запустить, остановить после итерации, пропустить итерацию, спланировать
/note текст — указание на следующую итерацию
/steer текст — поправить агента прямо сейчас
/log, /report — журнал и отчёт
Если проектов несколько, имя проекта — первым словом: /run royalis</blockquote>`;
}

export const WELCOME_TEXT = [
  '✅ <b>Чат подключён к Автопилоту</b>',
  '',
  'Сюда будут приходить итоги итераций, остановки и лимиты. Отсюда же можно управлять циклами.',
  '',
  'Начни с кнопки <b>📋 Проекты</b> внизу.',
].join('\n');

const NOTE_TEXT: Record<NoteScope | 'steer', string> = {
  next: 'указание следующей итерации',
  always: 'постоянное указание',
  plan: 'указание для планирования',
  steer: 'поправка агенту',
};

// Команды и кнопки бота. Всё исполняется через тот же роутер, что у окна и CLI: те же проверки и ошибки
export class TelegramCommands {
  // Проект открытой карточки: команды без имени проекта относятся к нему
  private current: string | null = null;
  // Текст без команды ждёт выбора, что с ним сделать; номер отсекает кнопки под старыми текстами
  private pending: { id: number; text: string } | null = null;
  private pendingSeq = 0;

  public constructor(
    private readonly router: ApiRouter,
    private readonly settings: SettingsRepository,
  ) {}

  public async command(name: string, args: string, reply: Reply): Promise<void> {
    switch (name) {
      case 'start':
      case 'help':
        return reply.send({ text: HELP_TEXT, keyboard: MENU_KEYBOARD });
      case 'status':
      case 'projects':
        return this.status(args, reply);
      case 'notify':
        return reply.send(this.notifyMessage());
      case 'note':
      case 'steer':
        return this.textCommand(name, args, reply);
      case 'run':
      case 'stop':
      case 'skip':
      case 'plan':
      case 'log':
      case 'report': {
        const project = await this.resolve(args, reply, name);
        if (project) await this.action(name, project, reply, 'send');
        return;
      }
      default:
        return reply.send({ text: `Не знаю команду /${escapeHtml(name)}. Список — /help` });
    }
  }

  // Текст без команды: кнопка меню или указание агенту — что с ним сделать, решает человек кнопками
  public async text(text: string, reply: Reply): Promise<void> {
    if (text === MENU.projects) return this.status('', reply);
    if (text === MENU.notify) return reply.send(this.notifyMessage());
    if (text === MENU.help) return reply.send({ text: HELP_TEXT, keyboard: MENU_KEYBOARD });
    const projects = await this.projects();
    if (!projects) return reply.send({ text: 'Приложение не ответило, попробуй ещё раз' });
    this.pendingSeq += 1;
    this.pending = { id: this.pendingSeq, text };
    const project = projects.find((item) => item.id === this.current) ?? (projects.length === 1 ? projects[0] : undefined);
    if (projects.length === 0) return reply.send({ text: 'Проектов пока нет: заведи первый в приложении.' });
    if (!project) {
      return reply.send({
        text: `✍️ Для какого проекта это указание?\n<blockquote>${escapeHtml(cut(text, 300))}</blockquote>`,
        buttons: projects.map((item) => [{ text: item.name, data: `tp:${item.id}:${this.pendingSeq}` }]),
      });
    }
    return reply.send(this.textChoice(project, this.pendingSeq, text));
  }

  public async callback(data: string, reply: Reply): Promise<void> {
    const [action = '', projectId = '', arg = ''] = data.split(':');
    if (action === 'list') return this.listUpdate(reply);
    if (action === 'ev') return this.toggleEvent(projectId, arg, reply);
    const project = await this.project(projectId);
    if (!project) return reply.toast('Проект не найден');
    this.current = project.id;
    switch (action) {
      case 'card':
        return reply.update(projectCard(project));
      case 'halt':
        return reply.update(haltConfirm(project));
      case 'rep':
        return reply.update(reportRanges(project));
      case 'rr':
        return this.report(project, arg, reply);
      case 'tp':
        return this.pendingFor(project, Number(arg), reply);
      case 'tn':
      case 'ta':
      case 'tl':
      case 'ts':
        return this.applyPending(project, action, Number(arg), reply);
      default:
        return this.action(action, project, reply, 'update');
    }
  }

  private async status(args: string, reply: Reply): Promise<void> {
    if (args.trim()) {
      const project = await this.resolve(args, reply, 'status');
      if (project) await reply.send(projectCard(project));
      return;
    }
    const projects = await this.projects();
    if (!projects) return reply.send({ text: 'Приложение не ответило, попробуй ещё раз' });
    if (projects.length === 1 && projects[0]) {
      this.current = projects[0].id;
      return reply.send(projectCard(projects[0]));
    }
    return reply.send(projectsMessage(projects));
  }

  private async listUpdate(reply: Reply): Promise<void> {
    const projects = await this.projects();
    if (projects) await reply.update(projectsMessage(projects));
  }

  // Действие над проектом; mode решает, править карточку под кнопкой или прислать новое сообщение
  private async action(action: string, project: ProjectSummary, reply: Reply, mode: 'send' | 'update'): Promise<void> {
    const projectId = project.id;
    const show = (message: OutgoingMessage): Promise<void> => (mode === 'update' ? reply.update(message) : reply.send(message));
    const after = async (result: ApiResult<unknown>, done: string): Promise<void> => {
      const fresh = (await this.project(projectId)) ?? project;
      if (result.ok) return show(projectCard(fresh, done));
      if (result.error.code === 'repo-dirty') {
        return show({
          text: `<b>${escapeHtml(project.name)}</b>\n${escapeHtml(result.error.message)}.\n\nЗапустить поверх этих правок? Агент увидит их как часть рабочего дерева.`,
          buttons: [[{ text: '▶️ Запустить с правками', data: `rund:${projectId}` }], [{ text: '← Назад', data: `card:${projectId}` }]],
        });
      }
      return show(projectCard(fresh, `Не вышло: ${result.error.message}`));
    };
    switch (action) {
      case 'run':
        return after(await this.router.invoke('loop.start', { projectId, allowDirty: false }), 'Цикл запущен');
      case 'rund':
        return after(await this.router.invoke('loop.start', { projectId, allowDirty: true }), 'Цикл запущен поверх незакоммиченных правок');
      case 'plan':
        return after(await this.router.invoke('loop.planOnce', { projectId, allowDirty: false }), 'Идёт сессия планирования');
      case 'stop':
        return after(await this.router.invoke('loop.stop', { projectId, mode: 'soft' }), 'Остановится после текущей итерации');
      case 'now':
        return after(await this.router.invoke('loop.stop', { projectId, mode: 'now' }), 'Остановлен, правки итерации остались в рабочих папках');
      case 'rev':
        return after(await this.router.invoke('loop.stop', { projectId, mode: 'revert' }), 'Остановлен, правки итерации откатываются');
      case 'keep':
        return after(await this.router.invoke('loop.cancelStop', { projectId }), 'Остановка отменена, цикл продолжает');
      case 'wake':
        return after(await this.router.invoke('loop.skipPause', { projectId }), 'Ожидание пропущено');
      case 'skip':
        return after(await this.router.invoke('loop.abortIteration', { projectId }), 'Итерация прерывается, её правки откатятся');
      case 'log':
        return this.log(project, reply);
      case 'report':
        return reply.send(reportRanges(project));
      default:
        return reply.toast('Кнопка устарела');
    }
  }

  private async log(project: ProjectSummary, reply: Reply): Promise<void> {
    const result = await this.router.invoke('loop.log', { projectId: project.id, limit: 30 });
    if (!result.ok) return reply.send({ text: escapeHtml(result.error.message) });
    const icons = { info: '·', warn: '⚠️', error: '❌' };
    const lines = result.value.map((line) => `${new Date(line.at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })} ${icons[line.level]} ${cut(line.text, 160)}`);
    const recent = lines.slice(-4);
    const earlier = lines.slice(0, -4);
    await reply.send({
      text: [`📜 <b>${escapeHtml(project.name)}</b> · журнал`, ...(earlier.length > 0 ? [expandable(earlier.join('\n'))] : []), ...(recent.length > 0 ? recent.map(escapeHtml) : ['Журнал пуст'])].join('\n'),
      buttons: [[{ text: '🔄 Обновить', data: `log:${project.id}` }, { text: 'Проект', data: `card:${project.id}` }]],
    });
  }

  private async report(project: ProjectSummary, range: string, reply: Reply): Promise<void> {
    const parsed = reportRangeSchema.safeParse(range);
    if (!parsed.success) return reply.toast('Кнопка устарела');
    await reply.toast('Собираю отчёт…');
    const result = await this.router.invoke('reports.build', { projectId: project.id, range: parsed.data });
    if (!result.ok) return reply.send({ text: escapeHtml(result.error.message) });
    await reply.send({ text: reportText(project.name, result.value), buttons: [[{ text: 'Открыть проект', data: `card:${project.id}` }]] });
  }

  // /note и /steer: проект первым словом, если проектов несколько и он не открыт карточкой
  private async textCommand(name: 'note' | 'steer', args: string, reply: Reply): Promise<void> {
    const projects = await this.projects();
    if (!projects) return reply.send({ text: 'Приложение не ответило, попробуй ещё раз' });
    const [first = '', ...rest] = args.trim().split(/\s+/);
    const named = projects.find((project) => project.name.toLowerCase() === first.toLowerCase());
    const project = named ?? projects.find((item) => item.id === this.current) ?? (projects.length === 1 ? projects[0] : undefined);
    const text = (named ? rest.join(' ') : args).trim();
    if (!project) return reply.send({ text: `Укажи проект первым словом: /${name} <i>проект текст</i>. Проекты: ${projects.map((item) => escapeHtml(item.name)).join(', ')}` });
    if (!text) return reply.send({ text: name === 'note' ? 'Напиши текст указания: /note <i>текст</i>' : 'Напиши, что поправить: /steer <i>текст</i>' });
    this.current = project.id;
    const result =
      name === 'note'
        ? await this.router.invoke('notes.add', { projectId: project.id, text, scope: 'next' })
        : await this.router.invoke('loop.steer', { projectId: project.id, text });
    await reply.send({ text: result.ok ? `✅ ${escapeHtml(project.name)}: ${NOTE_TEXT[name === 'note' ? 'next' : 'steer']} принято` : escapeHtml(result.error.message) });
  }

  private textChoice(project: ProjectSummary, id: number, text: string): OutgoingMessage {
    const rows = [
      [{ text: '📝 На следующей итерации', data: `tn:${project.id}:${id}` }],
      [{ text: '📌 Всегда, пока не отменю', data: `ta:${project.id}:${id}` }],
      [{ text: '🗺 Только при планировании', data: `tl:${project.id}:${id}` }],
    ];
    if (project.status.phase !== 'stopped') rows.unshift([{ text: '⚡️ Поправить агента сейчас', data: `ts:${project.id}:${id}` }]);
    return { text: `✍️ <b>${escapeHtml(project.name)}</b> · когда применить указание?\n<blockquote>${escapeHtml(cut(text, 600))}</blockquote>`, buttons: [...rows, [{ text: 'Отмена', data: `card:${project.id}` }]] };
  }

  private async pendingFor(project: ProjectSummary, id: number, reply: Reply): Promise<void> {
    if (!this.pending || this.pending.id !== id) return reply.toast('Этот текст уже обработан');
    await reply.update(this.textChoice(project, id, this.pending.text));
  }

  private async applyPending(project: ProjectSummary, action: 'tn' | 'ta' | 'tl' | 'ts', id: number, reply: Reply): Promise<void> {
    if (!this.pending || this.pending.id !== id) return reply.toast('Этот текст уже обработан');
    const text = this.pending.text;
    const scopes = { tn: 'next', ta: 'always', tl: 'plan' } as const satisfies Record<'tn' | 'ta' | 'tl', NoteScope>;
    const result =
      action === 'ts' ? await this.router.invoke('loop.steer', { projectId: project.id, text }) : await this.router.invoke('notes.add', { projectId: project.id, text, scope: scopes[action] });
    if (!result.ok) return reply.update({ text: `Не вышло: ${escapeHtml(result.error.message)}`, buttons: [[{ text: 'Открыть проект', data: `card:${project.id}` }]] });
    this.pending = null;
    const what = NOTE_TEXT[action === 'ts' ? 'steer' : scopes[action]];
    await reply.update({ text: `✅ <b>${escapeHtml(project.name)}</b> · ${what}\n<blockquote>${escapeHtml(cut(text, 600))}</blockquote>`, buttons: [[{ text: 'Проект', data: `card:${project.id}` }]] });
  }

  private notifyMessage(): OutgoingMessage {
    const events = this.settings.get().telegram.events;
    const mark = (on: boolean): string => (on ? '✅' : '▫️');
    const iterations: { value: TelegramIterationEvents; text: string }[] = [
      { value: 'all', text: 'Все итерации' },
      { value: 'failures', text: 'Только откаты' },
      { value: 'off', text: 'Не присылать' },
    ];
    return {
      text: '🔔 <b>Уведомления</b>\nЧто присылать в этот чат. Ежедневная сводка и остальное — в настройках приложения.',
      buttons: [
        ...iterations.map((option) => [{ text: `${events.iterations === option.value ? '🔘' : '⚪️'} ${option.text}`, data: `ev:it:${option.value}` }]),
        [
          { text: `${mark(events.stops)} Остановки и отчёт за запуск`, data: 'ev:stops:' },
        ],
        [{ text: `${mark(events.limits)} Лимиты подписки`, data: 'ev:limits:' }],
      ],
    };
  }

  private async toggleEvent(kind: string, value: string, reply: Reply): Promise<void> {
    const current = this.settings.get();
    const events = { ...current.telegram.events };
    if (kind === 'it' && (value === 'all' || value === 'failures' || value === 'off')) events.iterations = value;
    else if (kind === 'stops') events.stops = !events.stops;
    else if (kind === 'limits') events.limits = !events.limits;
    else return reply.toast('Кнопка устарела');
    await this.settings.save({ ...current, telegram: { ...current.telegram, events } });
    await reply.update(this.notifyMessage());
  }

  // Проект по имени (или началу имени) из аргументов, открытый карточкой или единственный; иначе — выбор кнопками
  private async resolve(args: string, reply: Reply, action: string): Promise<ProjectSummary | null> {
    const projects = await this.projects();
    if (!projects) {
      await reply.send({ text: 'Приложение не ответило, попробуй ещё раз' });
      return null;
    }
    if (projects.length === 0) {
      await reply.send({ text: 'Проектов пока нет: заведи первый в приложении.' });
      return null;
    }
    const query = args.trim().toLowerCase();
    if (query) {
      const exact = projects.filter((project) => project.name.toLowerCase() === query);
      const matches = exact.length > 0 ? exact : projects.filter((project) => project.name.toLowerCase().startsWith(query));
      if (matches.length === 1 && matches[0]) {
        this.current = matches[0].id;
        return matches[0];
      }
      await reply.send({
        text: matches.length === 0 ? `Проект «${escapeHtml(args.trim())}» не найден. Выбери:` : 'Подходит несколько проектов, выбери:',
        buttons: (matches.length > 0 ? matches : projects).map((project) => [{ text: project.name, data: `${action === 'report' ? 'rep' : 'card'}:${project.id}` }]),
      });
      return null;
    }
    const current = projects.find((project) => project.id === this.current);
    if (current) return current;
    if (projects.length === 1 && projects[0]) return projects[0];
    await reply.send({ ...projectsMessage(projects), text: 'Какой проект? Выбери, и откроется его карточка.' });
    return null;
  }

  private async projects(): Promise<ProjectSummary[] | null> {
    const result = await this.router.invoke('projects.list', null);
    return result.ok ? result.value : null;
  }

  private async project(projectId: string): Promise<ProjectSummary | null> {
    return (await this.projects())?.find((project) => project.id === projectId) ?? null;
  }
}
