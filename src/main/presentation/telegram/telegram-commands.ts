import type { ApiResult, ProjectSummary, TelegramIterationEvents } from '@shared/api';
import { isImageFile } from '@shared/loop';
import type { AgentNote, NoteScope, SteerMode } from '@shared/loop';
import { reportRangeSchema } from '@shared/report';

import type { SettingsRepository } from '../../modules/settings';
import { escapeHtml } from '../../platform/telegram/telegram-client';
import type { OutgoingMessage } from '../../platform/telegram/telegram-client';
import type { ApiRouter } from '../ipc/api-router';

import { fingerprint, isTaskOp, TelegramBacklog } from './telegram-backlog';
import {
  chunk,
  cut,
  expandable,
  haltConfirm,
  projectCard,
  projectsMessage,
  reportRanges,
  reportText,
  tasksCount,
} from './telegram-format';

// Ответ бота. Панель — одно живое сообщение с кнопками: навигация правит его на месте,
// новая панель заменяет прежнюю, и чат не зарастает карточками
export interface Reply {
  // Новая панель внизу чата; прежняя убирается
  open(message: OutgoingMessage): Promise<void>;
  // Правка панели, под которой нажали кнопку; нажатие под уведомлением открывает новую панель
  update(message: OutgoingMessage): Promise<void>;
  toast(text: string): Promise<void>;
}

export const BOT_COMMANDS = [
  { command: 'status', description: 'Проекты и что они делают' },
  { command: 'run', description: 'Запустить цикл' },
  { command: 'stop', description: 'Остановить после текущей итерации' },
  { command: 'skip', description: 'Прервать итерацию, цикл продолжится' },
  { command: 'plan', description: 'Одна сессия планирования' },
  { command: 'review', description: 'Ревью новых коммитов' },
  { command: 'backlog', description: 'Бэклог: задачи, отметки, порядок' },
  { command: 'task', description: 'Добавить задачу в бэклог' },
  { command: 'note', description: 'Указание агенту на следующую итерацию' },
  { command: 'steer', description: 'Поправить агента прямо сейчас' },
  { command: 'log', description: 'Последние строки журнала' },
  { command: 'report', description: 'Отчёт за запуск, сутки или неделю' },
  { command: 'notify', description: 'Какие события присылать' },
  { command: 'help', description: 'Как управлять' },
];

// Кнопки внизу чата: один невысокий ряд, главные разделы всегда под рукой, команды помнить не нужно
export const MENU = { projects: '📋 Проекты', backlog: '🗺 Бэклог', more: '⚙️ Ещё' } as const;
// Подписи прежних версий: у кого клавиатура ещё старая, кнопки продолжают работать
const LEGACY_MENU = { notify: '🔔 Уведомления', help: '❓ Как пользоваться' } as const;
const MENU_TEXTS: readonly string[] = [...Object.values(MENU), ...Object.values(LEGACY_MENU)];
export const MENU_KEYBOARD: OutgoingMessage = {
  text: '',
  keyboard: [[MENU.projects, MENU.backlog, MENU.more]],
  placeholder: 'Указание агенту или задача…',
};

export function isMenuText(text: string): boolean {
  return MENU_TEXTS.includes(text);
}

export const HELP_TEXT = [
  '<b>Как пользоваться</b>',
  '',
  '📋 <b>Проекты</b> — карточка проекта и есть пульт: запустить, остановить, пропустить итерацию, журнал, отчёт. Она обновляется на месте.',
  '',
  '🗺 <b>Бэклог</b> — очередь задач агента. Открой задачу номером: отметь готовой, отправь в блок, сделай следующей или удали. «➕ Задача» добавляет новую.',
  '',
  '✍️ <b>Указание агенту</b> — просто напиши текст в чат. Бот спросит, что с ним сделать: поправить агента сейчас (с текущими правками или откатив их), учесть на следующей итерации, держать всегда или добавить задачей.',
  '',
  '📎 <b>Фото и файлы</b> — пришли скриншот, альбом или документ с подписью: бот предложит то же, что и для текста, а вложения получит агент.',
  '',
  '📌 <b>Указания</b> — в карточке проекта: все действующие указания, каждое снимается кнопкой.',
  '',
  '🔔 <b>Уведомления</b> — итоги итераций, остановки и лимиты приходят сами. Что присылать — в «⚙️ Ещё».',
  '',
  '<i>Бот работает, пока Автопилот запущен на компьютере.</i>',
  expandableHelp(),
].join('\n');

