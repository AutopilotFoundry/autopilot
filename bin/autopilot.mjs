#!/usr/bin/env node
// CLI Autopilot: те же вызовы, что у окна, через сокет запущенного приложения
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createConnection } from 'node:net';
import { homedir, userInfo } from 'node:os';
import { join, resolve } from 'node:path';

import { INTL_TAGS, systemLocale, TEXTS } from './cli-texts.mjs';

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

// Язык ответа — язык интерфейса приложения: CLI спрашивает его один раз, при первом выводе. Без приложения — язык
// системы. AUTOPILOT_LOCALE (его ставит сессия цикла) избавляет от лишнего запроса
let locale = TEXTS[process.env.AUTOPILOT_LOCALE] ? process.env.AUTOPILOT_LOCALE : null;

async function texts() {
  if (!locale) {
    const settings = await request('app.settings', null).catch(() => null);
    locale = settings && TEXTS[settings.locale] ? settings.locale : systemLocale();
  }
  return TEXTS[locale];
}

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
    socket.on('error', () => reject(new Error(TEXTS[locale ?? systemLocale()].notRunning)));
  });
}

async function findProject(ref) {
  const text = await texts();
  if (!ref) throw new Error(text.noProject);
  const projects = await request('projects.list', null);
  const path = resolve(ref);
  const found =
    projects.find(project => project.rootDir === path) ??
    projects.filter(project => project.name.toLowerCase() === ref.toLowerCase());
  if (Array.isArray(found)) {
    if (found.length === 1) return found[0];
    throw new Error(found.length === 0 ? text.notFound(ref) : text.ambiguous(ref));
  }
  return found;
}

