#!/usr/bin/env node
// CLI Autopilot: те же вызовы, что у окна, через сокет запущенного приложения
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createConnection } from 'node:net';
import { homedir, userInfo } from 'node:os';
import { join, resolve } from 'node:path';

// Тот же адрес, что у приложения: именованный канал на Windows, файл в папке данных на macOS и Linux
function socketPath() {
  if (process.platform === 'win32') return `\\\\.\\pipe\\autopilot-${userInfo().username}`;
  if (process.platform === 'darwin')
    return join(homedir(), 'Library', 'Application Support', 'Autopilot', 'control.sock');
  return join(
    process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'),
    'Autopilot',
    'control.sock',
  );
}

// Сессии цикла получают точный адрес в окружении: так команда работает и у сборки из исходников
const SOCKET = process.env.AUTOPILOT_SOCKET || socketPath();

const NOTE_SCOPES = {
  next: 'следующей итерации',
  always: 'пока не отменю',
  plan: 'при планировании',
};

const HELP = `autopilot — пульт автономного цикла Claude Code

  autopilot                      открыть приложение
  autopilot list                 проекты и состояние циклов
  autopilot status [проект]      состояние цикла
  autopilot start <проект> [--dirty]   запустить (--dirty: с незакоммиченными правками)
  autopilot stop <проект> [--now|--revert]  остановить после итерации (--now: немедленно, правки остаются;
                                 --revert: немедленно, правки итерации откатываются)
  autopilot skip <проект>        прервать текущую итерацию, цикл продолжится
  autopilot plan <проект> [--dirty]    одна сессия планирования
  autopilot review <проект> [--project] ревью новых коммитов (или всего проекта)
  autopilot note <проект> <текст> [--always|--plan]  указание агенту: следующей итерации, пока не отменю
                                 (--always) или при планировании (--plan); без текста — показать очередь
  autopilot steer <проект> <текст>     поправить агента на ходу: сессия продолжится с указанием
  autopilot log <проект> [N]     последние строки журнала
  autopilot call <канал> [json]  любой вызов API
  autopilot task <команда>       бэклог из сессии агента цикла: autopilot task help

Проект — имя или путь к папке.`;

const PHASES = {
  stopped: 'остановлен',
  starting: 'запускается',
  working: 'работает',
  verifying: 'проверка',
  fixing: 'починка',
  'rolling-back': 'откат',
  'idle-pause': 'пауза',
  'fail-pause': 'пауза после отката',
  'waiting-limit': 'ждёт лимит',
  stopping: 'останавливается',
};

function request(channel, input) {
  return new Promise((resolveRequest, reject) => {
    const socket = createConnection(SOCKET);
    let buffer = '';
    socket.setEncoding('utf8');
    socket.on('connect', () => socket.write(`${JSON.stringify({ channel, input })}\n`));
    socket.on('data', chunk => {
      buffer += chunk;
      const newline = buffer.indexOf('\n');
      if (newline === -1) return;
      socket.end();
      const reply = JSON.parse(buffer.slice(0, newline));
      if (reply.ok) resolveRequest(reply.value);
      else reject(new Error(reply.error.message));
    });
    socket.on('error', () =>
      reject(new Error('Autopilot не запущен: открой приложение или выполни autopilot')),
    );
  });
}

async function findProject(ref) {
  if (!ref) throw new Error('Укажи проект: имя или путь');
  const projects = await request('projects.list', null);
  const path = resolve(ref);
  const found =
    projects.find(project => project.rootDir === path) ??
    projects.filter(project => project.name.toLowerCase() === ref.toLowerCase());
  if (Array.isArray(found)) {
    if (found.length === 1) return found[0];
    throw new Error(
      found.length === 0 ? `Проект «${ref}» не найден` : `Имя «${ref}» неоднозначно: укажи путь`,
    );
  }
  return found;
}

function describe(project) {
  const status = project.status;
  const parts = [`${project.name}: ${PHASES[status.phase] ?? status.phase}`];
  if (status.iteration) parts.push(`итерация ${status.iteration}`);
  if (status.task)
    parts.push(status.task.length > 90 ? `${status.task.slice(0, 90)}…` : status.task);
  if (status.stopRequested && status.phase !== 'stopped') parts.push('остановится после итерации');
  if (status.phase === 'stopped' && status.message) parts.push(status.message);
  return parts.join(' · ');
}

// Открыть приложение: установленное на macOS, иначе собранное из исходников рядом со скриптом
async function openApp() {
  const local = resolve(new URL('..', import.meta.url).pathname);
  if (process.platform === 'darwin' && existsSync('/Applications/Autopilot.app')) {
    spawn('open', ['-a', 'Autopilot'], { detached: true, stdio: 'ignore' }).unref();
    return;
  }
  spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'start'], {
    cwd: local,
    detached: true,
    stdio: 'ignore',
  }).unref();
}

