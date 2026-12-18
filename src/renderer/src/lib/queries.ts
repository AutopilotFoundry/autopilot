import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';

import type { ApiChannel, ApiInput, ApiOutput } from '@shared/api';
import type { IterationOutcome, IterationRecord, LoopFileKey } from '@shared/loop';

import { call } from './api';

export const keys = {
  projects: ['projects'] as const,
  project: (id: string) => ['project', id] as const,
  iterations: (id: string) => ['iterations', id] as const,
  iterationPages: (id: string) => ['iterations', id, 'pages'] as const,
  iterationCounts: (id: string) => ['iterations', id, 'counts'] as const,
  events: (iterationId: string) => ['events', iterationId] as const,
  stats: (id: string, hours: number | null) => ['stats', id, hours] as const,
  file: (id: string, key: LoopFileKey) => ['file', id, key] as const,
  log: (id: string) => ['log', id] as const,
  notes: (id: string) => ['notes', id] as const,
  backlog: (id: string) => ['backlog', id] as const,
  backlogItem: (projectId: string, itemId: string) =>
    ['backlog', projectId, 'item', itemId] as const,
  backlogHistory: (id: string, status: string, page: number, size: number) =>
    ['backlog', id, 'history', status, page, size] as const,
  backlogHolders: (id: string) => ['backlog', id, 'holders'] as const,
  awaitingCheck: (id: string) => ['backlog', id, 'awaiting-check'] as const,
  merges: (id: string) => ['merges', id] as const,
  publications: (id: string) => ['publications', id] as const,
  mediaAssets: (id: string) => ['media-assets', id] as const,
  environments: (id: string) => ['environments', id] as const,
  tree: (id: string) => ['tree', id] as const,
  chat: (id: string) => ['chat', id] as const,
  chatArchives: (id: string) => ['chat-archives', id] as const,
  report: (id: string, range: string) => ['report', id, range] as const,
  diff: (iterationId: string) => ['diff', iterationId] as const,
  settings: ['settings'] as const,
  environment: ['environment'] as const,
  update: ['update'] as const,
};

export function useProjects() {
  return useQuery({ queryKey: keys.projects, queryFn: () => call('projects.list', null) });
}

export function useProject(projectId: string) {
  return useQuery({
    queryKey: keys.project(projectId),
    queryFn: () => call('projects.get', { projectId }),
  });
}

// Окружения слотов параллельной работы: обновляются событием 'environments'
export function useEnvironments(projectId: string, enabled = true) {
  return useQuery({
    queryKey: keys.environments(projectId),
    queryFn: () => call('loop.environments', { projectId }),
    enabled,
  });
}

// Очередь слияния параллельной работы: обновляется событиями 'merges' и 'backlog'
export function useMerges(projectId: string, enabled = true) {
  return useQuery({
    queryKey: keys.merges(projectId),
    queryFn: () => call('loop.merges', { projectId }),
    enabled,
  });
}

// Видео-конвейер: публикации роликов и сгенерированные ассеты, обновляются событием 'media'
export function usePublications(projectId: string) {
  return useQuery({
    queryKey: keys.publications(projectId),
    queryFn: () => call('publish.list', { projectId }),
  });
}

export function useMediaAssets(projectId: string) {
  return useQuery({
    queryKey: keys.mediaAssets(projectId),
    queryFn: () => call('media.assets', { projectId }),
  });
}

// Что держит ждущие задачи бэклога: незаконченные предшественницы по id задачи
export function useBacklogHolders(projectId: string) {
  return useQuery({
    queryKey: keys.backlogHolders(projectId),
    queryFn: () => call('backlog.holders', { projectId }),
  });
}

// Сделанные задачи, которые ждут проверки человеком: обновляются событиями 'backlog'
export function useAwaitingCheck(projectId: string) {
  return useQuery({
    queryKey: keys.awaitingCheck(projectId),
    queryFn: () => call('backlog.awaitingCheck', { projectId }),
  });
}

// Обсуждение проекта: состояние приходит событиями 'chat', запрос — только при открытии
export function useChatArchives(projectId: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.chatArchives(projectId),
    queryFn: () => call('chat.archives', { projectId }),
    enabled,
  });
}

export function useChat(projectId: string) {
  return useQuery({
    queryKey: keys.chat(projectId),
    queryFn: () => call('chat.state', { projectId }),
  });
}

export function useIterations(projectId: string) {
  return useQuery({
    queryKey: keys.iterations(projectId),
    queryFn: () => call('iterations.list', { projectId, limit: 400, before: null }),
  });
}

