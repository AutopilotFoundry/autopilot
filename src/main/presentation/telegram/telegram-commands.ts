import type { ApiResult, ProjectSummary, TelegramIterationEvents } from '@shared/api';
import { LOCALES } from '@shared/i18n';
import { isImageFile } from '@shared/loop';
import type { AgentNote, NoteScope, SteerMode } from '@shared/loop';
import { reportRangeSchema } from '@shared/report';

import type { SettingsRepository } from '../../modules/settings';
import { escapeHtml } from '../../platform/telegram/telegram-client';
import type { OutgoingMessage } from '../../platform/telegram/telegram-client';
import { formatTime, t, translatorFor } from '../../shared/i18n';
import type { ApiRouter } from '../ipc/api-router';

import { fingerprint, isTaskOp, TelegramBacklog } from './telegram-backlog';
import {
  chunk,
  cut,
  expandable,
  haltConfirm,
  mergeTag,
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

const COMMANDS = [
  'status',
  'run',
  'stop',
  'skip',
  'plan',
  'review',
  'backlog',
  'task',
  'note',
  'steer',
  'log',
  'report',
  'notify',
  'help',
] as const;

// Команды бота с описанием на языке интерфейса; при смене языка бот обновляет их в Telegram
export function botCommands(): { command: string; description: string }[] {
  return COMMANDS.map(command => ({ command, description: t(`telegram:commands.${command}`) }));
}

// Кнопки внизу чата: один невысокий ряд, главные разделы всегда под рукой, команды помнить не нужно
type MenuAction = 'projects' | 'backlog' | 'more' | 'help';

// Нажатая кнопка меню. Клавиатура остаётся в чате после смены языка, а у кого-то — с подписями прежних версий
// (уведомления, справка), поэтому подписи сверяются на всех языках
function menuAction(text: string): MenuAction | null {
  for (const locale of LOCALES) {
    const tr = translatorFor(locale);
    if (text === tr('telegram:menu.projects')) return 'projects';
    if (text === tr('telegram:menu.backlog')) return 'backlog';
    if (text === tr('telegram:menu.more') || text === tr('telegram:legacyMenu.notify'))
      return 'more';
    if (text === tr('telegram:legacyMenu.help')) return 'help';
  }
  return null;
}

export function menuKeyboard(): OutgoingMessage {
  return {
    text: '',
    keyboard: [[t('telegram:menu.projects'), t('telegram:menu.backlog'), t('telegram:menu.more')]],
    placeholder: t('telegram:placeholder'),
  };
}

export function isMenuText(text: string): boolean {
  return menuAction(text) !== null;
}

export function welcomeText(): string {
  return t('telegram:welcome');
}

function noteKind(kind: NoteScope | 'steer' | 'revert'): string {
  return t(`telegram:noteKind.${kind}`);
}

function scopeLabel(scope: NoteScope): string {
  return t(`telegram:scope.${scope}`);
}

// Подтверждения решающих кнопок: что именно сделает действие
function confirmText(
  action: string,
  project: ProjectSummary,
): { title: string; yes: string; about: string } | null {
  switch (action) {
    case 'run':
      return {
        title: t('telegram:confirm.run.title'),
        yes: t('telegram:confirm.run.yes'),
        about: t('telegram:confirm.run.about', { tasks: tasksCount(project.openTasks) }),
      };
    case 'plan':
      return {
        title: t('telegram:confirm.plan.title'),
        yes: t('telegram:confirm.plan.yes'),
        about: t('telegram:confirm.plan.about'),
      };
    case 'stop':
      return {
        title: t('telegram:confirm.stop.title'),
        yes: t('telegram:confirm.stop.yes'),
        about:
          project.status.iteration !== null
            ? t('telegram:confirm.stop.aboutIteration', { number: project.status.iteration })
            : t('telegram:confirm.stop.about'),
      };
    case 'skip':
      return {
        title: t('telegram:confirm.skip.title'),
        yes: t('telegram:confirm.skip.yes'),
        about: t('telegram:confirm.skip.about'),
      };
    default:
      return null;
  }
}

// Файл из сообщения Telegram, ещё не сохранённый в проект
export interface IncomingFile {
  name: string;
  data: Buffer;
}

function filesLine(count: number): string {
  if (count === 0) return '';
  return t('telegram:files', { count });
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
        return reply.open({ text: t('telegram:unknownCommand', { name: escapeHtml(name) }) });
    }
  }

  // Текст без команды: кнопка меню, ответ на «➕ Задача» / «✍️ Указание» или свободный текст — что с ним сделать, решает человек
  // files — фото и документы сообщения (альбом целиком); они сохраняются в проект, когда ясно, куда их отдать
  public async text(text: string, reply: Reply, files: IncomingFile[] = []): Promise<void> {
    const menu = menuAction(text);
    if (menu === 'projects') return this.status('', reply);
    if (menu === 'backlog') return this.command('backlog', '', reply);
    if (menu === 'more') return reply.open(this.moreMessage());
    if (menu === 'help') return this.help(reply);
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
    if (!projects) return reply.open({ text: t('telegram:noAnswer') });
    if (projects.length === 0) return reply.open({ text: t('telegram:noProjects') });
    const id = this.remember(text, files);
    const project =
      projects.find(item => item.id === this.current) ??
      (projects.length === 1 ? projects[0] : undefined);
    if (!project) {
      return reply.open({
        text: t('telegram:whichProject', {
          files: filesLine(files.length),
          text: escapeHtml(cut(text || t('telegram:noCaption'), 300)),
        }),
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
      return reply.update({
        text: t('telegram:help'),
        buttons: [[{ text: t('telegram:buttons.back'), data: 'more' }]],
      });
    if (action === 'ev') return this.toggleEvent(projectId, arg, reply);
    const project = await this.project(projectId);
    if (!project) return reply.toast(t('telegram:projectNotFound'));
    this.current = project.id;
    switch (action) {
      case 'open':
        return reply.open(await this.card(project));
      case 'card':
        return reply.update(await this.card(project));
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
        if (!isTaskOp(op)) return reply.toast(t('telegram:staleButton'));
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
      case 'mg':
      case 'mr':
      case 'md':
      case 'mdy':
        return this.mergeButton(project, action, Number(arg), args[1] ?? '', reply);
      case 'sk':
        return this.skipSlot(project, Number(arg), args[1] === 'y', reply);
      case 'tp':
        return this.pendingFor(project, Number(arg), reply);
      case 'tn':
      case 'ta':
      case 'tl':
      case 'ts':
      case 'tr':
      case 'tk':
        return this.applyPending(project, action, Number(arg), reply, slotArg(args[1]));
      default:
        return this.action(action, project, reply, arg === 'y');
    }
  }

  private help(reply: Reply): Promise<void> {
    return reply.open({ ...menuKeyboard(), text: t('telegram:help') });
  }

  private remember(text: string, files: IncomingFile[] = []): number {
    this.pendingSeq += 1;
    this.pending = { id: this.pendingSeq, text, files };
    return this.pendingSeq;
  }

  private async status(args: string, reply: Reply): Promise<void> {
    if (args.trim()) {
      const project = await this.resolve(args, reply, 'status');
      if (project) await reply.open(await this.card(project));
      return;
    }
    const projects = await this.projects();
    if (!projects) return reply.open({ text: t('telegram:noAnswer') });
    if (projects.length === 1 && projects[0]) {
      this.current = projects[0].id;
      return reply.open(await this.card(projects[0], undefined, true));
    }
    return reply.open(projectsMessage(projects));
  }

  private async listUpdate(reply: Reply): Promise<void> {
    const projects = await this.projects();
    if (projects) await reply.update(projectsMessage(projects));
  }

  // Карточка проекта с очередью слияния: её ветки, которым нужен человек, получают кнопки
  private async card(
    project: ProjectSummary,
    notice?: string,
    single?: boolean,
  ): Promise<OutgoingMessage> {
    const merges = await this.router.invoke('loop.merges', { projectId: project.id });
    return projectCard(
      project,
      notice,
      single ?? (await this.single()),
      merges.ok ? merges.value : [],
    );
  }

  // Решение по ветке очереди слияния из карточки. Метка в кнопке сверяется с веткой: устаревшая кнопка не тронет
  // другую ветку; убрать из очереди — только после подтверждения
  private async mergeButton(
    project: ProjectSummary,
    action: 'mg' | 'mr' | 'md' | 'mdy',
    index: number,
    tag: string,
    reply: Reply,
  ): Promise<void> {
    const list = await this.router.invoke('loop.merges', { projectId: project.id });
    const entry = list.ok ? list.value[index] : undefined;
    if (!entry || mergeTag(entry) !== tag) return reply.toast(t('telegram:staleButton'));
    if (action === 'md')
      return reply.update({
        text: t('telegram:mergeDrop', {
          title: escapeHtml(entry.title),
          branch: escapeHtml(entry.branch),
        }),
        buttons: [
          [{ text: t('telegram:buttons.mergeDrop'), data: `mdy:${project.id}:${index}:${tag}` }],
          [{ text: t('telegram:buttons.back'), data: `card:${project.id}` }],
        ],
      });
    const kind = action === 'mg' ? 'merge' : action === 'mr' ? 'retry' : 'drop';
    const result = await this.router.invoke('loop.mergeAction', {
      projectId: project.id,
      itemId: entry.itemId ?? entry.id,
      action: kind,
    });
    const fresh = (await this.project(project.id)) ?? project;
    return reply.update(
      await this.card(
        fresh,
        result.ok
          ? t(`telegram:done.merge.${kind}`, { title: entry.title })
          : t('telegram:failed', { error: result.error.message }),
      ),
    );
  }

  // Прервать итерацию одного слота: сначала подтверждение
  private async skipSlot(
    project: ProjectSummary,
    slot: number,
    confirmed: boolean,
    reply: Reply,
  ): Promise<void> {
    if (!confirmed)
      return reply.update({
        text: `<b>${escapeHtml(project.name)}</b> · ${t('telegram:confirm.skip.title')}\n\n${t('telegram:skipSlot', { slot })}`,
        buttons: [
          [{ text: t('telegram:confirm.skip.yes'), data: `sk:${project.id}:${slot}:y` }],
          [{ text: t('telegram:buttons.back'), data: `card:${project.id}` }],
        ],
      });
    const result = await this.router.invoke('loop.abortIteration', { projectId: project.id, slot });
    const fresh = (await this.project(project.id)) ?? project;
    return reply.update(
      await this.card(
        fresh,
        result.ok ? t('telegram:done.skip') : t('telegram:failed', { error: result.error.message }),
      ),
    );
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
    const question = confirmText(action, project);
    if (question && !confirmed) {
      return reply.update({
        text: `<b>${escapeHtml(project.name)}</b> · ${question.title}\n\n${question.about}`,
        buttons: [
          [{ text: question.yes, data: `${action}:${projectId}:y` }],
          [{ text: t('telegram:buttons.back'), data: `card:${projectId}` }],
        ],
      });
    }
    const single = await this.single();
    const after = async (result: ApiResult<unknown>, done: string): Promise<void> => {
      const fresh = (await this.project(projectId)) ?? project;
      if (result.ok) return reply.update(await this.card(fresh, done, single));
      if (result.error.code === 'repo-dirty') {
        return reply.update({
          text: t('telegram:dirty', {
            project: escapeHtml(project.name),
            error: escapeHtml(result.error.message),
          }),
          buttons: [
            [{ text: t('telegram:buttons.runDirty'), data: `rund:${projectId}` }],
            [{ text: t('telegram:buttons.back'), data: `card:${projectId}` }],
          ],
        });
      }
      return reply.update(
        await this.card(fresh, t('telegram:failed', { error: result.error.message }), single),
      );
    };
    switch (action) {
      case 'run':
        return after(
          await this.router.invoke('loop.start', { projectId, allowDirty: false }),
          t('telegram:done.run'),
        );
      case 'rund':
        return after(
          await this.router.invoke('loop.start', { projectId, allowDirty: true }),
          t('telegram:done.runDirty'),
        );
      case 'plan':
        return after(
          await this.router.invoke('loop.planOnce', { projectId, allowDirty: false }),
          t('telegram:done.plan'),
        );
      case 'review':
        return after(
          await this.router.invoke('loop.reviewOnce', {
            projectId,
            allowDirty: false,
            scope: 'new',
          }),
          t('telegram:done.review'),
        );
      case 'stop':
        return after(
          await this.router.invoke('loop.stop', { projectId, mode: 'soft', source: 'telegram' }),
          t('telegram:done.stop'),
        );
      case 'now':
        return after(
          await this.router.invoke('loop.stop', { projectId, mode: 'now', source: 'telegram' }),
          t('telegram:done.now'),
        );
      case 'rev':
        return after(
          await this.router.invoke('loop.stop', { projectId, mode: 'revert', source: 'telegram' }),
          t('telegram:done.revert'),
        );
      case 'keep':
        return after(
          await this.router.invoke('loop.cancelStop', { projectId }),
          t('telegram:done.keep'),
        );
      case 'wake':
        return after(
          await this.router.invoke('loop.skipPause', { projectId }),
          t('telegram:done.wake'),
        );
      case 'skip':
        return after(
          await this.router.invoke('loop.abortIteration', { projectId }),
          t('telegram:done.skip'),
        );
      case 'log':
        return this.log(project, reply);
      case 'report':
        return reply.update(reportRanges(project));
      default:
        return reply.toast(t('telegram:staleButton'));
    }
  }

  // Журнал: последние строки видны сразу, ранние свёрнуты
  private async log(project: ProjectSummary, reply: Reply): Promise<void> {
    const result = await this.router.invoke('loop.log', { projectId: project.id, limit: 30 });
    if (!result.ok) return reply.toast(result.error.message);
    const icons = { info: '·', warn: '⚠️', error: '❌' };
    const lines = result.value.map(
      line => `${formatTime(new Date(line.at))} ${icons[line.level]} ${cut(line.text, 160)}`,
    );
    const recent = lines.slice(-5);
    const earlier = lines.slice(0, -5);
    await reply.update({
      text: [
        t('telegram:journal', { project: escapeHtml(project.name) }),
        ...(earlier.length > 0 ? [expandable(earlier.join('\n'))] : []),
        recent.length > 0
          ? `<blockquote>${escapeHtml(recent.join('\n'))}</blockquote>`
          : t('telegram:journalEmpty'),
      ].join('\n'),
      buttons: [
        [
          { text: t('telegram:buttons.project'), data: `card:${project.id}` },
          { text: t('telegram:buttons.refresh'), data: `log:${project.id}` },
        ],
      ],
    });
  }

  private async report(project: ProjectSummary, range: string, reply: Reply): Promise<void> {
    const parsed = reportRangeSchema.safeParse(range);
    if (!parsed.success) return reply.toast(t('telegram:staleButton'));
    await reply.toast(t('telegram:buildingReport'));
    const result = await this.router.invoke('reports.build', {
      projectId: project.id,
      range: parsed.data,
    });
    if (!result.ok)
      return reply.update({
        text: escapeHtml(result.error.message),
        buttons: [[{ text: t('telegram:buttons.back'), data: `rep:${project.id}` }]],
      });
    await reply.update({
      text: reportText(project.name, result.value),
      buttons: [
        [
          { text: t('telegram:buttons.periods'), data: `rep:${project.id}` },
          { text: t('telegram:buttons.project'), data: `card:${project.id}` },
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
      this.noteDone(project, result, noteKind(name === 'note' ? 'next' : 'steer'), text),
    );
  }

  private async textTarget(
    args: string,
    reply: Reply,
    name: string,
  ): Promise<{ project: ProjectSummary; text: string } | null> {
    const projects = await this.projects();
    if (!projects) {
      await reply.open({ text: t('telegram:noAnswer') });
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
        text: t('telegram:nameFirst', {
          command: name,
          projects: projects.map(item => escapeHtml(item.name)).join(', '),
        }),
      });
      return null;
    }
    this.current = project.id;
    return { project, text: (named ? rest.join(' ') : args).trim() };
  }

  private notePrompt(project: ProjectSummary): OutgoingMessage {
    return {
      text: t('telegram:notePrompt', { project: escapeHtml(project.name) }),
      buttons: [[{ text: t('telegram:buttons.cancel'), data: `card:${project.id}` }]],
    };
  }

  private textChoice(
    project: ProjectSummary,
    id: number,
    text: string,
    files = 0,
  ): OutgoingMessage {
    const rows = [
      [{ text: t('telegram:buttons.noteNext'), data: `tn:${project.id}:${id}` }],
      [
        { text: t('telegram:buttons.noteAlways'), data: `ta:${project.id}:${id}` },
        { text: t('telegram:buttons.notePlan'), data: `tl:${project.id}:${id}` },
      ],
      [{ text: t('telegram:buttons.noteTask'), data: `tk:${project.id}:${id}` }],
    ];
    if (project.status.phase !== 'stopped')
      rows.unshift([{ text: t('telegram:buttons.steerNow'), data: `sc:${project.id}:${id}` }]);
    return {
      text: t('telegram:textChoice', {
        project: escapeHtml(project.name),
        what: files > 0 ? t('telegram:message') : t('telegram:text'),
        files: filesLine(files),
        text: escapeHtml(cut(text || t('telegram:noCaption'), 1500)),
      }),
      buttons: [...rows, [{ text: t('telegram:buttons.cancel'), data: `card:${project.id}` }]],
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
        text: t('telegram:failed', { error: escapeHtml(result.error.message) }),
        buttons: [[{ text: t('telegram:buttons.project'), data: `card:${project.id}` }]],
      };
    return {
      text: t('telegram:noteDone', {
        project: escapeHtml(project.name),
        what,
        text: escapeHtml(cut(text, 1500)),
      }),
      buttons: [[{ text: t('telegram:buttons.project'), data: `card:${project.id}` }]],
    };
  }

  private async pendingFor(project: ProjectSummary, id: number, reply: Reply): Promise<void> {
    if (!this.pending || this.pending.id !== id) return reply.toast(t('telegram:processed'));
    await reply.update(this.textChoice(project, id, this.pending.text, this.pending.files.length));
  }

  private async applyPending(
    project: ProjectSummary,
    action: 'tn' | 'ta' | 'tl' | 'ts' | 'tr' | 'tk',
    id: number,
    reply: Reply,
    slot: number | null = null,
  ): Promise<void> {
    if (!this.pending || this.pending.id !== id) return reply.toast(t('telegram:processed'));
    const pending = this.pending;
    const text = pending.text;
    this.pending = null;
    if (action === 'tk') return reply.update(await this.addTask(project, text, pending.files));
    if (pending.files.length > 0) await reply.toast(t('telegram:savingFiles'));
    const saved = await this.saveFiles(project, pending.files);
    if (!saved.ok) {
      this.pending = pending;
      return reply.update(this.noteDone(project, saved, '', text));
    }
    const attachments = saved.value.map(item => item.file);
    const body = text || t('telegram:seeAttachments');
    if (action === 'ts' || action === 'tr') {
      const mode: SteerMode = action === 'tr' ? 'revert' : 'continue';
      const result = await this.router.invoke('loop.steer', {
        projectId: project.id,
        text: body,
        mode,
        attachments,
        ...(slot !== null ? { slot } : {}),
      });
      if (!result.ok) this.pending = pending;
      return reply.update(
        this.noteDone(project, result, noteKind(action === 'tr' ? 'revert' : 'steer'), text),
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
    await reply.update(this.noteDone(project, result, noteKind(scopes[action]), text));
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
    const [title = '', ...rest] = (text.trim() || t('telegram:attachmentsTask')).split('\n');
    return this.backlog.add(project, [title, ...rest, ...lines].join('\n'));
  }

  // Поправка на ходу: продолжить с правками итерации или откатить их и начать задачу заново — как в окне приложения
  private async steerChoice(project: ProjectSummary, id: number, reply: Reply): Promise<void> {
    if (!this.pending || this.pending.id !== id) return reply.toast(t('telegram:processed'));
    // При параллельной работе поправка идёт агенту выбранного слота: кнопки на каждый слот за работой
    const busy = project.status.slots.filter(
      slot => slot.iteration !== null && (slot.phase === 'working' || slot.phase === 'fixing'),
    );
    const targets: { label: string; suffix: string; phase: string }[] =
      project.status.slots.length > 0
        ? busy.map(slot => ({
            label: `${t('telegram:steer.slot', { slot: slot.slot })} `,
            suffix: `:${slot.slot}`,
            phase: slot.phase,
          }))
        : [{ label: '', suffix: '', phase: project.status.phase }];
    const rows = targets.flatMap(target => [
      [
        {
          text: `${target.label}${t('telegram:buttons.steerContinue')}`,
          data: `ts:${project.id}:${id}${target.suffix}`,
        },
      ],
      ...(target.phase === 'working'
        ? [
            [
              {
                text: `${target.label}${t('telegram:buttons.steerRevert')}`,
                data: `tr:${project.id}:${id}${target.suffix}`,
              },
            ],
          ]
        : []),
    ]);
    const working = targets.some(target => target.phase === 'working');
    await reply.update({
      text: [
        t('telegram:steer.title', { project: escapeHtml(project.name) }),
        `<blockquote expandable>${escapeHtml(cut(this.pending.text, 1500))}</blockquote>`,
        t('telegram:steer.question'),
        t('telegram:steer.safe'),
        ...(working ? [] : [t('telegram:steer.working')]),
      ].join('\n'),
      buttons: [...rows, [{ text: t('telegram:buttons.back'), data: `tp:${project.id}:${id}` }]],
    });
  }

  // Действующие указания проекта: разовые, постоянные и для планирования; каждое снимается кнопкой
  private async notesMessage(project: ProjectSummary, notice?: string): Promise<OutgoingMessage> {
    const result = await this.router.invoke('notes.list', { projectId: project.id });
    const back = [
      { text: t('telegram:buttons.project'), data: `card:${project.id}` },
      { text: t('telegram:buttons.newNote'), data: `note:${project.id}` },
    ];
    if (!result.ok)
      return {
        text: t('telegram:notes.failed', { error: escapeHtml(result.error.message) }),
        buttons: [back],
      };
    const notes = result.value;
    const lines = [t('telegram:notes.title', { project: escapeHtml(project.name) }), ''];
    if (notes.length === 0) lines.push(t('telegram:notes.empty'));
    notes.forEach((note, index) =>
      lines.push(
        `<b>${index + 1}.</b> <i>${scopeLabel(note.scope)}</i>\n${escapeHtml(cut(note.text, 300))}`,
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
      return reply.update(await this.notesMessage(project, t('telegram:notes.changed')));
    const result = await this.router.invoke('notes.remove', {
      projectId: project.id,
      noteId: note.id,
    });
    await reply.update(
      await this.notesMessage(
        project,
        result.ok
          ? t('telegram:notes.removed', { index: index + 1 })
          : t('telegram:failed', { error: result.error.message }),
      ),
    );
  }

  // «Ещё»: уведомления переключаются прямо здесь, справка — по кнопке
  private moreMessage(): OutgoingMessage {
    const notify = this.notifyMessage();
    return {
      ...notify,
      buttons: [...(notify.buttons ?? []), [{ text: t('telegram:buttons.help'), data: 'help' }]],
    };
  }

  private notifyMessage(): OutgoingMessage {
    const events = this.settings.get().telegram.events;
    const mark = (on: boolean): string => (on ? '✅' : '▫️');
    const iterations: { value: TelegramIterationEvents; text: string }[] = [
      { value: 'all', text: t('telegram:buttons.eventsAll') },
      { value: 'failures', text: t('telegram:buttons.eventsFailures') },
      { value: 'off', text: t('telegram:buttons.eventsOff') },
    ];
    return {
      text: t('telegram:notify'),
      buttons: [
        iterations.map(option => ({
          text: `${events.iterations === option.value ? '● ' : ''}${option.text}`,
          data: `ev:it:${option.value}`,
        })),
        [
          { text: `${mark(events.stops)} ${t('telegram:buttons.stops')}`, data: 'ev:stops:' },
          { text: `${mark(events.limits)} ${t('telegram:buttons.limits')}`, data: 'ev:limits:' },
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
    else return reply.toast(t('telegram:staleButton'));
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
      await reply.open({ text: t('telegram:noAnswer') });
      return null;
    }
    if (projects.length === 0) {
      await reply.open({ text: t('telegram:noProjects') });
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
            ? t('telegram:resolve.notFound', { name: escapeHtml(args.trim()) })
            : t('telegram:resolve.several'),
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

// Номер слота из кнопки; без него — поправка без слота (один слот)
function slotArg(value: string | undefined): number | null {
  const slot = Number(value);
  return Number.isInteger(slot) && slot > 0 ? slot : null;
}
