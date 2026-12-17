import { Link, Outlet } from '@tanstack/react-router';
import { LayoutList, PanelLeftClose, PanelLeftOpen, Plus, Search, Settings2 } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import type { ReactNode } from 'react';

import type { ProjectSummary } from '@shared/api';

import { t } from '../lib/i18n';
import { useProjects } from '../lib/queries';
import { MOD_LABEL, useShortcuts } from '../lib/use-shortcuts';
import { phaseMeta } from '../lib/vocabulary';

import { CommandPalette } from './command-palette';
import { LoadMore, useRevealed } from './infinite-list';
import { AutopilotWordmark } from './logo';
import { PhaseDot } from './marks';
import { ResizeHandle, usePane } from './resizable';
import type { PaneOptions } from './resizable';
import { AppVersion, UpdateNotice } from './update-notice';

const SIDEBAR: PaneOptions = { initial: 244, min: 200, max: 420, collapsible: true };
// Свёрнутая панель — полоса иконок: кнопки окна macOS и переходы остаются на месте
// Свёрнутая панель на macOS вмещает кнопки окна (от x 16, ширина около 52) с тем же отступом справа
const RAIL_WIDTH = window.loop.platform === 'darwin' ? 84 : 56;

// Открыть командную палитру: кнопка поиска в шапке любого экрана
const PaletteContext = createContext<() => void>(() => undefined);

// Оболочка окна: слева проекты с состоянием их циклов, справа выбранный экран
export function Shell() {
  const projects = useProjects();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  useShortcuts(projects.data ?? [], openPalette);
  const sidebar = usePane('sidebar', SIDEBAR);
  const revealed = useRevealed(projects.data ?? []);
  const { toggle } = sidebar;
  // ⌘\ (Ctrl+\) сворачивает и разворачивает панель проектов
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== '\\' || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle]);
  const width = sidebar.collapsed ? RAIL_WIDTH : sidebar.size;
  // Ширина панели нужна экранам с плавающими элементами, например панели сохранения настроек
  const frame: CSSProperties & Record<'--sidebar-w', string> = { '--sidebar-w': `${width}px` };
  return (
    <div className="flex h-full" style={frame}>
      {sidebar.collapsed ? (
        <Rail projects={projects.data ?? []} onSearch={openPalette} onExpand={toggle} />
      ) : (
        <aside className="flex shrink-0 flex-col border-r border-line bg-housing" style={{ width }}>
          {/* На macOS сверху живут кнопки окна, на Windows и Linux рамка системная */}
          {window.loop.platform === 'darwin' ? (
            <div className="drag h-[52px] shrink-0" />
          ) : (
            <div className="h-3 shrink-0" />
          )}
          <div className="mx-2 mb-3 flex items-center justify-between py-1.5 pl-2.5">
            <AutopilotWordmark />
            <button
              type="button"
              onClick={toggle}
              aria-label={t('ui:shell.collapse')}
              title={t('ui:shell.collapseShortcut', { shortcut: `${MOD_LABEL}\\` })}
              className="no-drag inline-flex size-7 items-center justify-center rounded-md text-text-3 transition-colors hover:bg-raised hover:text-text">
              <PanelLeftClose className="size-4" aria-hidden />
            </button>
          </div>
          <Link
            to="/"
            activeOptions={{ exact: true }}
            className="mx-2 mb-3 flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13.5px] text-text-2 transition-colors hover:bg-surface hover:text-text data-[status=active]:bg-raised data-[status=active]:font-medium data-[status=active]:text-text data-[status=active]:shadow-card">
            <LayoutList className="size-4" aria-hidden />
            {t('ui:shell.allProjects')}
            <kbd className="ml-auto font-mono text-[11px] text-text-3">{MOD_LABEL}0</kbd>
          </Link>
          <div className="flex items-center justify-between px-4 pb-2">
            <span className="text-[12px] font-medium text-text-3">{t('ui:shell.projects')}</span>
            <Link
              to="/new"
              aria-label={t('ui:shell.newProject')}
              title={t('ui:shell.newProject')}
              className="no-drag inline-flex size-7 items-center justify-center rounded-md text-text-2 transition-colors hover:bg-raised hover:text-text">
              <Plus className="size-4" aria-hidden />
            </Link>
          </div>
          <nav className="min-h-0 flex-1 overflow-y-auto px-2" aria-label={t('ui:shell.projects')}>
            {revealed.visible.map(project => (
              <Link
                key={project.id}
                to="/projects/$projectId"
                params={{ projectId: project.id }}
                className="group mb-0.5 flex items-center gap-2.5 rounded-md px-2.5 py-2 text-text-2 transition-colors hover:bg-surface hover:text-text data-[status=active]:bg-raised data-[status=active]:text-text data-[status=active]:shadow-card">
                <PhaseDot phase={project.status.phase} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium">{project.name}</span>
                  <span className="block truncate text-[12px] text-text-3">
                    {project.configError
                      ? t('ui:shell.configBroken')
                      : project.status.phase === 'stopped'
                        ? t('ui:shell.inBacklog', { count: project.openTasks })
                        : `${phaseMeta(project.status.phase).label.toLowerCase()}${project.status.iteration ? ` · ${t('ui:number', { number: project.status.iteration })}` : ''}`}
                  </span>
                </span>
              </Link>
            ))}
            {projects.data?.length === 0 ? (
              <p className="px-2.5 py-2 text-[12.5px] text-text-3">{t('ui:shell.empty')}</p>
            ) : null}
            <LoadMore hasMore={revealed.hasMore} onMore={revealed.more} />
          </nav>
          <UpdateNotice />
          <div className="flex flex-col gap-0.5 border-t border-line p-2">
            <Link
              to="/settings"
              className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] text-text-2 transition-colors hover:bg-surface hover:text-text data-[status=active]:bg-raised data-[status=active]:text-text">
              <Settings2 className="size-4" aria-hidden />
              {t('ui:shell.settings')}
            </Link>
            <AppVersion />
          </div>
        </aside>
      )}
      <ResizeHandle pane={sidebar} label={t('ui:shell.width')} />
      <main className="flex min-w-0 flex-1 flex-col bg-surface">
        <PaletteContext.Provider value={openPalette}>
          <Outlet />
        </PaletteContext.Provider>
      </main>
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        projects={projects.data ?? []}
      />
    </div>
  );
}