function describe(project, text) {
  const status = project.status;
  const parts = [`${project.name}: ${text.phases[status.phase] ?? status.phase}`];
  if (status.iteration) parts.push(text.iteration(status.iteration));
  if (status.task)
    parts.push(status.task.length > 90 ? `${status.task.slice(0, 90)}…` : status.task);
  if (status.stopRequested && status.phase !== 'stopped') parts.push(text.stopping);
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

const STDIN_COMMANDS = new Set(['split', 'add', 'edit']);
const MEDIA_STDIN_COMMANDS = new Set(['generate', 'release']);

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
  // --slot=N — слот параллельной работы для steer и skip; без него — единственный идущий
  const slotFlag = args.find(arg => arg.startsWith('--slot='));
  const slot = slotFlag ? { slot: Number(slotFlag.slice('--slot='.length)) } : {};
  switch (command) {
    case undefined:
      await openApp();
      return;
    case 'help':
    case '--help':
    case '-h':
      console.log((await texts()).help);
      return;
    case 'list': {
      const text = await texts();
      const projects = await request('projects.list', null);
      if (projects.length === 0) console.log(text.noProjects);
      for (const project of projects) console.log(describe(project, text));
      return;
    }
    case 'status': {
      const text = await texts();
      if (positional[0]) console.log(describe(await findProject(positional[0]), text));
      else
        for (const project of await request('projects.list', null))
          console.log(describe(project, text));
      return;
    }
    case 'start': {
      const project = await findProject(positional[0]);
      await request('loop.start', { projectId: project.id, allowDirty: flags.has('--dirty') });
      console.log((await texts()).started(project.name));
      return;
    }
    case 'stop': {
      const project = await findProject(positional[0]);
      const mode = flags.has('--revert') ? 'revert' : flags.has('--now') ? 'now' : 'soft';
      await request('loop.stop', { projectId: project.id, mode });
      console.log(`${project.name}: ${(await texts()).stop[mode]}`);
      return;
    }
    case 'note': {
      const project = await findProject(positional[0]);
      const told = await texts();
      const text = positional.slice(1).join(' ').trim();
      if (!text) {
        const notes = await request('notes.list', { projectId: project.id });
        if (notes.length === 0) console.log(told.noNotes(project.name));
        for (const note of notes) console.log(`[${told.scopes[note.scope]}] ${note.text}`);
        return;
      }
      const scope = flags.has('--always') ? 'always' : flags.has('--plan') ? 'plan' : 'next';
      await request('notes.add', { projectId: project.id, text, scope });
      console.log(told.noteAdded(project.name, told.scopes[scope]));
      return;
    }
    case 'steer': {
      const project = await findProject(positional[0]);
      const text = positional.slice(1).join(' ').trim();
      if (!text) throw new Error((await texts()).noteText);
      await request('loop.steer', { projectId: project.id, text, ...slot });
      console.log((await texts()).steered(project.name));
      return;
    }
    case 'skip': {
      const project = await findProject(positional[0]);
      await request('loop.abortIteration', { projectId: project.id, ...slot });
      console.log((await texts()).skipped(project.name));
      return;
    }
    case 'merges': {
      const project = await findProject(positional[0]);
      const told = await texts();
      const entries = await request('loop.merges', { projectId: project.id });
      if (entries.length === 0) console.log(told.noMerges(project.name));
      entries.forEach((entry, index) =>
        console.log(
          `${index + 1}. [${told.mergeSteps[entry.step]}] ${entry.title} (${entry.branch})${entry.reason ? ` — ${entry.reason.split('\n')[0]}` : ''}`,
        ),
      );
      return;
    }
    case 'merge': {
      const project = await findProject(positional[0]);
      const told = await texts();
      const entries = await request('loop.merges', { projectId: project.id });
      const entry = entries[Number(positional[1]) - 1];
      if (!entry) throw new Error(told.mergeNumber);
      const action = flags.has('--drop') ? 'drop' : flags.has('--retry') ? 'retry' : 'merge';
      await request('loop.mergeAction', {
        projectId: project.id,
        itemId: entry.itemId ?? entry.id,
        action,
      });
      console.log(told.merged[action](entry.title));
      return;
    }
    case 'plan': {
      const project = await findProject(positional[0]);
      await request('loop.planOnce', { projectId: project.id, allowDirty: flags.has('--dirty') });
      console.log((await texts()).planned(project.name));
      return;
    }
    case 'review': {
      const project = await findProject(positional[0]);
      const scope = flags.has('--project') ? 'project' : 'new';
      await request('loop.reviewOnce', { projectId: project.id, allowDirty: false, scope });
      console.log((await texts()).reviewed(project.name, scope === 'project'));
      return;
    }
    case 'log': {
      const project = await findProject(positional[0]);
      const lines = await request('loop.log', {
        projectId: project.id,
        limit: Number(positional[1] ?? 30),
      });
      await texts();
      for (const line of lines)
        console.log(`${new Date(line.at).toLocaleTimeString(INTL_TAGS[locale])} ${line.text}`);
      return;
    }
    case 'task': {
      const [sub = 'help', ...rest] = args;
      if (sub === 'help' || sub === '--help') {
        console.log((await texts()).taskHelp);
        return;
      }
      const token = process.env.AUTOPILOT_TASK_TOKEN;
      if (!token) throw new Error((await texts()).taskOnly);
      // JSON для split и add обычно приходит heredoc-ом; остальным командам stdin не нужен — не ждать его
      const text =
        rest.length > 0 ? rest.join(' ') : STDIN_COMMANDS.has(sub) ? await readStdin() : '';
      console.log(await request('agent.task', { token, command: sub, text }));
      return;
    }
    case 'media': {
      const [sub = 'help', ...rest] = args;
      if (sub === 'help' || sub === '--help') {
        console.log((await texts()).mediaHelp);
        return;
      }
      const token = process.env.AUTOPILOT_TASK_TOKEN;
      if (!token) throw new Error((await texts()).mediaOnly);
      // JSON запроса generate и release приходит heredoc-ом; list и budget берут эпизод аргументом
      const text =
        rest.length > 0 ? rest.join(' ') : MEDIA_STDIN_COMMANDS.has(sub) ? await readStdin() : '';
      console.log(await request('agent.media', { token, command: sub, text }));
      return;
    }
    case 'call': {
      const [channel, json] = positional;
      console.log(JSON.stringify(await request(channel, json ? JSON.parse(json) : null), null, 2));
      return;
    }
    default:
      console.log((await texts()).help);
      process.exitCode = 1;
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
