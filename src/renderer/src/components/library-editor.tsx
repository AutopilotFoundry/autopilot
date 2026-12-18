import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, FileAudio, FileVideo, FolderOpen, Plus, Trash2, Type, Upload } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import type { DragEvent } from 'react';

import { suggestedMaterials } from '@shared/content-style';
import {
  extensionOf,
  guessLibraryKind,
  isLibraryImage,
  LIBRARY_EXTENSIONS,
  LIBRARY_KINDS,
  LIBRARY_USES,
  MAX_LIBRARY_BYTES,
} from '@shared/library';
import type { LibraryFileInfo, LibraryItem, LibraryKind, LibraryUse } from '@shared/library';
import type { ProjectConfig } from '@shared/project-config';

import { call, errorText } from '../lib/api';
import { t } from '../lib/i18n';

import { Button, ChipsInput, Field, IconButton, Input, Select, Textarea } from './ui';

type Patch = (change: (config: ProjectConfig) => ProjectConfig) => void;

// Как материал используется, если человек не сказал иначе: персонажи и голос — образцы для генераторов
const DEFAULT_USE: Record<LibraryKind, LibraryUse> = {
  character: 'reference',
  brand: 'asset',
  product: 'asset',
  footage: 'asset',
  background: 'asset',
  music: 'asset',
  voice: 'reference',
  font: 'asset',
  other: 'asset',
};

const libraryKey = (projectId: string) => ['library-files', projectId] as const;

export function useLibraryFiles(projectId: string) {
  return useQuery({
    queryKey: libraryKey(projectId),
    queryFn: () => call('library.files', { projectId }),
  });
}

// Загрузка файла в библиотеку и запись о нём в черновик настроек; ответ — путь внутри библиотеки
export function useLibraryUpload(projectId: string, patch: Patch) {
  const client = useQueryClient();
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const upload = async (files: File[], kind: LibraryKind | null): Promise<string[]> => {
    setError(null);
    const saved: string[] = [];
    for (const file of files) {
      const target = kind ?? (isLibraryImage(file.name) ? 'other' : guessLibraryKind(file.name));
      if (file.size > MAX_LIBRARY_BYTES) {
        setError(`${file.name}: ${t('errors:libraryTooBig')}`);
        continue;
      }
      setUploading(count => count + 1);
      try {
        const data = await toBase64(file);
        const result = await call('library.save', {
          projectId,
          kind: target,
          name: file.name,
          data,
        });
        const item: LibraryItem = {
          file: result.file,
          kind: target,
          name: file.name.replace(/\.[^.]+$/, '').slice(0, 80) || target,
          description: '',
          use: DEFAULT_USE[target],
          series: [],
        };
        addItems(patch, [item]);
        saved.push(result.file);
      } catch (failure) {
        setError(`${file.name}: ${errorText(failure)}`);
      } finally {
        setUploading(count => count - 1);
      }
    }
    await client.invalidateQueries({ queryKey: libraryKey(projectId) });
    return saved;
  };
  return { upload, uploading: uploading > 0, error };
}

function addItems(patch: Patch, items: LibraryItem[]): void {
  patch(current =>
    current.content
      ? {
          ...current,
          content: { ...current.content, library: [...current.content.library, ...items] },
        }
      : current,
  );
}

