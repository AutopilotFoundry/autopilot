import { useCallback, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, Outlet } from '@tanstack/react-router';
import { FolderInput, LayoutList, Plus, Search, Settings2 } from 'lucide-react';
import { useProjects } from '../lib/queries';
import { PHASE } from '../lib/vocabulary';
import { CommandPalette } from './command-palette';
import { AutopilotWordmark } from './logo';
import { PhaseDot } from './marks';
import { MOD_LABEL, useShortcuts } from '../lib/use-shortcuts';

// Оболочка окна: слева проекты с состоянием их циклов, справа выбранный экран
export function Shell() {
  const projects = useProjects();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  useShortcuts(projects.data ?? [], openPalette);
  return (
    <div className="flex h-full">
      <aside className="flex w-[244px] shrink-0 flex-col border-r border-line bg-housing">
        {/* На macOS сверху живут кнопки окна, на Windows и Linux рамка системная */}
        {window.loop.platform === 'darwin' ? <div className="drag h-[52px] shrink-0" /> : <div className="h-3 shrink-0" />}
        <div className="mx-2 mb-3 px-2.5 py-1.5">
          <AutopilotWordmark />
        </div>
        <Link
          to="/"
          activeOptions={{ exact: true }}
          className="mx-2 mb-3 flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13.5px] text-text-2 transition-colors hover:bg-surface hover:text-text data-[status=active]:bg-raised data-[status=active]:font-medium data-[status=active]:text-text data-[status=active]:shadow-card"
        >
          <LayoutList className="size-4" aria-hidden />
          Все проекты
          <kbd className="ml-auto font-mono text-[11px] text-text-3">{MOD_LABEL}0</kbd>
        </Link>
        <button
          type="button"
          onClick={openPalette}
          className="mx-2 mb-3 flex items-center gap-2.5 rounded-md border border-line bg-surface px-2.5 py-1.5 text-[13px] text-text-3 transition-colors hover:border-line-strong hover:text-text-2"
        >
          <Search className="size-4" aria-hidden />
          Поиск и команды
          <kbd className="ml-auto font-mono text-[11px]">{MOD_LABEL}K</kbd>
        </button>
        <div className="flex items-center justify-between px-4 pb-2">
          <span className="text-[12px] font-medium text-text-3">Проекты</span>
          <Link
            to="/new"
            aria-label="Новый проект"
            title="Новый проект"
            className="no-drag inline-flex size-7 items-center justify-center rounded-md text-text-2 transition-colors hover:bg-raised hover:text-text"
          >
            <Plus className="size-4" aria-hidden />
          </Link>
        </div>
        <nav className="min-h-0 flex-1 overflow-y-auto px-2" aria-label="Проекты">
          {projects.data?.map((project) => (
            <Link
              key={project.id}
              to="/projects/$projectId"
              params={{ projectId: project.id }}
              className="group mb-0.5 flex items-center gap-2.5 rounded-md px-2.5 py-2 text-text-2 transition-colors hover:bg-surface hover:text-text data-[status=active]:bg-raised data-[status=active]:text-text data-[status=active]:shadow-card"
            >
              <PhaseDot phase={project.status.phase} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium">{project.name}</span>
                <span className="block truncate text-[12px] text-text-3">
                  {project.configError
                    ? 'конфигурация не читается'
                    : project.status.phase === 'stopped'
                      ? `${project.openTasks} в бэклоге`
                      : `${PHASE[project.status.phase].label.toLowerCase()}${project.status.iteration ? ` · №${project.status.iteration}` : ''}`}
                </span>
              </span>
            </Link>
          ))}
          {projects.data?.length === 0 ? <p className="px-2.5 py-2 text-[12.5px] text-text-3">Пока пусто</p> : null}
        </nav>
        <div className="flex flex-col gap-0.5 border-t border-line p-2">
          <Link to="/import" className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] text-text-2 transition-colors hover:bg-surface hover:text-text data-[status=active]:bg-raised data-[status=active]:text-text">
            <FolderInput className="size-4" aria-hidden />
            Перенести старый цикл
          </Link>
          <Link to="/settings" className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] text-text-2 transition-colors hover:bg-surface hover:text-text data-[status=active]:bg-raised data-[status=active]:text-text">
            <Settings2 className="size-4" aria-hidden />
            Настройки
          </Link>
        </div>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col bg-surface">
        <Outlet />
      </main>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} projects={projects.data ?? []} />
    </div>
  );
}

// Верхняя полоса экрана: за неё перетаскивается окно
export function ScreenHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <header className="drag flex min-h-[52px] shrink-0 items-center justify-between gap-4 border-b border-line px-8 pt-3 pb-3">
      <div className="min-w-0">
        <h1 className="truncate text-[17px] font-semibold tracking-[-0.01em]">{title}</h1>
        {subtitle ? <p className="truncate text-[12.5px] text-text-3">{subtitle}</p> : null}
      </div>
      {actions ? <div className="no-drag flex items-center gap-2">{actions}</div> : null}
    </header>
  );
}