function expandableHelp(): string {
  return `<blockquote expandable><b>Команды для тех, кто любит печатать</b>
/run, /stop, /skip, /plan — запустить, остановить после итерации, пропустить итерацию, спланировать
/backlog — бэклог, /task текст — новая задача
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
  'Начни с кнопки <b>📋 Проекты</b> внизу. Любой текст в чат — указание агенту или новая задача.',
].join('\n');

const NOTE_TEXT: Record<NoteScope | 'steer' | 'revert', string> = {
  next: 'указание следующей итерации',
  always: 'постоянное указание',
  plan: 'указание для планирования',
  steer: 'поправка агенту, правки итерации остаются',
  revert: 'поправка агенту, правки итерации откатываются, задача начнётся заново',
};

const SCOPE_LABEL: Record<NoteScope, string> = {
  next: '📝 следующей итерации',
  always: '📌 всегда',
  plan: '🧭 при планировании',
};

// Подтверждения решающих кнопок: что именно сделает действие
const CONFIRM_TEXT: Partial<
  Record<string, { title: string; yes: string; about: (project: ProjectSummary) => string }>
> = {
  run: {
    title: 'запустить цикл?',
    yes: '▶️ Да, запустить',
    about: project =>
      `Агент будет брать задачи из бэклога одну за другой: правки и коммиты, затем проверки — итерация принимается или откатывается. Пустой бэклог он допишет сам.\n\n🗺 ${tasksCount(project.openTasks)}`,
  },
  plan: {
    title: 'спланировать бэклог?',
    yes: '🧭 Да, спланировать',
    about: () =>
      'Одна сессия: агент изучит проект и допишет задачи в бэклог. Код он не меняет, после сессии цикл остановится.',
  },
  stop: {
    title: 'остановить после итерации?',
    yes: '⏸ Да, остановить',
    about: project =>
      project.status.iteration !== null
        ? `Итерация №${project.status.iteration} доработает до конца и пройдёт проверки, затем цикл остановится.`
        : 'Цикл остановится, не начиная следующую итерацию.',
  },
  skip: {
    title: 'пропустить итерацию?',
    yes: '⏭ Да, пропустить',
    about: () =>
      'Текущая итерация оборвётся, её правки откатятся: коммиты — в отдельную ветку, правки — в git stash. Цикл возьмёт следующую задачу.',
  },
};

// Файл из сообщения Telegram, ещё не сохранённый в проект
export interface IncomingFile {
  name: string;
  data: Buffer;
}

function filesLine(count: number): string {
  if (count === 0) return '';
  return `\n📎 вложений: ${count}`;
}

// Чего бот ждёт следующим сообщением после кнопки «➕ Задача» или «✍️ Указание»
type Awaiting = { kind: 'task' | 'note'; projectId: string };

// Команды и кнопки бота. Всё исполняется через тот же роутер, что у окна и CLI: те же проверки и ошибки
export class TelegramCommands {
  private readonly backlog: TelegramBacklog;
  // Проект открытой карточки: команды без имени проекта относятся к нему
  private current: string | null = null;
  // Текст без команды ждёт выбора, что с ним сделать; номер отсекает кнопки под старыми текстами
  private pending: { id: number; text: string; files: IncomingFile[] } | null = null;
  private pendingSeq = 0;
  private awaiting: Awaiting | null = null;

  public constructor(
    private readonly router: ApiRouter,
    private readonly settings: SettingsRepository,
  ) {
    this.backlog = new TelegramBacklog(router);
  }

  public async command(name: string, args: string, reply: Reply): Promise<void> {
    this.awaiting = null;
    switch (name) {
      case 'start':
      case 'help':
        return this.help(reply);
      case 'status':
      case 'projects':
        return this.status(args, reply);
      case 'backlog': {
        const project = await this.resolve(args, reply, 'backlog');
        if (project) await reply.open(await this.backlog.list(project, 'o0'));
        return;
      }
      case 'task':
        return this.taskCommand(args, reply);
      case 'notify':
        return reply.open(this.notifyMessage());
      case 'note':
      case 'steer':
        return this.textCommand(name, args, reply);
      case 'run':
      case 'stop':
      case 'skip':
      case 'plan':
      case 'review':
      case 'log':
      case 'report': {
        const project = await this.resolve(args, reply, name);
        if (project) await this.action(name, project, reply, false);
        return;
      }
      default:
        return reply.open({ text: `Не знаю команду /${escapeHtml(name)}. Все команды — в /help` });
    }
  }

  // Текст без команды: кнопка меню, ответ на «➕ Задача» / «✍️ Указание» или свободный текст — что с ним сделать, решает человек
  // files — фото и документы сообщения (альбом целиком); они сохраняются в проект, когда ясно, куда их отдать
  public async text(text: string, reply: Reply, files: IncomingFile[] = []): Promise<void> {
    if (text === MENU.projects) return this.status('', reply);
    if (text === MENU.backlog) return this.command('backlog', '', reply);
    if (text === MENU.more || text === LEGACY_MENU.notify) return reply.open(this.moreMessage());
    if (text === LEGACY_MENU.help) return this.help(reply);
    const awaiting = this.awaiting;
    this.awaiting = null;
    if (awaiting) {
      const project = await this.project(awaiting.projectId);
      if (project && awaiting.kind === 'task')
        return reply.open(await this.addTask(project, text, files));
      if (project)
        return reply.open(this.textChoice(project, this.remember(text, files), text, files.length));
    }
    const projects = await this.projects();
    if (!projects) return reply.open({ text: 'Приложение не ответило, попробуй ещё раз' });
    if (projects.length === 0)
      return reply.open({ text: 'Проектов пока нет: заведи первый в приложении.' });
    const id = this.remember(text, files);
    const project =
      projects.find(item => item.id === this.current) ??
      (projects.length === 1 ? projects[0] : undefined);
    if (!project) {
      return reply.open({
        text: `✍️ Для какого проекта?${filesLine(files.length)}\n<blockquote>${escapeHtml(cut(text || 'без подписи', 300))}</blockquote>`,
        buttons: projects.map(item => [{ text: item.name, data: `tp:${item.id}:${id}` }]),
      });
    }
    return reply.open(this.textChoice(project, id, text, files.length));
  }

  public async callback(data: string, reply: Reply): Promise<void> {
    const [action = '', projectId = '', ...args] = data.split(':');
    const arg = args[0] ?? '';
    if (action === 'nop') return;
    this.awaiting = null;
    if (action === 'list') return this.listUpdate(reply);
    if (action === 'more') return reply.update(this.moreMessage());
    if (action === 'help')
      return reply.update({ text: HELP_TEXT, buttons: [[{ text: '‹ Назад', data: 'more' }]] });
    if (action === 'ev') return this.toggleEvent(projectId, arg, reply);
    const project = await this.project(projectId);
    if (!project) return reply.toast('Проект не найден');
    this.current = project.id;
    switch (action) {
      case 'open':
        return reply.open(projectCard(project, undefined, await this.single()));
      case 'card':
        return reply.update(projectCard(project, undefined, await this.single()));
      case 'halt':
        return reply.update(haltConfirm(project));
      case 'rep':
        return reply.update(reportRanges(project));
      case 'rr':
        return this.report(project, arg, reply);
      case 'bl':
        return reply.update(await this.backlog.list(project, arg || 'o0'));
      case 'bt':
        return reply.update(
          await this.backlog.task(project, Number(arg), args[1] ?? '', args[2] ?? 'o0'),
        );
      case 'bx': {
        const op = args[3] ?? '';
        if (!isTaskOp(op)) return reply.toast('Кнопка устарела');
        return reply.update(
          await this.backlog.apply(project, Number(arg), args[1] ?? '', args[2] ?? 'o0', op),
        );
      }
      case 'ba':
        this.awaiting = { kind: 'task', projectId: project.id };
        return reply.update(this.backlog.addPrompt(project));
      case 'note':
        this.awaiting = { kind: 'note', projectId: project.id };
        return reply.update(this.notePrompt(project));
      case 'nl':
        return reply.update(await this.notesMessage(project));
      case 'nr':
        return this.removeNote(project, Number(arg), args[1] ?? '', reply);
      case 'sc':
        return this.steerChoice(project, Number(arg), reply);
      case 'tp':
        return this.pendingFor(project, Number(arg), reply);
      case 'tn':
      case 'ta':
      case 'tl':
      case 'ts':
      case 'tr':
      case 'tk':
        return this.applyPending(project, action, Number(arg), reply);
      default:
        return this.action(action, project, reply, arg === 'y');
    }
  }

  private help(reply: Reply): Promise<void> {
    return reply.open({ ...MENU_KEYBOARD, text: HELP_TEXT });
  }

  private remember(text: string, files: IncomingFile[] = []): number {
    this.pendingSeq += 1;
    this.pending = { id: this.pendingSeq, text, files };
    return this.pendingSeq;
  }

  private async status(args: string, reply: Reply): Promise<void> {
    if (args.trim()) {
      const project = await this.resolve(args, reply, 'status');
      if (project) await reply.open(projectCard(project, undefined, await this.single()));
      return;
    }
    const projects = await this.projects();
    if (!projects) return reply.open({ text: 'Приложение не ответило, попробуй ещё раз' });
    if (projects.length === 1 && projects[0]) {
      this.current = projects[0].id;
      return reply.open(projectCard(projects[0], undefined, true));
    }
    return reply.open(projectsMessage(projects));
  }

  private async listUpdate(reply: Reply): Promise<void> {
    const projects = await this.projects();
    if (projects) await reply.update(projectsMessage(projects));
  }

  private async single(): Promise<boolean> {
    return (await this.projects())?.length === 1;
  }

  // Действие над проектом: результат показывается в той же панели карточкой с отметкой, что сделано
  // Решающие действия сначала показывают, что произойдёт, и ждут «Да»: кнопка подтверждения несёт метку y
  private async action(
    action: string,
    project: ProjectSummary,
    reply: Reply,
    confirmed: boolean,
  ): Promise<void> {
    const projectId = project.id;
    const question = CONFIRM_TEXT[action];
    if (question && !confirmed) {
      return reply.update({
        text: `<b>${escapeHtml(project.name)}</b> · ${question.title}\n\n${question.about(project)}`,
        buttons: [
          [{ text: question.yes, data: `${action}:${projectId}:y` }],
          [{ text: '‹ Назад', data: `card:${projectId}` }],
        ],
      });
    }
    const single = await this.single();
    const after = async (result: ApiResult<unknown>, done: string): Promise<void> => {
      const fresh = (await this.project(projectId)) ?? project;
      if (result.ok) return reply.update(projectCard(fresh, done, single));
      if (result.error.code === 'repo-dirty') {
        return reply.update({
          text: `⚠️ <b>${escapeHtml(project.name)}</b>\n${escapeHtml(result.error.message)}.\n\nЗапустить поверх этих правок? Агент увидит их как часть рабочего дерева.`,
          buttons: [
            [{ text: '▶️ Запустить с правками', data: `rund:${projectId}` }],
            [{ text: '‹ Назад', data: `card:${projectId}` }],
          ],
        });
      }
      return reply.update(projectCard(fresh, `Не вышло: ${result.error.message}`, single));
    };
    switch (action) {
      case 'run':
        return after(
          await this.router.invoke('loop.start', { projectId, allowDirty: false }),
          'Цикл запущен',
        );
      case 'rund':
        return after(
          await this.router.invoke('loop.start', { projectId, allowDirty: true }),
          'Цикл запущен поверх незакоммиченных правок',
        );
      case 'plan':
        return after(
          await this.router.invoke('loop.planOnce', { projectId, allowDirty: false }),
          'Идёт сессия планирования',
        );
      case 'review':
        return after(
          await this.router.invoke('loop.reviewOnce', {
            projectId,
            allowDirty: false,
            scope: 'new',
          }),
          'Ревью запущено или пройдёт перед следующей итерацией',
        );
      case 'stop':
        return after(
          await this.router.invoke('loop.stop', { projectId, mode: 'soft' }),
          'Остановится после текущей итерации',
        );
      case 'now':
        return after(
          await this.router.invoke('loop.stop', { projectId, mode: 'now' }),
          'Остановлен, правки итерации остались в рабочих папках',
        );
      case 'rev':
        return after(
          await this.router.invoke('loop.stop', { projectId, mode: 'revert' }),
          'Остановлен, правки итерации откатываются',
        );
      case 'keep':
        return after(
          await this.router.invoke('loop.cancelStop', { projectId }),
          'Остановка отменена, цикл продолжает',
        );
      case 'wake':
        return after(
          await this.router.invoke('loop.skipPause', { projectId }),
          'Ожидание пропущено',
        );
      case 'skip':
        return after(
          await this.router.invoke('loop.abortIteration', { projectId }),
          'Итерация прерывается, её правки откатятся',
        );
      case 'log':
        return this.log(project, reply);
      case 'report':
        return reply.update(reportRanges(project));
      default:
        return reply.toast('Кнопка устарела');
    }
  }

  // Журнал: последние строки видны сразу, ранние свёрнуты
  private async log(project: ProjectSummary, reply: Reply): Promise<void> {
    const result = await this.router.invoke('loop.log', { projectId: project.id, limit: 30 });
    if (!result.ok) return reply.toast(result.error.message);
    const icons = { info: '·', warn: '⚠️', error: '❌' };
    const lines = result.value.map(
      line =>
        `${new Date(line.at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })} ${icons[line.level]} ${cut(line.text, 160)}`,
    );
    const recent = lines.slice(-5);
    const earlier = lines.slice(0, -5);
    await reply.update({
      text: [
        `📜 <b>${escapeHtml(project.name)}</b> · журнал`,
        ...(earlier.length > 0 ? [expandable(earlier.join('\n'))] : []),
        recent.length > 0
          ? `<blockquote>${escapeHtml(recent.join('\n'))}</blockquote>`
          : '<i>Журнал пуст</i>',
      ].join('\n'),
      buttons: [
        [
          { text: '‹ Проект', data: `card:${project.id}` },
          { text: '🔄 Обновить', data: `log:${project.id}` },
        ],
      ],
    });
  }

  private async report(project: ProjectSummary, range: string, reply: Reply): Promise<void> {
    const parsed = reportRangeSchema.safeParse(range);
    if (!parsed.success) return reply.toast('Кнопка устарела');
    await reply.toast('Собираю отчёт…');
    const result = await this.router.invoke('reports.build', {
      projectId: project.id,
      range: parsed.data,
    });
    if (!result.ok)
      return reply.update({
        text: escapeHtml(result.error.message),
        buttons: [[{ text: '‹ Назад', data: `rep:${project.id}` }]],
      });
    await reply.update({
      text: reportText(project.name, result.value),
      buttons: [
        [
          { text: '‹ Периоды', data: `rep:${project.id}` },
          { text: '‹ Проект', data: `card:${project.id}` },
        ],
      ],
    });
  }

  // /task текст: задача в бэклог проекта открытой карточки (или проекта первым словом)
  private async taskCommand(args: string, reply: Reply): Promise<void> {
    const target = await this.textTarget(args, reply, 'task');
    if (!target) return;
    if (!target.text) {
      this.awaiting = { kind: 'task', projectId: target.project.id };
      return reply.open(this.backlog.addPrompt(target.project));
    }
    await reply.open(await this.backlog.add(target.project, target.text));
  }

  // /note и /steer: проект первым словом, если проектов несколько и он не открыт карточкой
  private async textCommand(name: 'note' | 'steer', args: string, reply: Reply): Promise<void> {
    const target = await this.textTarget(args, reply, name);
    if (!target) return;
    const { project, text } = target;
    if (!text) {
      this.awaiting = { kind: 'note', projectId: project.id };
      return reply.open(this.notePrompt(project));
    }
    const result =
      name === 'note'
        ? await this.router.invoke('notes.add', { projectId: project.id, text, scope: 'next' })
        : await this.router.invoke('loop.steer', { projectId: project.id, text, mode: 'continue' });
    await reply.open(
      this.noteDone(project, result, NOTE_TEXT[name === 'note' ? 'next' : 'steer'], text),
    );
  }

  private async textTarget(
    args: string,
    reply: Reply,
    name: string,
  ): Promise<{ project: ProjectSummary; text: string } | null> {
    const projects = await this.projects();
    if (!projects) {
      await reply.open({ text: 'Приложение не ответило, попробуй ещё раз' });
      return null;
    }
    const [first = '', ...rest] = args.trim().split(/\s+/);
    const named = projects.find(project => project.name.toLowerCase() === first.toLowerCase());
    const project =
      named ??
      projects.find(item => item.id === this.current) ??
      (projects.length === 1 ? projects[0] : undefined);
    if (!project) {
      await reply.open({
        text: `Укажи проект первым словом: /${name} <i>проект текст</i>\nПроекты: ${projects.map(item => escapeHtml(item.name)).join(', ')}`,
      });
      return null;
    }
    this.current = project.id;
    return { project, text: (named ? rest.join(' ') : args).trim() };
  }

  private notePrompt(project: ProjectSummary): OutgoingMessage {
    return {
      text: `✍️ <b>${escapeHtml(project.name)}</b> · указание агенту\n\nНапиши его одним сообщением — потом выберешь, когда применить.`,
      buttons: [[{ text: 'Отмена', data: `card:${project.id}` }]],
    };
  }

  private textChoice(
    project: ProjectSummary,
    id: number,
    text: string,
    files = 0,
  ): OutgoingMessage {
    const rows = [
      [{ text: '📝 На следующей итерации', data: `tn:${project.id}:${id}` }],
      [
        { text: '📌 Всегда', data: `ta:${project.id}:${id}` },
        { text: '🧭 При планировании', data: `tl:${project.id}:${id}` },
      ],
      [{ text: '🗺 Добавить задачей в бэклог', data: `tk:${project.id}:${id}` }],
    ];
    if (project.status.phase !== 'stopped')
      rows.unshift([{ text: '⚡️ Поправить агента сейчас', data: `sc:${project.id}:${id}` }]);
    return {
      text: `✍️ <b>${escapeHtml(project.name)}</b> · что сделать с ${files > 0 ? 'сообщением' : 'текстом'}?${filesLine(files)}\n<blockquote expandable>${escapeHtml(cut(text || 'без подписи', 1500))}</blockquote>`,
      buttons: [...rows, [{ text: 'Отмена', data: `card:${project.id}` }]],
    };
  }

  private noteDone(
    project: ProjectSummary,
    result: ApiResult<unknown>,
    what: string,
    text: string,
  ): OutgoingMessage {
    if (!result.ok)
      return {
        text: `Не вышло: ${escapeHtml(result.error.message)}`,
        buttons: [[{ text: '‹ Проект', data: `card:${project.id}` }]],
      };
    return {
      text: `✅ <b>${escapeHtml(project.name)}</b> · ${what}\n<blockquote expandable>${escapeHtml(cut(text, 1500))}</blockquote>`,
      buttons: [[{ text: '‹ Проект', data: `card:${project.id}` }]],
    };
  }

  private async pendingFor(project: ProjectSummary, id: number, reply: Reply): Promise<void> {
    if (!this.pending || this.pending.id !== id) return reply.toast('Этот текст уже обработан');
    await reply.update(this.textChoice(project, id, this.pending.text, this.pending.files.length));
  }

  private async applyPending(
    project: ProjectSummary,
    action: 'tn' | 'ta' | 'tl' | 'ts' | 'tr' | 'tk',
    id: number,
    reply: Reply,
  ): Promise<void> {
    if (!this.pending || this.pending.id !== id) return reply.toast('Этот текст уже обработан');
    const pending = this.pending;
    const text = pending.text;
    this.pending = null;
    if (action === 'tk') return reply.update(await this.addTask(project, text, pending.files));
    if (pending.files.length > 0) await reply.toast('Сохраняю вложения…');
    const saved = await this.saveFiles(project, pending.files);
    if (!saved.ok) {
      this.pending = pending;
      return reply.update(this.noteDone(project, saved, '', text));
    }
    const attachments = saved.value.map(item => item.file);
    const body = text || 'Смотри вложения';
    if (action === 'ts' || action === 'tr') {
      const mode: SteerMode = action === 'tr' ? 'revert' : 'continue';
      const result = await this.router.invoke('loop.steer', {
        projectId: project.id,
        text: body,
        mode,
        attachments,
      });
      if (!result.ok) this.pending = pending;
      return reply.update(
        this.noteDone(project, result, NOTE_TEXT[action === 'tr' ? 'revert' : 'steer'], text),
      );
    }
    const scopes = { tn: 'next', ta: 'always', tl: 'plan' } as const satisfies Record<
      'tn' | 'ta' | 'tl',
      NoteScope
    >;
    const result = await this.router.invoke('notes.add', {
      projectId: project.id,
      text: body,
      scope: scopes[action],
      attachments,
    });
    if (!result.ok) this.pending = pending;
    await reply.update(this.noteDone(project, result, NOTE_TEXT[scopes[action]], text));
  }

  // Файлы из чата — во вложения проекта; первая ошибка останавливает сохранение
  private async saveFiles(
    project: ProjectSummary,
    files: IncomingFile[],
  ): Promise<ApiResult<{ file: string; ref: string; name: string }[]>> {
    const saved: { file: string; ref: string; name: string }[] = [];
    for (const item of files) {
      const result = await this.router.invoke('attachments.save', {
        projectId: project.id,
        name: item.name,
        data: item.data.toString('base64'),
      });
      if (!result.ok) return result;
      saved.push({ ...result.value, name: item.name });
    }
    return { ok: true, value: saved };
  }

  // Задача из чата: вложения встают в её текст ссылками, как при добавлении в окне приложения
  private async addTask(
    project: ProjectSummary,
    text: string,
    files: IncomingFile[],
  ): Promise<OutgoingMessage> {
    const saved = await this.saveFiles(project, files);
    if (!saved.ok) return this.noteDone(project, saved, '', text);
    const lines = saved.value.map(
      item =>
        `${isImageFile(item.file) ? '!' : ''}[${item.name.replace(/[[\]]/g, '')}](${item.ref})`,
    );
    const [title = '', ...rest] = (text.trim() || 'Задача по вложениям').split('\n');
    return this.backlog.add(project, [title, ...rest, ...lines].join('\n'));
  }

  // Поправка на ходу: продолжить с правками итерации или откатить их и начать задачу заново — как в окне приложения
  private async steerChoice(project: ProjectSummary, id: number, reply: Reply): Promise<void> {
    if (!this.pending || this.pending.id !== id) return reply.toast('Этот текст уже обработан');
    const rows = [[{ text: '▶️ Продолжить с текущими правками', data: `ts:${project.id}:${id}` }]];
    if (project.status.phase === 'working')
      rows.push([{ text: '↩️ Откатить правки и начать заново', data: `tr:${project.id}:${id}` }]);
    await reply.update({
      text: [
        `⚡️ <b>${escapeHtml(project.name)}</b> · поправить агента сейчас`,
        `<blockquote expandable>${escapeHtml(cut(this.pending.text, 1500))}</blockquote>`,
        'Что делать с правками текущей итерации?',
        '<i>Откат ничего не теряет: коммиты попытки уйдут в отдельную ветку, правки — в git stash.</i>',
        ...(project.status.phase === 'working'
          ? []
          : [
              '<i>Откатить можно, только пока агент работает над задачей, а не чинит проверку.</i>',
            ]),
      ].join('\n'),
      buttons: [...rows, [{ text: '‹ Назад', data: `tp:${project.id}:${id}` }]],
    });
  }

  // Действующие указания проекта: разовые, постоянные и для планирования; каждое снимается кнопкой
  private async notesMessage(project: ProjectSummary, notice?: string): Promise<OutgoingMessage> {
    const result = await this.router.invoke('notes.list', { projectId: project.id });
    const back = [
      { text: '‹ Проект', data: `card:${project.id}` },
      { text: '✍️ Новое', data: `note:${project.id}` },
    ];
    if (!result.ok)
      return {
        text: `Не удалось прочитать указания: ${escapeHtml(result.error.message)}`,
        buttons: [back],
      };
    const notes = result.value;
    const lines = [`📌 <b>${escapeHtml(project.name)}</b> · указания агенту`, ''];
    if (notes.length === 0)
      lines.push('Указаний нет. Любой текст в чат или «✍️ Новое» добавят его.');
    notes.forEach((note, index) =>
      lines.push(
        `<b>${index + 1}.</b> <i>${SCOPE_LABEL[note.scope]}</i>\n${escapeHtml(cut(note.text, 300))}`,
      ),
    );
    if (notice) lines.push('', `✔︎ ${escapeHtml(notice)}`);
    return {
      text: lines.join('\n'),
      buttons: [
        ...chunk(
          notes.map((note, index) => ({
            text: `🗑 ${index + 1}`,
            data: `nr:${project.id}:${index}:${noteFingerprint(note)}`,
          })),
          4,
        ),
        back,
      ],
    };
  }

  // Указание в кнопке — позиция и отпечаток id: если список успел поменяться, снимется только то, что видел человек
  private async removeNote(
    project: ProjectSummary,
    index: number,
    print: string,
    reply: Reply,
  ): Promise<void> {
    const list = await this.router.invoke('notes.list', { projectId: project.id });
    const note = list.ok ? list.value[index] : undefined;
    if (!note || noteFingerprint(note) !== print)
      return reply.update(await this.notesMessage(project, 'Список успел измениться — вот свежий'));
    const result = await this.router.invoke('notes.remove', {
      projectId: project.id,
      noteId: note.id,
    });
    await reply.update(
      await this.notesMessage(
        project,
        result.ok ? `Указание ${index + 1} снято` : `Не вышло: ${result.error.message}`,
      ),
    );
  }

  // «Ещё»: уведомления переключаются прямо здесь, справка — по кнопке
  private moreMessage(): OutgoingMessage {
    const notify = this.notifyMessage();
    return {
      ...notify,
      buttons: [...(notify.buttons ?? []), [{ text: '❓ Как пользоваться', data: 'help' }]],
    };
  }

  private notifyMessage(): OutgoingMessage {
    const events = this.settings.get().telegram.events;
    const mark = (on: boolean): string => (on ? '✅' : '▫️');
    const iterations: { value: TelegramIterationEvents; text: string }[] = [
      { value: 'all', text: 'Все' },
      { value: 'failures', text: 'Откаты' },
      { value: 'off', text: 'Нет' },
    ];
    return {
      text: '🔔 <b>Уведомления</b>\nЧто присылать в этот чат.\n\n<b>Итоги итераций</b>\n<i>Ежедневная сводка и остальное — в настройках приложения.</i>',
      buttons: [
        iterations.map(option => ({
          text: `${events.iterations === option.value ? '● ' : ''}${option.text}`,
          data: `ev:it:${option.value}`,
        })),
        [
          { text: `${mark(events.stops)} Остановки`, data: 'ev:stops:' },
          { text: `${mark(events.limits)} Лимиты`, data: 'ev:limits:' },
        ],
      ],
    };
  }

  private async toggleEvent(kind: string, value: string, reply: Reply): Promise<void> {
    const current = this.settings.get();
    const events = { ...current.telegram.events };
    if (kind === 'it' && (value === 'all' || value === 'failures' || value === 'off'))
      events.iterations = value;
    else if (kind === 'stops') events.stops = !events.stops;
    else if (kind === 'limits') events.limits = !events.limits;
    else return reply.toast('Кнопка устарела');
    await this.settings.save({ ...current, telegram: { ...current.telegram, events } });
    await reply.update(this.moreMessage());
  }

  // Проект по имени (или началу имени) из аргументов, открытый карточкой или единственный; иначе — выбор кнопками
  private async resolve(
    args: string,
    reply: Reply,
    action: string,
  ): Promise<ProjectSummary | null> {
    const projects = await this.projects();
    if (!projects) {
      await reply.open({ text: 'Приложение не ответило, попробуй ещё раз' });
      return null;
    }
    if (projects.length === 0) {
      await reply.open({ text: 'Проектов пока нет: заведи первый в приложении.' });
      return null;
    }
    const target = action === 'backlog' ? 'backlog' : 'card';
    const query = args.trim().toLowerCase();
    if (query) {
      const exact = projects.filter(project => project.name.toLowerCase() === query);
      const matches =
        exact.length > 0
          ? exact
          : projects.filter(project => project.name.toLowerCase().startsWith(query));
      if (matches.length === 1 && matches[0]) {
        this.current = matches[0].id;
        return matches[0];
      }
      const choice = projectsMessage(matches.length > 0 ? matches : projects, target);
      await reply.open({
        ...choice,
        text:
          matches.length === 0
            ? `Проект «${escapeHtml(args.trim())}» не найден. Выбери:`
            : 'Подходит несколько проектов, выбери:',
      });
      return null;
    }
    const current = projects.find(project => project.id === this.current);
    if (current) return current;
    if (projects.length === 1 && projects[0]) return projects[0];
    await reply.open(projectsMessage(projects, target));
    return null;
  }

  private async projects(): Promise<ProjectSummary[] | null> {
    const result = await this.router.invoke('projects.list', null);
    return result.ok ? result.value : null;
  }

  private async project(projectId: string): Promise<ProjectSummary | null> {
    return (await this.projects())?.find(project => project.id === projectId) ?? null;
  }
}

function noteFingerprint(note: AgentNote): string {
  return fingerprint(note.id);
}
