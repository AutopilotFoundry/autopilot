import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import type { LoopFileKey } from '@shared/loop';

import { call } from './api';
import { keys, useLoopFile } from './queries';

// Черновик файла цикла: правка не теряется, если агент меняет файл; запись идёт с версией, на которой начата правка
export function useFileDraft(projectId: string, key: LoopFileKey) {
  const client = useQueryClient();
  const file = useLoopFile(projectId, key);
  const [draft, setDraft] = useState<string | null>(null);
  const [base, setBase] = useState<number | null>(null);

  useEffect(() => {
    setDraft(null);
    setBase(null);
  }, [projectId, key]);

  const server = file.data?.content ?? '';
  const dirty = draft !== null && draft !== server;
  // Файл сменился на диске, пока в черновике есть правки
  const stale = dirty && base !== null && file.data?.mtimeMs !== base;

  const save = useMutation({
    mutationFn: (content: string) =>
      call('files.write', {
        projectId,
        key,
        content,
        baseMtimeMs: base ?? file.data?.mtimeMs ?? null,
      }),
    onSuccess: async () => {
      setDraft(null);
      setBase(null);
      await client.invalidateQueries({ queryKey: keys.file(projectId, key) });
    },
  });

  return {
    file,
    value: draft ?? server,
    dirty,
    stale,
    edit: (value: string): void => {
      if (draft === null) setBase(file.data?.mtimeMs ?? null);
      setDraft(value);
    },
    discard: (): void => {
      setDraft(null);
      setBase(null);
      save.reset();
    },
    save,
  };
}
