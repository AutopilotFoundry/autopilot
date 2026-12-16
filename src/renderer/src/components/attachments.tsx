import { useQuery } from '@tanstack/react-query';
import { FileText, Paperclip, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { ClipboardEvent, DragEvent, ReactNode } from 'react';

import { ATTACHMENT_FILE, attachmentRef, isImageFile, MAX_ATTACHMENT_BYTES } from '@shared/loop';

import { call, errorText } from '../lib/api';
import { t } from '../lib/i18n';

export interface Attachment {
  file: string;
  ref: string;
  name: string;
}

// Вложения черновика: загрузка в .autopilot/attachments сразу при добавлении, чтобы отправка была мгновенной
export function useAttachments(projectId: string, initial: Attachment[] = []) {
  const [items, setItems] = useState<Attachment[]>(initial);
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const add = async (files: File[]): Promise<void> => {
    setError(null);
    for (const file of files) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        setError(t('ui:attachments.tooBig', { name: file.name }));
        continue;
      }
      setUploading(count => count + 1);
      try {
        const data = await toBase64(file);
        const saved = await call('attachments.save', {
          projectId,
          name: file.name || t('ui:attachments.pasted'),
          data,
        });
        setItems(list => [...list, { ...saved, name: file.name || t('ui:attachments.pasted') }]);
      } catch (failure) {
        setError(`${file.name}: ${errorText(failure)}`);
      } finally {
        setUploading(count => count - 1);
      }
    }
  };

  return {
    items,
    uploading: uploading > 0,
    error,
    add: (files: File[]) => void add(files),
    remove: (file: string) => setItems(list => list.filter(item => item.file !== file)),
    clear: () => setItems([]),
  };
}

export type AttachmentsState = ReturnType<typeof useAttachments>;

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

// Обёртка поля ввода: картинку можно вставить из буфера (⌘V) или перетащить файлы прямо на поле
export function AttachDropZone({
  attachments,
  children,
}: {
  attachments: AttachmentsState;
  children: ReactNode;
}) {
  const [over, setOver] = useState(false);
  const onPaste = (event: ClipboardEvent<HTMLDivElement>): void => {
    const files = [...event.clipboardData.files];
    if (files.length === 0) return;
    event.preventDefault();
    attachments.add(files);
  };
  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    setOver(false);
    attachments.add([...event.dataTransfer.files]);
  };
  return (
    <div
      onPaste={onPaste}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={`relative rounded-md ${over ? 'ring-2 ring-ink' : ''}`}>
      {children}
      {over ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-md bg-ink-soft/80 text-[13px] font-medium text-ink">
          {t('ui:attachments.drop')}
        </div>
      ) : null}
    </div>
  );
}

// Кнопка выбора файлов и полоса вложений черновика с превью
export function AttachBar({
  projectId,
  attachments,
}: {
  projectId: string;
  attachments: AttachmentsState;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12.5px] text-text-2 transition-colors hover:bg-surface hover:text-text"
          title={t('ui:attachments.attachHint')}>
          <Paperclip className="size-3.5" aria-hidden />
          {t('ui:attachments.attach')}
        </button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          onChange={event => {
            attachments.add([...(event.target.files ?? [])]);
            event.target.value = '';
          }}
        />
        {attachments.uploading ? (
          <span className="text-[12px] text-text-3">{t('ui:loading')}</span>
        ) : null}
        {attachments.error ? (
          <span className="text-[12px] text-fail">{attachments.error}</span>
        ) : null}
      </div>
      {attachments.items.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {attachments.items.map(item => (
            <li key={item.file}>
              <AttachmentChip
                projectId={projectId}
                file={item.file}
                name={item.name}
                onRemove={() => attachments.remove(item.file)}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

// Вложение: превью картинки или значок файла; по клику картинка открывается крупно
export function AttachmentChip({
  projectId,
  file,
  name,
  onRemove,
}: {
  projectId: string;
  file: string;
  name?: string;
  onRemove?: () => void;
}) {
  const image = isImageFile(file);
  const [open, setOpen] = useState(false);
  const preview = useQuery({
    queryKey: ['attachment', projectId, file],
    queryFn: () => call('attachments.read', { projectId, file }),
    enabled: image,
    staleTime: Infinity,
  });
  const label = name ?? file.slice(9);
  return (
    <div className="group relative flex items-center gap-2 rounded-md border border-line bg-sunken p-1 pr-2">
      {image ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="block size-12 overflow-hidden rounded"
          title={label}>
          {preview.data ? (
            <img src={preview.data.dataUrl} alt={label} className="size-full object-cover" />
          ) : null}
        </button>
      ) : (
        <span className="flex size-12 items-center justify-center rounded bg-raised text-text-3">
          <FileText className="size-5" aria-hidden />
        </span>
      )}
      <span className="max-w-[160px] truncate text-[12px] text-text-2" title={label}>
        {label}
      </span>
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label={t('ui:attachments.remove', { name: label })}
          className="rounded p-0.5 text-text-3 transition-colors hover:bg-raised hover:text-fail">
          <X className="size-3.5" aria-hidden />
        </button>
      ) : null}
      {open && preview.data ? (
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label={t('ui:attachments.close')}
          className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-black/70 p-8">
          <img
            src={preview.data.dataUrl}
            alt={label}
            className="max-h-full max-w-full rounded-lg shadow-pop"
          />
        </button>
      ) : null}
    </div>
  );
}

// Ссылки на вложения в тексте задачи: строки «![имя](.autopilot/attachments/файл)» или «[имя](…)»
const REF = /!?\[([^\]]*)\]\((\.autopilot\/attachments\/([^)\s]+))\)/g;

export function attachmentsIn(text: string): { file: string; name: string }[] {
  return [...text.matchAll(REF)].flatMap(match => {
    const file = match[3] ?? '';
    return ATTACHMENT_FILE.test(file) ? [{ file, name: match[1] || file.slice(9) }] : [];
  });
}

export function stripAttachments(text: string): string {
  return text
    .replace(REF, '')
    .split('\n')
    .filter(line => line.trim())
    .join('\n');
}

export function attachmentLines(items: Attachment[]): string {
  return items
    .map(
      item =>
        `${isImageFile(item.file) ? '!' : ''}[${item.name.replace(/[[\]]/g, '')}](${attachmentRef(item.file)})`,
    )
    .join('\n');
}