// Верхняя полоса экрана: за неё перетаскивается окно
export function ScreenHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="drag grid min-h-[52px] shrink-0 grid-cols-[minmax(0,1fr)_minmax(200px,440px)_minmax(max-content,1fr)] items-center gap-6 border-b border-line px-8 pt-3 pb-3">
      <div className="min-w-0">
        <h1 className="truncate text-[17px] font-semibold tracking-[-0.01em]">{title}</h1>
        {subtitle ? <p className="truncate text-[12.5px] text-text-3">{subtitle}</p> : null}
      </div>
      <SearchButton />
      <div className="no-drag flex items-center justify-end gap-2">{actions}</div>
    </header>
  );
}

// Поиск по всему приложению в шапке экрана: проекты, экраны, действия цикла и настройки проекта и приложения.
// Стоит по центру шапки каждого экрана, между заголовком и действиями: на видном месте и одинаково везде,
// а не над списком проектов, чтобы не читаться как фильтр проектов
export function SearchButton() {
  const open = useContext(PaletteContext);
  return (
    <button
      type="button"
      onClick={open}
      title={t('ui:shell.searchShortcut', { shortcut: `${MOD_LABEL}K` })}
      className="no-drag flex h-9 w-full items-center gap-2.5 self-center rounded-lg border border-line bg-raised px-3 text-[13px] text-text-3 shadow-card transition-colors hover:border-line-strong hover:text-text-2">
      <Search className="size-4 shrink-0" aria-hidden />
      <span className="truncate">{t('ui:shell.searchHint')}</span>
      <kbd className="ml-auto rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[11px] text-text-3">
        {MOD_LABEL}K
      </kbd>
    </button>
  );
}

function Rail({
  projects,
  onSearch,
  onExpand,
}: {
  projects: ProjectSummary[];
  onSearch: () => void;
  onExpand: () => void;
}) {
  const revealed = useRevealed(projects);
  const item =
    'no-drag flex size-9 items-center justify-center rounded-md text-text-2 transition-colors hover:bg-surface hover:text-text data-[status=active]:bg-raised data-[status=active]:text-text data-[status=active]:shadow-card';
  return (
    <aside
      className="flex shrink-0 flex-col items-center gap-1 border-r border-line bg-housing pb-2"
      style={{ width: RAIL_WIDTH }}
      aria-label={t('ui:shell.collapsed')}>
      {window.loop.platform === 'darwin' ? (
        <div className="drag h-[52px] w-full shrink-0" />
      ) : (
        <div className="h-3 shrink-0" />
      )}
      <button
        type="button"
        onClick={onExpand}
        aria-label={t('ui:shell.expand')}
        title={t('ui:shell.expandShortcut', { shortcut: `${MOD_LABEL}\\` })}
        className={item}>
        <PanelLeftOpen className="size-4" aria-hidden />
      </button>
      <Link
        to="/"
        activeOptions={{ exact: true }}
        aria-label={t('ui:shell.allProjects')}
        title={t('ui:shell.allProjects')}
        className={item}>
        <LayoutList className="size-4" aria-hidden />
      </Link>
      <button
        type="button"
        onClick={onSearch}
        aria-label={t('ui:shell.search')}
        title={t('ui:shell.searchShortcut', { shortcut: `${MOD_LABEL}K` })}
        className={item}>
        <Search className="size-4" aria-hidden />
      </button>
      <nav
        className="mt-2 flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto border-t border-line pt-2"
        aria-label={t('ui:shell.projects')}>
        {revealed.visible.map(project => (
          <Link
            key={project.id}
            to="/projects/$projectId"
            params={{ projectId: project.id }}
            aria-label={project.name}
            title={`${project.name} · ${phaseMeta(project.status.phase).label.toLowerCase()}`}
            className={`${item} relative`}>
            <span className="text-[12px] font-semibold uppercase">{project.name.slice(0, 2)}</span>
            {/* Статус в углу, на подложке цвета панели: не налезает на буквы */}
            <span className="absolute -right-1 -bottom-1 flex rounded-full bg-housing p-[3px]">
              <PhaseDot phase={project.status.phase} />
            </span>
          </Link>
        ))}
        <LoadMore hasMore={revealed.hasMore} onMore={revealed.more} />
        <Link
          to="/new"
          aria-label={t('ui:shell.newProject')}
          title={t('ui:shell.newProject')}
          className={item}>
          <Plus className="size-4" aria-hidden />
        </Link>
      </nav>
      <Link
        to="/settings"
        aria-label={t('ui:shell.settings')}
        title={t('ui:shell.settings')}
        className={item}>
        <Settings2 className="size-4" aria-hidden />
      </Link>
    </aside>
  );
}
