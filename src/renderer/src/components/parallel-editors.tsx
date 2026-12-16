import { Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';

import { MAX_SLOTS, MERGE_GATES } from '@shared/project-config';
import type { MergeGate, ParallelSettings, ProjectConfig, SlotPort } from '@shared/project-config';

import { errorText } from '../lib/api';
import { t } from '../lib/i18n';
import { useAction } from '../lib/queries';

import { useConfirm } from './confirm';
import { Button, ChoiceCards, Field, IconButton, Input, Switch } from './ui';

type Patch = (change: (config: ProjectConfig) => ProjectConfig) => void;

const SLOT_CHOICES = Array.from({ length: MAX_SLOTS }, (_, index) => index + 1);
// Команды подготовки копии под частые менеджеры пакетов: одним нажатием
const SETUP_SUGGESTIONS = [
  'npm ci',
  'pnpm install --frozen-lockfile',
  'yarn install --frozen-lockfile',
  'bun install',
];
// Папки, которые обычно стоит брать из проекта: зависимости и кэши сборки частых экосистем
const COPY_SUGGESTIONS = ['node_modules', 'vendor', 'target', 'Pods'];
const TAG_PATTERN = /^[\w-]+$/;
const PATH_PATTERN = /^(?![\\/])(?!.*(?:^|[\\/])\.\.(?:[\\/]|$))[\w.@/\\-]+$/;
const SUGGESTION_CLASS =
  'rounded border border-line px-2 py-0.5 font-mono text-[12px] text-text-2 hover:border-line-strong hover:text-text';

// Параллельная работа: сколько слотов, как сливать, подготовка копий, порты и задачи, которые идут одни.
// Один слот — обычный цикл в самих репозиториях: остальные поля свёрнуты, их нечем применить
export function ParallelEditor({
  config,
  patch,
  projectId,
}: {
  config: ProjectConfig;
  patch: Patch;
  projectId: string;
}) {
  const id = useId();
  const settings = config.parallel;
  const set = <K extends keyof ParallelSettings>(key: K, value: ParallelSettings[K]): void =>
    patch(current => ({ ...current, parallel: { ...current.parallel, [key]: value } }));
  const parallel = settings.slots > 1;
  return (
    <div className="flex flex-col gap-6">
      <Field label={t('editors:parallel.slots')} hint={t('editors:parallel.slotsHint')}>
        <div
          className="flex flex-wrap gap-1.5"
          role="radiogroup"
          aria-label={t('editors:parallel.slots')}>
          {SLOT_CHOICES.map(count => (
            <button
              key={count}
              type="button"
              role="radio"
              aria-checked={settings.slots === count}
              onClick={() => set('slots', count)}
              className="h-9 min-w-10 rounded-md border border-line bg-raised px-3 font-mono text-[13.5px] tabular transition-colors hover:border-line-strong aria-checked:border-ink aria-checked:bg-ink-soft aria-checked:font-semibold">
              {count}
            </button>
          ))}
        </div>
      </Field>
      {parallel ? (
        <>
          <section className="flex flex-col gap-3 border-t border-line pt-5">
            <h3 className="text-[13.5px] font-semibold">{t('editors:parallel.merge')}</h3>
            <ChoiceCards<MergeGate>
              label={t('editors:parallel.merge')}
              value={settings.merge}
              options={MERGE_GATES.map(gate => ({
                value: gate,
                title: t(`editors:parallel.gate.${gate}`),
                about: t(`editors:parallel.gate.${gate}About`),
              }))}
              onChange={gate => set('merge', gate)}
            />
            <p className="max-w-[72ch] text-[12.5px] leading-relaxed text-text-3">
              {t('editors:parallel.mergeSafety')}
            </p>
          </section>
          <section className="flex flex-col gap-4 border-t border-line pt-5">
            <Field
              label={t('editors:parallel.copyDirs')}
              htmlFor={`${id}-copy`}
              hint={t('editors:parallel.copyDirsHint')}>
              <ListInput
                id={`${id}-copy`}
                value={settings.copyDirs}
                pattern={PATH_PATTERN}
                placeholder="node_modules"
                onChange={dirs => set('copyDirs', dirs)}
              />
              <div className="flex flex-wrap gap-1.5">
                {COPY_SUGGESTIONS.filter(option => !settings.copyDirs.includes(option)).map(
                  option => (
                    <button
                      key={option}
                      type="button"
                      className={SUGGESTION_CLASS}
                      onClick={() => set('copyDirs', [...settings.copyDirs, option])}>
                      + {option}
                    </button>
                  ),
                )}
              </div>
            </Field>
            <Field
              label={t('editors:parallel.setup')}
              htmlFor={`${id}-setup`}
              hint={t('editors:parallel.setupHint')}>
              <Input
                id={`${id}-setup`}
                className="font-mono"
                placeholder="npm ci"
                value={settings.setup}
                maxLength={2000}
                onChange={event => set('setup', event.target.value)}
              />
              <div className="flex flex-wrap gap-1.5">
                {SETUP_SUGGESTIONS.filter(option => option !== settings.setup.trim()).map(
                  option => (
                    <button
                      key={option}
                      type="button"
                      className={SUGGESTION_CLASS}
                      onClick={() => set('setup', option)}>
                      {option}
                    </button>
                  ),
                )}
              </div>
            </Field>
            <Switch
              id={`${id}-setup-when`}
              checked={settings.setupWhen === 'task'}
              onChange={value => set('setupWhen', value ? 'task' : 'create')}
              label={t('editors:parallel.setupEveryTask')}
              description={t('editors:parallel.setupEveryTaskAbout')}
            />
          </section>
          <PortsEditor
            ports={settings.ports}
            step={settings.portStep}
            slots={settings.slots}
            onPorts={ports => set('ports', ports)}
            onStep={step => set('portStep', step)}
          />
          <section className="flex flex-col gap-2 border-t border-line pt-5">
            <Field
              label={t('editors:parallel.exclusive')}
              htmlFor={`${id}-exclusive`}
              hint={t('editors:parallel.exclusiveHint')}>
              <ListInput
                id={`${id}-exclusive`}
                value={settings.exclusiveTags}
                pattern={TAG_PATTERN}
                placeholder="db, migration"
                onChange={tags => set('exclusiveTags', tags)}
              />
            </Field>
          </section>
        </>
      ) : (
        <p className="max-w-[72ch] text-[12.5px] leading-relaxed text-text-3">
          {t('editors:parallel.single')}
        </p>
      )}
      <RemoveCopies projectId={projectId} />
    </div>
  );
}

// Порты слотов: имя, переменная окружения и базовый порт; превью показывает порты первых слотов
function PortsEditor({
  ports,
  step,
  slots,
  onPorts,
  onStep,
}: {
  ports: SlotPort[];
  step: number;
  slots: number;
  onPorts: (ports: SlotPort[]) => void;
  onStep: (step: number) => void;
}) {
  const id = useId();
  const update = (index: number, change: Partial<SlotPort>): void =>
    onPorts(ports.map((port, current) => (current === index ? { ...port, ...change } : port)));
  const add = (): void => {
    const first = ports.length === 0;
    onPorts([
      ...ports,
      {
        name: first ? 'web' : `port${ports.length + 1}`,
        env: first ? 'PORT' : `PORT_${ports.length + 1}`,
        base: first ? 3000 : 4000 + ports.length * 1000,
      },
    ]);
  };
  return (
    <section className="flex flex-col gap-3 border-t border-line pt-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[13.5px] font-semibold">{t('editors:parallel.ports')}</h3>
        <Button size="sm" icon={Plus} onClick={add} disabled={ports.length >= 10}>
          {t('editors:parallel.addPort')}
        </Button>
      </div>
      <p className="max-w-[72ch] text-[12.5px] leading-relaxed text-text-3">
        {t('editors:parallel.portsHint')}
      </p>
      {ports.length > 0 ? (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-[1fr_1fr_110px_1.4fr_28px] gap-2 text-[12px] text-text-3">
            <span>{t('editors:parallel.portName')}</span>
            <span>{t('editors:parallel.portEnv')}</span>
            <span>{t('editors:parallel.portBase')}</span>
            <span>{t('editors:parallel.portSlots')}</span>
            <span />
          </div>
          {ports.map((port, index) => (
            <div
              key={index}
              className="grid grid-cols-[1fr_1fr_110px_1.4fr_28px] items-center gap-2">
              <Input
                aria-label={t('editors:parallel.portName')}
                className="font-mono"
                value={port.name}
                onChange={event => update(index, { name: event.target.value.trim() })}
              />
              <Input
                aria-label={t('editors:parallel.portEnv')}
                className="font-mono"
                value={port.env}
                onChange={event => update(index, { env: event.target.value.trim() })}
              />
              <Input
                aria-label={t('editors:parallel.portBase')}
                type="number"
                min={1024}
                max={65_000}
                className="font-mono tabular"
                value={port.base}
                onChange={event => update(index, { base: Number(event.target.value) })}
              />
              <span className="truncate font-mono text-[12px] text-text-2 tabular">
                {Array.from({ length: slots }, (_, slot) => port.base + step * (slot + 1)).join(
                  ' · ',
                )}
              </span>
              <IconButton
                icon={Trash2}
                label={t('editors:parallel.removePort')}
                onClick={() => onPorts(ports.filter((_, current) => current !== index))}
              />
            </div>
          ))}
          <p className="text-[12.5px] text-text-3">
            {t('editors:parallel.portUse', { name: ports[0]?.name ?? 'web' })}
          </p>
        </div>
      ) : null}
      <Field label={t('editors:parallel.portStep')} htmlFor={`${id}-step`}>
        <Input
          id={`${id}-step`}
          type="number"
          min={1}
          max={1000}
          className="max-w-[120px] font-mono tabular"
          value={step}
          onChange={event => onStep(Number(event.target.value))}
        />
      </Field>
    </section>
  );
}

// Список через запятую или пробел (метки без решёток и скобок, как в бэклоге, или пути папок); неподходящее по
// pattern отбрасывается при выходе из поля. Изменение значения снаружи (кнопка подсказки) показывается сразу
function ListInput({
  id,
  value,
  pattern,
  placeholder,
  onChange,
}: {
  id: string;
  value: string[];
  pattern: RegExp;
  placeholder: string;
  onChange: (items: string[]) => void;
}) {
  const joined = value.join(', ');
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (raw: string): void => {
    const items = [
      ...new Set(
        raw
          .split(/[\s,]+/)
          .map(item => item.replace(/^[[#]+|]+$/g, '').trim())
          .filter(item => pattern.test(item)),
      ),
    ];
    onChange(items);
    setDraft(null);
  };
  return (
    <Input
      id={id}
      className="font-mono"
      value={draft ?? joined}
      placeholder={placeholder}
      onChange={event => setDraft(event.target.value)}
      onBlur={event => commit(event.target.value)}
    />
  );
}

// Копии репозиториев занимают место на диске: их можно удалить, ветки и коммиты остаются
function RemoveCopies({ projectId }: { projectId: string }) {
  const remove = useAction('loop.removeWorktrees');
  const { ask, dialog } = useConfirm();
  const [result, setResult] = useState<string | null>(null);
  return (
    <section className="flex flex-col gap-2 border-t border-line pt-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-[13.5px] font-medium">{t('editors:parallel.copies')}</span>
          <span className="max-w-[60ch] text-[12.5px] leading-relaxed text-text-3">
            {result ?? t('editors:parallel.copiesAbout')}
          </span>
        </div>
        <Button
          size="sm"
          icon={Trash2}
          busy={remove.isPending}
          onClick={() =>
            ask({
              title: t('editors:parallel.copiesConfirm'),
              body: t('editors:parallel.copiesConfirmBody'),
              confirmLabel: t('editors:parallel.copiesRemove'),
              onConfirm: () =>
                remove.mutate(
                  { projectId },
                  {
                    onSuccess: count => setResult(t('editors:parallel.copiesRemoved', { count })),
                    onError: error => setResult(errorText(error)),
                  },
                ),
            })
          }>
          {t('editors:parallel.copiesRemove')}
        </Button>
      </div>
      {dialog}
    </section>
  );
}