// Библиотека материалов видео-проекта: что загружено, как это использовать и для каких рубрик
export function LibraryEditor({
  projectId,
  config,
  patch,
}: {
  projectId: string;
  config: ProjectConfig;
  patch: Patch;
}) {
  const content = config.content;
  const files = useLibraryFiles(projectId);
  const client = useQueryClient();
  const { upload, uploading, error } = useLibraryUpload(projectId, patch);
  const [filter, setFilter] = useState<LibraryKind | null>(null);
  const [over, setOver] = useState(false);
  if (!content) return null;
  const library = content.library;
  const described = new Set(library.map(item => item.file));
  const orphans = (files.data ?? []).filter(file => !described.has(file.file));
  const onDisk = new Map((files.data ?? []).map(file => [file.file, file]));
  const shown = filter ? library.filter(item => item.kind === filter) : library;
  const setItem = (file: string, change: Partial<LibraryItem>): void =>
    patch(current =>
      current.content
        ? {
            ...current,
            content: {
              ...current.content,
              library: current.content.library.map(item =>
                item.file === file ? { ...item, ...change } : item,
              ),
            },
          }
        : current,
    );
  const removeItem = (file: string): void =>
    patch(current =>
      current.content
        ? {
            ...current,
            content: {
              ...current.content,
              library: current.content.library.filter(item => item.file !== file),
              // Персонажи теряют убранный образец: иначе настройки не сохранятся
              series: current.content.series.map(series => ({
                ...series,
                characters: series.characters.map(character => ({
                  ...character,
                  references: character.references.filter(reference => reference !== file),
                })),
              })),
            },
          }
        : current,
    );
  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    setOver(false);
    void upload([...event.dataTransfer.files], filter);
  };

  return (
    <div className="flex flex-col gap-5">
      <p className="max-w-[72ch] text-[13px] text-text-2">{t('content:library.about')}</p>
      <Suggested kinds={suggestedMaterials(content)} library={library} onPick={setFilter} />
      <div
        onDragOver={event => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        onPaste={event => {
          const pasted = [...event.clipboardData.files];
          if (pasted.length > 0) void upload(pasted, filter);
        }}
        tabIndex={0}
        className={`flex flex-col gap-3 rounded-lg border border-dashed p-4 outline-none transition-colors focus-visible:border-ink ${over ? 'border-ink bg-ink-soft' : 'border-line-strong'}`}>
        <div className="flex flex-wrap items-center gap-1.5" role="tablist">
          <KindTab
            active={filter === null}
            onClick={() => setFilter(null)}
            label={t('content:library.all')}
            count={library.length}
          />
          {LIBRARY_KINDS.map(kind => (
            <KindTab
              key={kind}
              active={filter === kind}
              onClick={() => setFilter(kind)}
              label={t(`content:library.kind.${kind}`)}
              count={library.filter(item => item.kind === kind).length}
            />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <UploadButton kind={filter} onFiles={chosen => void upload(chosen, filter)} />
          <p className="text-[12.5px] text-text-3">
            {uploading ? t('content:library.uploading') : t('content:library.drop')}
          </p>
        </div>
        {filter ? (
          <p className="text-[12px] text-text-3">{t(`content:library.kindAbout.${filter}`)}</p>
        ) : null}
        {error ? <p className="text-[12.5px] text-fail">{error}</p> : null}
      </div>
      {library.length > 0 ? (
        <p className="text-[12px] text-text-3">{t('content:library.saveHint')}</p>
      ) : (
        <p className="text-[13px] text-text-3">{t('content:library.empty')}</p>
      )}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
        {shown.map(item => (
          <LibraryCard
            key={item.file}
            projectId={projectId}
            item={item}
            info={onDisk.get(item.file) ?? null}
            seriesNames={content.series.map(series => series.name)}
            onChange={change => setItem(item.file, change)}
            onRemove={() => removeItem(item.file)}
          />
        ))}
      </ul>
      {orphans.length > 0 ? (
        <div className="flex flex-col gap-2 rounded-lg border border-line bg-sunken p-4">
          <p className="text-[13px] font-medium">{t('content:library.orphans')}</p>
          <p className="text-[12px] text-text-3">{t('content:library.orphansAbout')}</p>
          <ul className="flex flex-col gap-1.5">
            {orphans.map(orphan => (
              <li key={orphan.file} className="flex flex-wrap items-center gap-2 text-[12.5px]">
                <span className="font-mono">{orphan.file}</span>
                <Button
                  variant="ghost"
                  onClick={() => {
                    const kind =
                      LIBRARY_KINDS.find(value => orphan.file.startsWith(`${value}/`)) ?? 'other';
                    addItems(patch, [
                      {
                        file: orphan.file,
                        kind,
                        name:
                          orphan.file
                            .split('/')
                            .at(-1)
                            ?.replace(/\.[^.]+$/, '') ?? kind,
                        description: '',
                        use: DEFAULT_USE[kind],
                        series: [],
                      },
                    ]);
                  }}>
                  {t('content:library.adopt')}
                </Button>
                <Button
                  variant="ghost"
                  onClick={() =>
                    void call('library.remove', { projectId, file: orphan.file }).then(() =>
                      client.invalidateQueries({ queryKey: libraryKey(projectId) }),
                    )
                  }>
                  {t('content:library.delete')}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function Suggested({
  kinds,
  library,
  onPick,
}: {
  kinds: readonly LibraryKind[];
  library: LibraryItem[];
  onPick: (kind: LibraryKind) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] font-medium">{t('content:library.suggested')}</p>
      <ul className="flex flex-wrap gap-2">
        {kinds.map(kind => {
          const has = library.some(item => item.kind === kind);
          return (
            <li key={kind}>
              <button
                type="button"
                onClick={() => onPick(kind)}
                title={t(`content:library.kindAbout.${kind}`)}
                className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12.5px] transition-colors hover:border-line-strong ${has ? 'border-ok text-text' : 'border-line text-text-2'}`}>
                {has ? <Check className="size-3.5 text-ok" aria-hidden /> : null}
                {t(`content:library.kind.${kind}`)}
                <span className="text-text-3">
                  · {has ? t('content:library.have') : t('content:library.missing')}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function KindTab({
  active,
  onClick,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className="rounded-md px-2.5 py-1 text-[12.5px] text-text-2 aria-selected:bg-sunken aria-selected:font-medium aria-selected:text-text">
      {label}
      {count > 0 ? <span className="ml-1 text-text-3">{count}</span> : null}
    </button>
  );
}

// Выбор файлов: с видом — только его форматы, без вида — любые форматы библиотеки
export function UploadButton({
  kind,
  onFiles,
  label = t('content:library.add'),
}: {
  kind: LibraryKind | null;
  onFiles: (files: File[]) => void;
  label?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const extensions = kind
    ? LIBRARY_EXTENSIONS[kind]
    : [...new Set(LIBRARY_KINDS.flatMap(value => LIBRARY_EXTENSIONS[value]))];
  return (
    <>
      <Button icon={Upload} variant="primary" onClick={() => input.current?.click()}>
        {label}
      </Button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={extensions.map(extension => `.${extension}`).join(',')}
        onChange={event => {
          const chosen = [...(event.target.files ?? [])];
          event.target.value = '';
          if (chosen.length > 0) onFiles(chosen);
        }}
      />
    </>
  );
}

function LibraryCard({
  projectId,
  item,
  info,
  seriesNames,
  onChange,
  onRemove,
}: {
  projectId: string;
  item: LibraryItem;
  info: LibraryFileInfo | null;
  seriesNames: string[];
  onChange: (change: Partial<LibraryItem>) => void;
  onRemove: () => void;
}) {
  const id = useId();
  return (
    <li className="flex flex-col gap-3 rounded-lg border border-line bg-raised p-3">
      <div className="flex items-start gap-3">
        <LibraryThumb projectId={projectId} file={item.file} size="size-20" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Input
            aria-label={t('content:library.name')}
            value={item.name}
            onChange={event => onChange({ name: event.target.value })}
          />
          <p className="truncate font-mono text-[11.5px] text-text-3">
            {item.file}
            {info ? ` · ${(info.bytes / 1024 / 1024).toFixed(1)} MB` : ''}
          </p>
          <p className="text-[11.5px] text-text-3">{t(`content:library.kind.${item.kind}`)}</p>
        </div>
        <div className="flex flex-col gap-1">
          {info ? (
            <IconButton
              icon={FolderOpen}
              label={t('content:library.open')}
              onClick={() => void call('app.openPath', { path: info.path })}
            />
          ) : null}
          <IconButton
            icon={Trash2}
            label={t('content:library.remove')}
            className="hover:text-fail"
            onClick={onRemove}
          />
        </div>
      </div>
      <Field label={t('content:library.use')}>
        <Select
          value={item.use}
          onChange={event => {
            const use = LIBRARY_USES.find(value => value === event.target.value);
            if (use) onChange({ use });
          }}>
          {LIBRARY_USES.map(use => (
            <option key={use} value={use}>
              {t(`content:library.useName.${use}`)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('content:library.description')}>
        <Textarea
          rows={2}
          value={item.description}
          onChange={event => onChange({ description: event.target.value })}
        />
      </Field>
      {seriesNames.length > 0 ? (
        <Field
          label={t('content:library.series')}
          hint={t('content:library.seriesHint')}
          htmlFor={`${id}-series`}>
          <ChipsInput
            id={`${id}-series`}
            value={item.series}
            pattern={/^.{1,80}$/}
            placeholder={seriesNames.join(', ')}
            removeLabel={value => t('content:editor.remove', { item: value })}
            onChange={series => onChange({ series })}
          />
        </Field>
      ) : null}
    </li>
  );
}

// Миниатюра материала: картинка — превью из главного процесса, остальное — значок по формату
export function LibraryThumb({
  projectId,
  file,
  size,
}: {
  projectId: string;
  file: string;
  size: string;
}) {
  const image = isLibraryImage(file);
  const preview = useQuery({
    queryKey: ['library-preview', projectId, file],
    queryFn: () => call('library.preview', { projectId, file }),
    enabled: image,
    staleTime: Infinity,
  });
  const extension = extensionOf(file);
  const Icon = ['mp3', 'wav', 'm4a', 'aac', 'ogg'].includes(extension)
    ? FileAudio
    : ['ttf', 'otf', 'woff', 'woff2'].includes(extension)
      ? Type
      : ['mp4', 'mov', 'webm'].includes(extension)
        ? FileVideo
        : Plus;
  return (
    <div
      className={`${size} flex shrink-0 items-center justify-center overflow-hidden rounded-md bg-sunken`}>
      {image && preview.data?.dataUrl ? (
        <img src={preview.data.dataUrl} alt="" className="size-full object-cover" />
      ) : (
        <Icon className="size-6 text-text-3" aria-hidden />
      )}
    </div>
  );
}

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string') return reject(new Error(t('ui:attachments.unreadable')));
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error(t('ui:attachments.unreadable')));
    reader.readAsDataURL(file);
  });
}