// История итераций страницами: фильтр, поиск и подсчёт выполняет база
export function useIterationPage(
  projectId: string,
  outcome: IterationOutcome | null,
  query: string,
  page: number,
  size: number,
) {
  return useQuery({
    queryKey: [...keys.iterationPages(projectId), outcome, query, page, size] as const,
    queryFn: () =>
      call('iterations.page', { projectId, limit: size, offset: page * size, outcome, query }),
    placeholderData: keepPreviousData,
  });
}

export function useIterationCounts(projectId: string) {
  return useQuery({
    queryKey: keys.iterationCounts(projectId),
    queryFn: () => call('iterations.counts', { projectId }),
  });
}

// Живое обновление итерации на загруженных страницах истории без перезапроса: известная заменяется на месте,
// новая встаёт в начало первой страницы без фильтра и поиска
export function upsertIterationPages(client: QueryClient, record: IterationRecord): void {
  for (const [key, data] of client.getQueriesData<{ items: IterationRecord[]; total: number }>({
    queryKey: keys.iterationPages(record.projectId),
  })) {
    if (!data) continue;
    const known = data.items.some(item => item.id === record.id);
    const firstUnfiltered = key[3] === null && key[4] === '' && key[5] === 0;
    const size = typeof key[6] === 'number' ? key[6] : data.items.length;
    if (known) {
      client.setQueryData(key, {
        ...data,
        items: data.items.map(item => (item.id === record.id ? record : item)),
      });
    } else if (firstUnfiltered) {
      client.setQueryData(key, {
        items: [record, ...data.items].slice(0, size),
        total: data.total + 1,
      });
    }
  }
  void client.invalidateQueries({ queryKey: keys.iterationCounts(record.projectId) });
}

export function useStats(projectId: string, sinceHours: number | null) {
  return useQuery({
    queryKey: keys.stats(projectId, sinceHours),
    queryFn: () => call('iterations.stats', { projectId, sinceHours }),
  });
}

export function useLoopLog(projectId: string) {
  return useQuery({
    queryKey: keys.log(projectId),
    queryFn: () => call('loop.log', { projectId, limit: 400 }),
  });
}

export function useLoopFile(projectId: string, key: LoopFileKey) {
  return useQuery({
    queryKey: keys.file(projectId, key),
    queryFn: () => call('files.read', { projectId, key }),
  });
}

export function useNotes(projectId: string) {
  return useQuery({
    queryKey: keys.notes(projectId),
    queryFn: () => call('notes.list', { projectId }),
  });
}

// Бэклог в базе: открытые задачи с подзадачами; кэш перечитывается по событию 'backlog'
export function useBacklog(projectId: string) {
  return useQuery({
    queryKey: keys.backlog(projectId),
    queryFn: () => call('backlog.open', { projectId }),
  });
}

// Задача итерации: ключ под ['backlog', projectId], поэтому правки бэклога обновляют и её
export function useBacklogItem(projectId: string, itemId: string | null) {
  return useQuery({
    queryKey: keys.backlogItem(projectId, itemId ?? ''),
    queryFn: () => call('backlog.get', { itemId: itemId ?? '' }),
    enabled: itemId !== null,
  });
}

export function useBacklogHistory(
  projectId: string,
  status: 'done' | 'blocked',
  page: number,
  size: number,
  query = '',
) {
  return useQuery({
    queryKey: [...keys.backlogHistory(projectId, status, page, size), query],
    queryFn: () =>
      call('backlog.history', { projectId, status, limit: size, offset: page * size, query }),
    placeholderData: keepPreviousData,
  });
}

export function useWorkingTree(projectId: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.tree(projectId),
    queryFn: () => call('loop.workingTree', { projectId }),
    enabled,
  });
}

export function useSettings() {
  // Настройки меняются из любого окна: при возврате фокуса окно перечитывает их (тема, мини-окно)
  return useQuery({
    queryKey: keys.settings,
    queryFn: () => call('app.settings', null),
    staleTime: 0,
  });
}

// Новая версия приложения: состояние приходит событием после каждой проверки
export function useUpdate() {
  return useQuery({ queryKey: keys.update, queryFn: () => call('app.update', null) });
}

export function useEnvironment() {
  return useQuery({
    queryKey: keys.environment,
    queryFn: () => call('app.environment', null),
    staleTime: 60_000,
  });
}

// Действие над главным процессом; после него обновляются проекты и всё, что назовёт вызывающий
export function useAction<C extends ApiChannel>(
  channel: C,
  invalidate: (input: ApiInput<C>) => readonly (readonly unknown[])[] = () => [],
) {
  const client = useQueryClient();
  return useMutation<ApiOutput<C>, Error, ApiInput<C>>({
    mutationFn: input => call(channel, input),
    onSuccess: async (_output, input) => {
      await Promise.all(
        [keys.projects, ...invalidate(input)].map(queryKey =>
          client.invalidateQueries({ queryKey }),
        ),
      );
    },
  });
}
