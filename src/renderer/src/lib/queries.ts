import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';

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
  tree: (id: string) => ['tree', id] as const,
  report: (id: string, range: string) => ['report', id, range] as const,
  diff: (iterationId: string) => ['diff', iterationId] as const,
  settings: ['settings'] as const,
  environment: ['environment'] as const,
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

export function useIterations(projectId: string) {
  return useQuery({
    queryKey: keys.iterations(projectId),
    queryFn: () => call('iterations.list', { projectId, limit: 400, before: null }),
  });
}

const ITERATION_PAGE = 50;
// Первая страница истории начинается с самой новой итерации
const FIRST_PAGE: number | null = null;

// История итераций страницами: фильтр и поиск выполняет база, следующая страница грузится при прокрутке
export function useIterationPages(
  projectId: string,
  outcome: IterationOutcome | null,
  query: string,
) {
  return useInfiniteQuery({
    queryKey: [...keys.iterationPages(projectId), outcome, query] as const,
    queryFn: ({ pageParam }) =>
      call('iterations.page', {
        projectId,
        limit: ITERATION_PAGE,
        before: pageParam,
        outcome,
        query,
      }),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: last =>
      last.length < ITERATION_PAGE ? undefined : (last.at(-1)?.number ?? undefined),
  });
}

export function useIterationCounts(projectId: string) {
  return useQuery({
    queryKey: keys.iterationCounts(projectId),
    queryFn: () => call('iterations.counts', { projectId }),
  });
}

// Живое обновление итерации в загруженных страницах истории, без перезагрузки всех страниц:
// известная заменяется на месте, новая встаёт в начало первой страницы списков без фильтра и поиска
export function upsertIterationPages(client: QueryClient, record: IterationRecord): void {
  for (const [key, data] of client.getQueriesData<InfiniteData<IterationRecord[], number | null>>({
    queryKey: keys.iterationPages(record.projectId),
  })) {
    if (!data) continue;
    const known = data.pages.some(page => page.some(item => item.id === record.id));
    const unfiltered = key[3] === null && key[4] === '';
    if (!known && !unfiltered) continue;
    const pages = known
      ? data.pages.map(page => page.map(item => (item.id === record.id ? record : item)))
      : data.pages.map((page, index) => (index === 0 ? [record, ...page] : page));
    client.setQueryData(key, { ...data, pages });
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