const TASK_HELP = `autopilot task — бэклог из сессии агента цикла

  autopilot task show              текущая задача и подзадача целиком
  autopilot task done "что сделано"  подзадача готова и закоммичена
  autopilot task split <<'EOF'     подзадача велика: части встанут сразу за текущей
  [{"title":"…","body":"…","tags":[]}]
  EOF
  autopilot task block "почему"    задачу не сделать без нарушения требований: она уйдёт человеку
  autopilot task add <<'EOF'       новые задачи в конец бэклога (JSON как у split)
  autopilot task list              открытые задачи коротко
  autopilot task search "слова"    сделанное и заблокированное раньше

Текст команды — аргументами или на stdin; JSON для split и add — списком или одним объектом.`;

const STDIN_COMMANDS = new Set(['split', 'add']);

// Текст на stdin (heredoc агента); из терминала без ввода — пусто
async function readStdin() {
  if (process.stdin.isTTY) return '';
  let text = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) text += chunk;
  return text;
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const flags = new Set(args.filter(arg => arg.startsWith('--')));
  const positional = args.filter(arg => !arg.startsWith('--'));
  switch (command) {
    case undefined:
      await openApp();
      return;
    case 'help':
    case '--help':
    case '-h':
      console.log(HELP);
      return;
    case 'list': {
      const projects = await request('projects.list', null);
      if (projects.length === 0) console.log('Проектов нет');
      for (const project of projects) console.log(describe(project));
      return;
    }
    case 'status': {
      if (positional[0]) console.log(describe(await findProject(positional[0])));
      else
        for (const project of await request('projects.list', null)) console.log(describe(project));
      return;
    }
    case 'start': {
      const project = await findProject(positional[0]);
      await request('loop.start', { projectId: project.id, allowDirty: flags.has('--dirty') });
      console.log(`${project.name}: цикл запущен`);
      return;
    }
    case 'stop': {
      const project = await findProject(positional[0]);
      const mode = flags.has('--revert') ? 'revert' : flags.has('--now') ? 'now' : 'soft';
      await request('loop.stop', { projectId: project.id, mode });
      const told = {
        soft: 'остановится после текущей итерации',
        now: 'останавливается немедленно',
        revert: 'останавливается, правки итерации откатываются',
      };
      console.log(`${project.name}: ${told[mode]}`);
      return;
    }
    case 'note': {
      const project = await findProject(positional[0]);
      const text = positional.slice(1).join(' ').trim();
      if (!text) {
        const notes = await request('notes.list', { projectId: project.id });
        if (notes.length === 0) console.log(`${project.name}: указаний нет`);
        for (const note of notes) console.log(`[${NOTE_SCOPES[note.scope]}] ${note.text}`);
        return;
      }
      const scope = flags.has('--always') ? 'always' : flags.has('--plan') ? 'plan' : 'next';
      await request('notes.add', { projectId: project.id, text, scope });
      console.log(`${project.name}: указание добавлено (${NOTE_SCOPES[scope]})`);
      return;
    }
    case 'steer': {
      const project = await findProject(positional[0]);
      const text = positional.slice(1).join(' ').trim();
      if (!text) throw new Error('Нужен текст указания');
      await request('loop.steer', { projectId: project.id, text });
      console.log(`${project.name}: агент остановлен и продолжит с указанием`);
      return;
    }
    case 'skip': {
      const project = await findProject(positional[0]);
      await request('loop.abortIteration', { projectId: project.id });
      console.log(`${project.name}: итерация прерывается, её правки откатятся`);
      return;
    }
    case 'plan': {
      const project = await findProject(positional[0]);
      await request('loop.planOnce', { projectId: project.id, allowDirty: flags.has('--dirty') });
      console.log(`${project.name}: сессия планирования запущена`);
      return;
    }
    case 'review': {
      const project = await findProject(positional[0]);
      const scope = flags.has('--project') ? 'project' : 'new';
      await request('loop.reviewOnce', { projectId: project.id, allowDirty: false, scope });
      console.log(
        `${project.name}: ревью ${scope === 'project' ? 'всего проекта' : 'новых коммитов'} запущено или поставлено перед следующей итерацией`,
      );
      return;
    }
    case 'log': {
      const project = await findProject(positional[0]);
      const lines = await request('loop.log', {
        projectId: project.id,
        limit: Number(positional[1] ?? 30),
      });
      for (const line of lines)
        console.log(`${new Date(line.at).toLocaleTimeString('ru-RU')} ${line.text}`);
      return;
    }
    case 'task': {
      const [sub = 'help', ...rest] = args;
      if (sub === 'help' || sub === '--help') {
        console.log(TASK_HELP);
        return;
      }
      const token = process.env.AUTOPILOT_TASK_TOKEN;
      if (!token) throw new Error('Команды бэклога доступны только в сессии цикла Autopilot');
      // JSON для split и add обычно приходит heredoc-ом; остальным командам stdin не нужен — не ждать его
      const text =
        rest.length > 0 ? rest.join(' ') : STDIN_COMMANDS.has(sub) ? await readStdin() : '';
      console.log(await request('agent.task', { token, command: sub, text }));
      return;
    }
    case 'call': {
      const [channel, json] = positional;
      console.log(JSON.stringify(await request(channel, json ? JSON.parse(json) : null), null, 2));
      return;
    }
    default:
      console.log(HELP);
      process.exitCode = 1;
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
