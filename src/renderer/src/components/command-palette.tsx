import * as Dialog from '@radix-ui/react-dialog';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { CornerDownLeft, Search } from 'lucide-react';
import { useMemo, useState } from 'react';

import type { ProjectSummary } from '@shared/api';

import { call } from '../lib/api';
import { t } from '../lib/i18n';
import {
  appSettingsSections,
  projectSettingsSections,
  projectSettingsTabs,
} from '../lib/settings-index';

interface Command {
  id: string;
  label: string;
  group: string;
  hint?: string;
  // Слова для поиска, которых не видно в строке: описание настройки, названия полей
  keywords?: string;
  run: () => void;
}

// Командная палитра: переход к любому проекту и экрану, запуск и остановка цикла открытого проекта
export function CommandPalette({
  open,
  onOpenChange,
  projects,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projects: ProjectSummary[];
}) {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: state => state.location.pathname });
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const current = projects.find(project => pathname.startsWith(`/projects/${project.id}`)) ?? null;

  const commands = useMemo<Command[]>(() => {
    const list: Command[] = [];
    if (current) {
      const projectId = current.id;
      const stopped = current.status.phase === 'stopped';
      list.push(
        stopped
          ? {
              id: 'start',
              group: current.name,
              label: t('ui:palette.run'),
              run: () => void call('loop.start', { projectId, allowDirty: false }),
            }
          : {
              id: 'stop',
              group: current.name,
              label: t('ui:palette.stop'),
              run: () => void call('loop.stop', { projectId, mode: 'soft' }),
            },
        {
          id: 'report',
          group: current.name,
          label: t('ui:palette.report'),
          run: () => void navigate({ to: '/projects/$projectId/report', params: { projectId } }),
        },
        {
          id: 'progress',
          group: current.name,
          label: t('ui:palette.overview'),
          run: () => void navigate({ to: '/projects/$projectId', params: { projectId } }),
        },
        {
          id: 'backlog',
          group: current.name,
          label: t('ui:palette.backlog'),
          run: () => void navigate({ to: '/projects/$projectId/backlog', params: { projectId } }),
        },
        {
          id: 'files',
          group: current.name,
          label: t('ui:palette.files'),
          run: () => void navigate({ to: '/projects/$projectId/files', params: { projectId } }),
        },
        {
          id: 'project-settings',
          group: current.name,
          label: t('ui:palette.settings'),
          run: () => void navigate({ to: '/projects/$projectId/settings', params: { projectId } }),
        },
      );
      for (const section of projectSettingsSections()) {
        const tab = projectSettingsTabs().find(item => item.id === section.tab)?.title ?? '';
        list.push({
          id: `setting-${section.id}`,
          group: t('ui:palette.settings'),
          label: section.title,
          hint: `${tab} · ${section.about}`,
          keywords: section.keywords,
          run: () =>
            void navigate({
              to: '/projects/$projectId/settings',
              params: { projectId },
              search: { tab: section.tab, section: section.id },
            }),
        });
      }
      if (stopped)
        list.push({
          id: 'plan',
          group: current.name,
          label: t('ui:palette.plan'),
          run: () => void call('loop.planOnce', { projectId, allowDirty: false }),
        });
      list.push(
        {
          id: 'review',
          group: current.name,
          label: stopped ? t('ui:palette.review') : t('ui:palette.reviewLater'),
          run: () => void call('loop.reviewOnce', { projectId, allowDirty: false, scope: 'new' }),
        },
        {
          id: 'review-project',
          group: current.name,
          label: stopped ? t('ui:palette.reviewProject') : t('ui:palette.reviewProjectLater'),
          run: () =>
            void call('loop.reviewOnce', { projectId, allowDirty: false, scope: 'project' }),
        },
      );
    }
    for (const project of projects) {
      list.push({
        id: `open-${project.id}`,
        group: t('ui:palette.projects'),
        label: project.name,
        hint: project.rootDir,
        run: () => void navigate({ to: '/projects/$projectId', params: { projectId: project.id } }),
      });
    }
    list.push(
      {
        id: 'home',
        group: t('ui:palette.app'),
        label: t('ui:palette.home'),
        run: () => void navigate({ to: '/' }),
      },
      {
        id: 'new',
        group: t('ui:palette.app'),
        label: t('ui:palette.new'),
        run: () => void navigate({ to: '/new' }),
      },
      {
        id: 'settings',
        group: t('ui:palette.app'),
        label: t('ui:palette.appSettings'),
        run: () => void navigate({ to: '/settings' }),
      },
    );
    // Настройки приложения ищутся из любого места, и без открытого проекта
    for (const section of appSettingsSections())
      list.push({
        id: `setting-app-${section.id}`,
        group: t('ui:palette.appSettings'),
        label: section.title,
        hint: section.about,
        keywords: section.keywords,
        run: () =>
          void navigate({
            to: '/settings',
            search: section.advanced
              ? { mode: 'advanced', section: section.id }
              : { section: section.id },
          }),
      });
    return list;
  }, [current, projects, navigate]);

  const needle = query.trim().toLowerCase();
  const shown = needle
    ? commands.filter(command =>
        needle
          .split(/\s+/)
          .every(word =>
            `${command.label} ${command.group} ${command.hint ?? ''} ${command.keywords ?? ''}`
              .toLowerCase()
              .includes(word),
          ),
      )
    : // Без запроса разделы настроек не показываются: их много, они нужны поиском
      commands.filter(command => !command.id.startsWith('setting-'));
  const selected = Math.min(active, Math.max(shown.length - 1, 0));

  const execute = (command: Command | undefined): void => {
    if (!command) return;
    onOpenChange(false);
    setQuery('');
    command.run();
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={next => {
        onOpenChange(next);
        if (!next) setQuery('');
      }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/30" />
        <Dialog.Content className="fixed top-[14vh] left-1/2 z-50 w-[min(560px,calc(100vw-32px))] -translate-x-1/2 overflow-hidden rounded-xl border border-line bg-raised shadow-pop focus:outline-none">
          <Dialog.Title className="sr-only">{t('ui:palette.title')}</Dialog.Title>
          <div className="flex items-center gap-2.5 border-b border-line px-4">
            <Search className="size-4 text-text-3" aria-hidden />
            <input
              autoFocus
              value={query}
              onChange={event => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={event => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  setActive(value => Math.min(value + 1, shown.length - 1));
                } else if (event.key === 'ArrowUp') {
                  event.preventDefault();
                  setActive(value => Math.max(value - 1, 0));
                } else if (event.key === 'Enter') {
                  event.preventDefault();
                  execute(shown[selected]);
                }
              }}
              placeholder={t('ui:palette.placeholder')}
              aria-label={t('ui:palette.input')}
              className="h-12 flex-1 bg-transparent text-[14.5px] placeholder:text-text-3 focus:outline-none"
            />
          </div>
          <ul
            className="max-h-[50vh] overflow-y-auto p-1.5"
            role="listbox"
            aria-label={t('ui:palette.title')}>
            {shown.length === 0 ? (
              <li className="px-3 py-6 text-center text-[13px] text-text-3">
                {t('ui:palette.nothing')}
              </li>
            ) : null}
            {shown.map((command, index) => (
              <li key={command.id} role="option" aria-selected={index === selected}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(index)}
                  onClick={() => execute(command)}
                  className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-left ${index === selected ? 'bg-ink-soft' : ''}`}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px]">{command.label}</span>
                    {command.hint ? (
                      <span className="block truncate font-mono text-[11.5px] text-text-3">
                        {command.hint}
                      </span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-[11.5px] text-text-3">{command.group}</span>
                  {index === selected ? (
                    <CornerDownLeft className="size-3.5 text-ink" aria-hidden />
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
