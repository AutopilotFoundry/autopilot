import { useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';

import type { ProjectSummary } from '@shared/api';

const IS_MAC = window.loop.platform === 'darwin';

// Модификатор горячих клавиш: ⌘ на macOS, Ctrl на Windows и Linux
export const MOD_LABEL = IS_MAC ? '⌘' : 'Ctrl+';

// Горячие клавиши окна: K — палитра команд, 0 — все проекты, 1…9 — проект по порядку в списке, N — новый проект, «,» — настройки
export function useShortcuts(projects: ProjectSummary[], openPalette: () => void): void {
  const navigate = useNavigate();
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const modifier = IS_MAC ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
      if (!modifier || event.altKey) return;
      const target = event.target;
      if (event.key.toLowerCase() === 'k') {
        event.preventDefault();
        openPalette();
        return;
      }
      // В редакторе и полях ввода остальные сочетания не перехватываются
      if (target instanceof HTMLElement && target.closest('input, textarea, .cm-editor')) return;
      if (event.key === '0') void navigate({ to: '/' });
      else if (event.key === ',') void navigate({ to: '/settings' });
      else if (event.key.toLowerCase() === 'n' && !event.shiftKey) void navigate({ to: '/new' });
      else if (/^[1-9]$/.test(event.key)) {
        const project = projects[Number(event.key) - 1];
        if (!project) return;
        void navigate({ to: '/projects/$projectId', params: { projectId: project.id } });
      } else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate, projects, openPalette]);
}
