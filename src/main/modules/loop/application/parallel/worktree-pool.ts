import { mkdir, realpath, rm, stat } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';

import type { SlotPortLease } from '@shared/loop';
import { MAX_SLOTS } from '@shared/project-config';

import { cloneDir } from '../../../../platform/files/clone-dir';
import type { GitClient } from '../../../../platform/git/git.client';
import { portListeners } from '../../../../platform/net/port-listeners';
import { isPortFree } from '../../../../platform/net/port-probe';
import type { ProcessRunner } from '../../../../platform/process/process-runner';
import { DomainError } from '../../../../shared/domain-error';
import { t } from '../../../../shared/i18n';
import { SlotProject } from '../../../project';
import type { Project } from '../../../project';

const SETUP_TIMEOUT_MS = 30 * 60_000;
const SETUP_TAIL_LINES = 30;
const STOP_TIMEOUT_MS = 5 * 60_000;
// Сколько раз искать свободный порт слоту, прежде чем сдаться
const PORT_ATTEMPTS = 20;

// Копии репозиториев для параллельной работы. Копии лежат в папке приложения, вне проекта: инструменты проекта
// (линтер, тесты, сборка) не видят чужих копий. Копия переживает запуск: зависимости не ставятся заново
export class WorktreePool {
  public constructor(
    private readonly git: GitClient,
    private readonly processes: ProcessRunner,
    private readonly root: string,
  ) {}

  // Папка копий проекта: слот N — slot-N, очередь слияния — merge
  public projectDir(projectId: string): string {
    return join(this.root, projectId);
  }

  // Папка копии слота N
  public slotRoot(projectId: string, lane: number): string {
    return join(this.projectDir(projectId), `slot-${lane}`);
  }

  // Копия слота на коммите target: существующая чистится (незаконченное перебазирование отменяется, правки уходят
  // в stash) и встаёт на target, новая создаётся. created — копию создали сейчас: её надо подготовить.
  // lane — номер слота, очередь слияния получает номер за последним возможным слотом. held — порты окружения,
  // которое уже поднято на копии: слот остаётся на них, иначе порты подбираются заново
  public async open(
    project: Project,
    lane: number,
    name: string,
    target: string,
    held: SlotPortLease[] | null = null,
  ): Promise<{ project: SlotProject; created: boolean }> {
    const slotRoot = join(this.projectDir(project.id), name);
    const leases = held ?? (await this.leasePorts(project, lane));
    const slot = new SlotProject(project, lane, slotRoot, leases);
    let created = false;
    // Вложенные репозитории — после внешнего: копия внешнего уже создала их папку
    const repos = [...project.config.repos].sort(
      (a, b) => depth(project.sourceDir(a)) - depth(project.sourceDir(b)),
    );
    for (const repo of repos) {
      const source = project.sourceDir(repo);
      const copy = slot.repoDir(repo);
      if (await this.isWorktree(source, copy)) {
        await this.git.rebaseAbort(copy);
        if ((await this.git.dirtyFiles(copy)).length > 0)
          await this.git.stash(copy, t('journal:parallel.leftoversStash', { name }));
        await this.git.checkoutDetached(copy, target);
      } else {
        // Папка, оставшаяся от удалённой копии, мешает git: она внутри папки копий приложения и удаляется
        if (await exists(copy)) await this.removeInside(copy);
        await this.git.addWorktree(source, copy, target);
        created = true;
      }
      await this.copyDirs(project, source, copy);
    }
    return { project: slot, created };
  }

  // Папки из настроек (зависимости, кэши), которых в копии нет: берутся из папки проекта до команды подготовки.
  // Есть в копии — не трогаются: их могла обновить подготовка или работа слота
  private async copyDirs(project: Project, source: string, copy: string): Promise<void> {
    for (const dir of project.config.parallel.copyDirs) {
      const from = join(source, dir);
      const to = join(copy, dir);
      if (!(await exists(from)) || (await exists(to))) continue;
      await mkdir(dirname(to), { recursive: true });
      await cloneDir(this.processes, from, to);
    }
  }

  // Готовая копия слота как есть, без git: окружение поднимается на том, что в ней лежит. Копии нет хотя бы
  // у одного репозитория — ошибка: её создаёт запуск цикла
  public async attach(project: Project, lane: number): Promise<SlotProject> {
    const slot = new SlotProject(project, lane, this.slotRoot(project.id, lane), []);
    for (const repo of project.config.repos)
      if (!(await this.isWorktree(project.sourceDir(repo), slot.repoDir(repo))))
        throw new DomainError('slot-copy', t('errors:slotCopyMissing', { slot: lane }));
    return new SlotProject(project, lane, slot.slotRoot, await this.leasePorts(project, lane));
  }

  // Копия слота есть на диске
  public hasCopy(projectId: string, lane: number): Promise<boolean> {
    return exists(this.slotRoot(projectId, lane));
  }

