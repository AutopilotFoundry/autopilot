import type { QueryClient } from '@tanstack/react-query';

import type { ProjectDetails, ProjectSummary } from '@shared/api';
import type { IterationRecord, LoopLogLine, LoopStatus } from '@shared/loop';

import { liveAgent } from './live';
import { keys, upsertIterationPages } from './queries';

const MAX_LOG = 400;

function withStatus<T extends ProjectSummary>(project: T, status: LoopStatus): T {
  return project.id === status.projectId ? { ...project, status } : project;
}

// События главного процесса правят кэш запросов на месте: окно не опрашивает статус
export function connectLiveEvents(
  client: QueryClient,
  navigate: (projectId: string) => void,
): () => void {
  let summaryRefresh: number | null = null;
  const refreshSummaries = (projectId: string): void => {
    if (summaryRefresh !== null) return;
    summaryRefresh = window.setTimeout(() => {
      summaryRefresh = null;
      void client.invalidateQueries({ queryKey: keys.projects });
      void client.invalidateQueries({ queryKey: ['stats', projectId] });
    }, 400);
  };

  return window.loop.subscribe(event => {
    switch (event.type) {
      case 'status': {
        const { status } = event;
        client.setQueryData<ProjectSummary[]>(keys.projects, list =>
          list?.map(project => withStatus(project, status)),
        );
        client.setQueryData<ProjectDetails>(keys.project(status.projectId), project =>
          project ? withStatus(project, status) : project,
        );
        if (status.phase === 'stopped')
          void client.invalidateQueries({ queryKey: keys.tree(status.projectId) });
        break;
      }
      case 'iteration': {
        const { iteration } = event;
        client.setQueryData<IterationRecord[]>(keys.iterations(iteration.projectId), list => {
          if (!list) return list;
          const rest = list.filter(entry => entry.id !== iteration.id);
          return [iteration, ...rest].sort((a, b) => b.number - a.number);
        });
        upsertIterationPages(client, iteration);
        refreshSummaries(iteration.projectId);
        break;
      }
      case 'agent':
        liveAgent.push(event.iterationId, event.event);
        break;
      case 'log':
        client.setQueryData<LoopLogLine[]>(keys.log(event.projectId), lines =>
          lines ? [...lines, event.line].slice(-MAX_LOG) : lines,
        );
        break;
      case 'files':
        for (const key of event.keys)
          void client.invalidateQueries({ queryKey: keys.file(event.projectId, key) });
        refreshSummaries(event.projectId);
        break;
      case 'chat':
        client.setQueryData(keys.chat(event.projectId), event.state);
        break;
      case 'backlog':
        void client.invalidateQueries({ queryKey: keys.backlog(event.projectId) });
        void client.invalidateQueries({ queryKey: keys.merges(event.projectId) });
        refreshSummaries(event.projectId);
        break;
      case 'media':
        void client.invalidateQueries({ queryKey: keys.publications(event.projectId) });
        void client.invalidateQueries({ queryKey: keys.mediaAssets(event.projectId) });
        break;
      case 'merges':
        void client.invalidateQueries({ queryKey: keys.merges(event.projectId) });
        break;
      case 'environments':
        void client.invalidateQueries({ queryKey: keys.environments(event.projectId) });
        break;
      case 'notes':
        void client.invalidateQueries({ queryKey: keys.notes(event.projectId) });
        break;
      // Настройки поменял не этот экран (обсуждение, Telegram, копирование из проекта): перечитать проект
      case 'config':
        void client.invalidateQueries({ queryKey: keys.project(event.projectId) });
        void client.invalidateQueries({ queryKey: keys.projects });
        break;
      case 'update':
        client.setQueryData(keys.update, event.state);
        break;
      case 'navigate':
        navigate(event.projectId);
        break;
    }
  });
}
