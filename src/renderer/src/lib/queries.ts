import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ApiChannel, ApiInput, ApiOutput } from '@shared/api';
import type { LoopFileKey } from '@shared/loop';
import { call } from './api';

export const keys = {
  projects: ['projects'] as const,
  project: (id: string) => ['project', id] as const,
  iterations: (id: string) => ['iterations', id] as const,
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
  return useQuery({ queryKey: keys.project(projectId), queryFn: () => call('projects.get', { projectId }) });
}

export function useIterations(projectId: string) {
  return useQuery({
    queryKey: keys.iterations(projectId),
    queryFn: () => call('iterations.list', { projectId, limit: 400, before: null }),
  });
}

export function useStats(projectId: string, sinceHours: number | null) {
  return useQuery({
    queryKey: keys.stats(projectId, sinceHours),
    queryFn: () => call('iterations.stats', { projectId, sinceHours }),
  });
}

export function useLoopLog(projectId: string) {
  return useQuery({ queryKey: keys.log(projectId), queryFn: () => call('loop.log', { projectId, limit: 400 }) });
}

export function useLoopFile(projectId: string, key: LoopFileKey) {
  return useQuery({ queryKey: keys.file(projectId, key), queryFn: () => call('files.read', { projectId, key }) });
}

export function useNotes(projectId: string) {
  return useQuery({ queryKey: keys.notes(projectId), queryFn: () => call('notes.list', { projectId }) });
}

export function useWorkingTree(projectId: string, enabled: boolean) {
  return useQuery({ queryKey: keys.tree(projectId), queryFn: () => call('loop.workingTree', { projectId }), enabled });
}

export function useSettings() {
  // Настройки меняются из любого окна: при возврате фокуса окно перечитывает их (тема, мини-окно)
  return useQuery({ queryKey: keys.settings, queryFn: () => call('app.settings', null), staleTime: 0 });
}

export function useEnvironment() {
  return useQuery({ queryKey: keys.environment, queryFn: () => call('app.environment', null), staleTime: 60_000 });
}

// Действие над главным процессом; после него обновляются проекты и всё, что назовёт вызывающий
export function useAction<C extends ApiChannel>(channel: C, invalidate: (input: ApiInput<C>) => readonly (readonly unknown[])[] = () => []) {
  const client = useQueryClient();
  return useMutation<ApiOutput<C>, Error, ApiInput<C>>({
    mutationFn: (input) => call(channel, input),
    onSuccess: async (_output, input) => {
      await Promise.all([keys.projects, ...invalidate(input)].map((queryKey) => client.invalidateQueries({ queryKey })));
    },
  });
}