  // Подготовка копии командой из настроек; сбой — ошибка с хвостом вывода
  public async setup(slot: SlotProject, signal: AbortSignal): Promise<void> {
    const command = slot.config.parallel.setup.trim();
    if (!command) return;
    const result = await this.processes.shell(slot.expand(command), {
      cwd: slot.workDir,
      env: slot.env,
      timeoutMs: SETUP_TIMEOUT_MS,
      signal,
    });
    if (result.code === 0) return;
    throw new DomainError(
      'slot-setup',
      t('errors:slotSetupFailed', {
        slot: slot.slot,
        output: result.output.trimEnd().split('\n').slice(-SETUP_TAIL_LINES).join('\n'),
      }),
    );
  }

  // Освободить порты слота: агент поднимал на них свой сервер (клиент, API) и оставил его жить после сессии.
  // Гасится только процесс, запущенный из копии слота: чужой сервер на том же порту не трогается. Возвращает,
  // сколько процессов остановлено
  public async freePorts(slot: SlotProject): Promise<number> {
    const root = await real(slot.slotRoot);
    let stopped = 0;
    for (const lease of slot.portLeases) {
      for (const listener of await portListeners(this.processes, lease.port)) {
        if (listener.cwd === null || !isInside(root, await real(listener.cwd))) continue;
        try {
          process.kill(listener.pid, 'SIGTERM');
          stopped += 1;
        } catch {
          // Процесс уже завершился
        }
      }
    }
    return stopped;
  }

  // Поднять окружение слота командой из настроек; сбой — ошибка с хвостом вывода. false — команды нет
  public async start(slot: SlotProject, signal: AbortSignal): Promise<boolean> {
    const command = slot.config.parallel.start.trim();
    if (!command) return false;
    const result = await this.processes.shell(slot.expand(command), {
      cwd: slot.workDir,
      env: slot.env,
      timeoutMs: SETUP_TIMEOUT_MS,
      signal,
      settleOnExit: true,
    });
    if (result.code === 0) return true;
    throw new DomainError(
      'slot-start',
      t('errors:slotStartFailed', { slot: slot.slot, output: tail(result.output) }),
    );
  }

  // Погасить окружение слота; null — погасло или команды нет, иначе код и хвост вывода для журнала
  public async stop(slot: SlotProject): Promise<{ code: number | null; output: string } | null> {
    const command = slot.config.parallel.stop.trim();
    if (!command) return null;
    const result = await this.processes.shell(slot.expand(command), {
      cwd: slot.workDir,
      env: slot.env,
      timeoutMs: STOP_TIMEOUT_MS,
      settleOnExit: true,
    });
    return result.code === 0 ? null : { code: result.code, output: tail(result.output) };
  }

  // Удалить все копии проекта: git забывает их, папка удаляется. Ветки и коммиты остаются в репозиториях
  public async removeAll(project: Project): Promise<number> {
    const dir = this.projectDir(project.id);
    let removed = 0;
    const realDir = await real(dir);
    for (const repo of project.config.repos) {
      const source = project.sourceDir(repo);
      // Репозиторий убран с диска: забывать копии некому, их папка удалится ниже
      if (!(await exists(source))) continue;
      for (const path of await this.git.worktrees(source)) {
        if (!isInside(realDir, await real(path))) continue;
        await this.git.removeWorktree(source, path);
        removed += 1;
      }
    }
    await rm(dir, { recursive: true, force: true });
    return removed;
  }

  // Порт слота: base + шаг × номер; занятый — следующий через полный круг слотов, чтобы не задеть соседей
  private async leasePorts(project: Project, lane: number): Promise<SlotPortLease[]> {
    const { ports, portStep } = project.config.parallel;
    const leases: SlotPortLease[] = [];
    for (const port of ports) {
      let found: number | null = null;
      for (let attempt = 0; attempt < PORT_ATTEMPTS && found === null; attempt += 1) {
        const candidate = port.base + portStep * (lane + attempt * (MAX_SLOTS + 2));
        if (candidate <= 65_535 && (await isPortFree(candidate))) found = candidate;
      }
      if (found === null)
        throw new DomainError('slot-port', t('errors:slotPortBusy', { name: port.name, lane }));
      leases.push({ name: port.name, env: port.env, port: found });
    }
    return leases;
  }

  // Копия уже заведена в git. Пути сравниваются настоящие: git пишет их без символических ссылок (/private/var на macOS)
  private async isWorktree(source: string, copy: string): Promise<boolean> {
    const known = await Promise.all((await this.git.worktrees(source)).map(path => real(path)));
    return known.includes(await real(copy));
  }

  private async removeInside(path: string): Promise<void> {
    if (!isInside(this.root, path))
      throw new DomainError('path-outside', t('errors:pathOutside', { path }));
    await rm(path, { recursive: true, force: true });
  }
}

function tail(output: string): string {
  return output.trimEnd().split('\n').slice(-SETUP_TAIL_LINES).join('\n');
}

function depth(path: string): number {
  return path.split(sep).length;
}

function isInside(dir: string, path: string): boolean {
  const rel = relative(dir, path);
  return rel !== '' && !rel.startsWith('..') && !rel.startsWith(sep);
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

// Настоящий путь без символических ссылок; несуществующий — каким его передали
function real(path: string): Promise<string> {
  return realpath(path).catch(() => path);
}
