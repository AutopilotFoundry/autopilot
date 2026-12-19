import { Plus, Trash2 } from 'lucide-react';
import { useId } from 'react';

import {
  ASPECTS,
  GENERATOR_KINDS,
  PUBLISH_MODES,
  PUBLISH_PLATFORMS,
  PUBLISH_PRIVACY,
} from '@shared/content';
import type {
  Character,
  ContentSettings,
  GeneratorSettings,
  ProjectKind,
  PublishChannel,
  Series,
} from '@shared/content';
import { CONTENT_PRESETS, contentPresetOf, withContentPreset } from '@shared/content-style';
import { isLibraryImage } from '@shared/library';
import type { LibraryItem } from '@shared/library';
import { GENERATOR_PROVIDER_NAMES, GENERATOR_PROVIDERS } from '@shared/media';
import type { ProjectConfig } from '@shared/project-config';

import { t } from '../lib/i18n';
import { useSettings } from '../lib/queries';

import { LibraryThumb, UploadButton, useLibraryUpload } from './library-editor';
import {
  Button,
  ChipsInput,
  ChoiceCards,
  Field,
  IconButton,
  Input,
  Select,
  Switch,
  Textarea,
} from './ui';

type Patch = (change: (config: ProjectConfig) => ProjectConfig) => void;

// Вид нового проекта: код или видео-конвейер
export function KindPicker({
  value,
  onChange,
}: {
  value: ProjectKind;
  onChange: (kind: ProjectKind) => void;
}) {
  return (
    <ChoiceCards
      label={t('content:editor.kind')}
      value={value}
      onChange={onChange}
      options={[
        { value: 'code', title: t('content:kind.code'), about: t('content:kind.codeAbout') },
        {
          value: 'content',
          title: t('content:kind.content'),
          about: t('content:kind.contentAbout'),
        },
      ]}
    />
  );
}

// Пресет видео-проекта: стиль, длина, критерии качества и публикация одним выбором
export function ContentPresetPicker({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const active = contentPresetOf(config.content);
  return (
    <div className="flex flex-col gap-2">
      <ChoiceCards
        label={t('content:editor.preset')}
        value={active ?? 'ads'}
        onChange={preset =>
          patch(current => ({ ...current, content: withContentPreset(current.content, preset) }))
        }
        options={CONTENT_PRESETS.map(preset => ({
          value: preset,
          title: t(`content:style.${preset}`),
          about: t(`content:style.${preset}About`),
        }))}
      />
      {!active ? (
        <p className="text-[12.5px] text-text-3">{t('content:editor.presetCustom')}</p>
      ) : null}
    </div>
  );
}

// Рецепт формата: агент получает его в промпте и делит эпизод на этапы по нему
export function PlaybookEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const content = config.content;
  if (!content) return null;
  return (
    <Field label={t('content:editor.playbook')} hint={t('content:editor.playbookHint')}>
      <Textarea
        rows={14}
        className="font-mono text-[12.5px]"
        value={content.playbook}
        onChange={event =>
          patch(current =>
            current.content
              ? { ...current, content: { ...current.content, playbook: event.target.value } }
              : current,
          )
        }
      />
    </Field>
  );
}

// Формат кадра и длина ролика
export function FormatEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const { content } = config;
  if (!content) return null;
  const setFormat = (change: Partial<ContentSettings['format']>): void =>
    patch(current =>
      current.content
        ? {
            ...current,
            content: { ...current.content, format: { ...current.content.format, ...change } },
          }
        : current,
    );
  const number = (value: string): number => Number.parseInt(value, 10) || 0;
  const { format } = content;
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-4">
      <Field label={t('content:editor.aspect')} hint={t('content:editor.formatHint')}>
        <Select
          value={format.aspect}
          onChange={event => {
            const aspect = ASPECTS.find(value => value === event.target.value);
            if (aspect) setFormat({ aspect });
          }}>
          {ASPECTS.map(aspect => (
            <option key={aspect} value={aspect}>
              {aspect}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('content:editor.longSide')}>
        <Input
          type="number"
          value={format.longSide}
          onChange={event => setFormat({ longSide: number(event.target.value) })}
        />
      </Field>
      <Field label={t('content:editor.fps')}>
        <Input
          type="number"
          value={format.fps}
          onChange={event => setFormat({ fps: number(event.target.value) })}
        />
      </Field>
      <Field label={t('content:editor.minSec')}>
        <Input
          type="number"
          value={format.minSec}
          onChange={event => setFormat({ minSec: number(event.target.value) })}
        />
      </Field>
      <Field label={t('content:editor.maxSec')}>
        <Input
          type="number"
          value={format.maxSec}
          onChange={event => setFormat({ maxSec: number(event.target.value) })}
        />
      </Field>
    </div>
  );
}

type ContentPatch = (change: (content: ContentSettings) => ContentSettings) => void;

// Правка настроек видео внутри конфига: у проекта кода их нет — правка ничего не делает
function contentPatch(patch: Patch): ContentPatch {
  return change =>
    patch(current =>
      current.content ? { ...current, content: change(current.content) } : current,
    );
}

function numberValue(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function lines(value: string): string[] {
  return value
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
}

// Рубрики канала с персонажами: по ним агент планирует эпизоды и держит облик героев
export function SeriesEditor({
  projectId,
  config,
  patch,
}: {
  projectId: string;
  config: ProjectConfig;
  patch: Patch;
}) {
  const id = useId();
  const content = config.content;
  if (!content) return null;
  const update = contentPatch(patch);
  const setSeries = (index: number, change: (series: Series) => Series): void =>
    update(current => ({
      ...current,
      series: current.series.map((entry, i) => (i === index ? change(entry) : entry)),
    }));
  return (
    <div className="flex flex-col gap-4">
      {content.series.length === 0 ? (
        <p className="text-[13px] text-text-3">{t('content:editor.seriesEmpty')}</p>
      ) : null}
      {content.series.map((series, index) => (
        <div
          key={index}
          className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-4">
          <div className="flex items-start gap-3">
            <div className="grid flex-1 grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
              <Field label={t('content:editor.seriesName')}>
                <Input
                  value={series.name}
                  onChange={event =>
                    setSeries(index, entry => ({ ...entry, name: event.target.value }))
                  }
                />
              </Field>
              <Field label={t('content:editor.seriesLanguage')}>
                <Input
                  value={series.language}
                  onChange={event =>
                    setSeries(index, entry => ({ ...entry, language: event.target.value }))
                  }
                />
              </Field>
              <Field label={t('content:editor.seriesPerDay')}>
                <Input
                  type="number"
                  value={series.perDay}
                  onChange={event =>
                    setSeries(index, entry => ({
                      ...entry,
                      perDay: numberValue(event.target.value),
                    }))
                  }
                />
              </Field>
            </div>
            <IconButton
              icon={Trash2}
              label={t('content:editor.seriesRemove', { name: series.name })}
              className="hover:text-fail"
              onClick={() =>
                update(current => ({
                  ...current,
                  series: current.series.filter((_, i) => i !== index),
                }))
              }
            />
          </div>
          <Field label={t('content:editor.seriesBrief')}>
            <Textarea
              rows={3}
              value={series.brief}
              onChange={event =>
                setSeries(index, entry => ({ ...entry, brief: event.target.value }))
              }
            />
          </Field>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
            <Field label={t('content:editor.seriesTone')}>
              <Input
                value={series.tone}
                onChange={event =>
                  setSeries(index, entry => ({ ...entry, tone: event.target.value }))
                }
              />
            </Field>
            <Field label={t('content:editor.seriesAudience')}>
              <Input
                value={series.audience}
                onChange={event =>
                  setSeries(index, entry => ({ ...entry, audience: event.target.value }))
                }
              />
            </Field>
          </div>
          <Field
            label={t('content:editor.seriesChannels')}
            hint={t('content:editor.seriesChannelsHint')}
            htmlFor={`${id}-channels-${index}`}>
            <ChipsInput
              id={`${id}-channels-${index}`}
              value={series.channels}
              pattern={/^.{1,80}$/}
              placeholder={content.publish.channels.map(channel => channel.name).join(', ')}
              removeLabel={item => t('content:editor.remove', { item })}
              onChange={channels => setSeries(index, entry => ({ ...entry, channels }))}
            />
          </Field>
          <Field label={t('content:editor.seriesStyle')}>
            <Textarea
              rows={2}
              value={series.styleGuide}
              onChange={event =>
                setSeries(index, entry => ({ ...entry, styleGuide: event.target.value }))
              }
            />
          </Field>
          <Switch
            id={`${id}-enabled-${index}`}
            checked={series.enabled}
            onChange={enabled => setSeries(index, entry => ({ ...entry, enabled }))}
            label={t('content:editor.seriesEnabled')}
          />
          <CharactersEditor
            projectId={projectId}
            library={content.library}
            patch={patch}
            characters={series.characters}
            onChange={change =>
              setSeries(index, entry => ({ ...entry, characters: change(entry.characters) }))
            }
          />
        </div>
      ))}
      <Button
        icon={Plus}
        className="self-start"
        onClick={() =>
          update(current => ({
            ...current,
            series: [
              ...current.series,
              {
                name: t('content:editor.newSeries'),
                brief: '',
                tone: '',
                audience: '',
                language: 'en',
                perDay: 1,
                channels: [],
                characters: [],
                styleGuide: '',
                enabled: true,
              },
            ],
          }))
        }>
        {t('content:editor.seriesAdd')}
      </Button>
    </div>
  );
}

function CharactersEditor({
  projectId,
  library,
  patch,
  characters,
  onChange,
}: {
  projectId: string;
  library: LibraryItem[];
  patch: Patch;
  characters: Character[];
  // Правка функцией от текущего списка: загрузка образца заканчивается позже, чем начинается
  onChange: (change: (characters: Character[]) => Character[]) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] font-medium">{t('content:editor.characters')}</p>
      {characters.map((character, index) => {
        const set = (change: (character: Character) => Character): void =>
          onChange(current => current.map((entry, i) => (i === index ? change(entry) : entry)));
        return (
          <div key={index} className="flex flex-col gap-3 rounded-md bg-sunken p-3">
            <div className="flex items-start gap-3">
              <div className="grid flex-1 grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
                <Field label={t('content:editor.characterName')}>
                  <Input
                    value={character.name}
                    onChange={event => set(entry => ({ ...entry, name: event.target.value }))}
                  />
                </Field>
                <Field
                  label={t('content:editor.characterVoice')}
                  hint={t('content:editor.characterVoiceHint')}>
                  <Input
                    className="font-mono text-[12.5px]"
                    value={character.voice}
                    onChange={event => set(entry => ({ ...entry, voice: event.target.value }))}
                  />
                </Field>
                <Field label={t('content:editor.characterSeed')}>
                  <Input
                    value={character.seed}
                    onChange={event => set(entry => ({ ...entry, seed: event.target.value }))}
                  />
                </Field>
              </div>
              <IconButton
                icon={Trash2}
                label={t('content:editor.characterRemove', { name: character.name })}
                className="hover:text-fail"
                onClick={() => onChange(current => current.filter((_, i) => i !== index))}
              />
            </div>
            <Field label={t('content:editor.characterDescription')}>
              <Textarea
                rows={2}
                value={character.description}
                onChange={event => set(entry => ({ ...entry, description: event.target.value }))}
              />
            </Field>
            <Field
              label={t('content:editor.characterReferences')}
              hint={t('content:characterPick')}>
              <ReferencePicker
                projectId={projectId}
                library={library}
                patch={patch}
                selected={character.references}
                onToggle={file =>
                  set(entry => ({
                    ...entry,
                    references: entry.references.includes(file)
                      ? entry.references.filter(reference => reference !== file)
                      : [...entry.references, file].slice(0, 8),
                  }))
                }
                onAdded={files =>
                  set(entry => ({
                    ...entry,
                    references: [...entry.references, ...files].slice(0, 8),
                  }))
                }
              />
            </Field>
          </div>
        );
      })}
      <Button
        icon={Plus}
        className="self-start"
        onClick={() =>
          onChange(current => [
            ...current,
            {
              name: t('content:editor.newCharacter'),
              description: '',
              references: [],
              seed: '',
              voice: '',
            },
          ])
        }>
        {t('content:editor.characterAdd')}
      </Button>
    </div>
  );
}

// Образцы персонажа: картинки библиотеки (персонажи первыми) переключаются нажатием; новые загружаются сюда же
function ReferencePicker({
  projectId,
  library,
  patch,
  selected,
  onToggle,
  onAdded,
}: {
  projectId: string;
  library: LibraryItem[];
  patch: Patch;
  selected: string[];
  onToggle: (file: string) => void;
  onAdded: (files: string[]) => void;
}) {
  const { upload, uploading, error } = useLibraryUpload(projectId, patch);
  const images = library
    .filter(item => isLibraryImage(item.file))
    .sort((a, b) => Number(b.kind === 'character') - Number(a.kind === 'character'));
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {images.map(item => {
          const on = selected.includes(item.file);
          return (
            <button
              key={item.file}
              type="button"
              aria-pressed={on}
              title={item.name}
              onClick={() => onToggle(item.file)}
              className={`rounded-md border-2 p-0.5 transition-colors ${on ? 'border-ink' : 'border-transparent opacity-70 hover:opacity-100'}`}>
              <LibraryThumb projectId={projectId} file={item.file} size="size-16" />
            </button>
          );
        })}
        <UploadButton
          kind="character"
          label={uploading ? t('content:library.uploading') : t('content:characterUpload')}
          onFiles={files => void upload(files, 'character').then(onAdded)}
        />
      </div>
      {error ? <p className="text-[12px] text-fail">{error}</p> : null}
    </div>
  );
}

// Провайдер и модель для каждого вида генерации, цена для бюджета; ключ провайдера — в настройках приложения
export function GeneratorsEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const settings = useSettings();
  const content = config.content;
  if (!content) return null;
  const update = contentPatch(patch);
  const secrets = settings.data?.secretsSet ?? [];
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[12.5px] text-text-3">{t('content:editor.priceHint')}</p>
      {GENERATOR_KINDS.map(kind => {
        const generator = content.generators[kind];
        const set = (change: Partial<GeneratorSettings>): void =>
          update(current => ({
            ...current,
            generators: {
              ...current.generators,
              [kind]: { ...current.generators[kind], ...change },
            },
          }));
        const providers = GENERATOR_PROVIDER_NAMES.filter(name =>
          GENERATOR_PROVIDERS[name].some(supported => supported === kind),
        );
        const param = (key: string): string => {
          const value = generator.params[key];
          return value === undefined ? '' : String(value);
        };
        return (
          <div
            key={kind}
            className="flex flex-col gap-3 rounded-lg border border-line bg-raised p-4">
            <p className="text-[13.5px] font-medium">{t(`content:generatorKind.${kind}`)}</p>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3">
              <Field label={t('content:editor.generatorProvider')}>
                <Select
                  value={generator.provider}
                  onChange={event => set({ provider: event.target.value })}>
                  <option value="">{t('content:editor.generatorOff')}</option>
                  {providers.map(name => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('content:editor.generatorModel')}>
                <Input
                  className="font-mono text-[12.5px]"
                  value={generator.model}
                  disabled={!generator.provider}
                  onChange={event => set({ model: event.target.value })}
                />
              </Field>
              <Field label={t('content:editor.priceCall')}>
                <Input
                  type="number"
                  step="0.01"
                  value={param('priceUsd')}
                  disabled={!generator.provider}
                  onChange={event =>
                    set({
                      params: { ...generator.params, priceUsd: numberValue(event.target.value) },
                    })
                  }
                />
              </Field>
              <Field label={t('content:editor.priceSecond')}>
                <Input
                  type="number"
                  step="0.01"
                  value={param('pricePerSecondUsd')}
                  disabled={!generator.provider}
                  onChange={event =>
                    set({
                      params: {
                        ...generator.params,
                        pricePerSecondUsd: numberValue(event.target.value),
                      },
                    })
                  }
                />
              </Field>
            </div>
            {generator.provider === 'fal' ? (
              <p className="text-[12px] text-text-3">{t('content:editor.generatorModelHint')}</p>
            ) : null}
            {generator.provider ? (
              <p
                className={`text-[12px] ${secrets.includes(generator.provider) ? 'text-ok' : 'text-warn'}`}>
                {secrets.includes(generator.provider)
                  ? t('content:editor.keySet')
                  : t('content:editor.keyMissing')}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

// Критерии и планка оценки кадров
export function QualityEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const content = config.content;
  if (!content) return null;
  const update = contentPatch(patch);
  return (
    <div className="flex flex-col gap-4">
      <Field label={t('content:editor.criteria')} hint={t('content:editor.criteriaHint')}>
        <Textarea
          rows={5}
          value={content.quality.criteria.join('\n')}
          onChange={event =>
            update(current => ({
              ...current,
              quality: { ...current.quality, criteria: lines(event.target.value) },
            }))
          }
        />
      </Field>
      <Field label={t('content:editor.minScore')}>
        <Input
          type="number"
          step="0.5"
          className="max-w-[140px]"
          value={content.quality.minScore}
          onChange={event =>
            update(current => ({
              ...current,
              quality: { ...current.quality, minScore: numberValue(event.target.value) },
            }))
          }
        />
      </Field>
    </div>
  );
}

// Режим публикации и каналы: площадка, аккаунт, видимость, расписание, хэштеги
export function PublishEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const id = useId();
  const content = config.content;
  if (!content) return null;
  const update = contentPatch(patch);
  const { channels } = content.publish;
  const setChannel = (index: number, change: Partial<PublishChannel>): void =>
    update(current => ({
      ...current,
      publish: {
        ...current.publish,
        channels: current.publish.channels.map((entry, i) =>
          i === index ? { ...entry, ...change } : entry,
        ),
      },
    }));
  return (
    <div className="flex flex-col gap-5">
      <ChoiceCards
        label={t('content:editor.publishMode')}
        value={content.publish.mode}
        onChange={mode =>
          update(current => ({ ...current, publish: { ...current.publish, mode } }))
        }
        options={PUBLISH_MODES.map(mode => ({
          value: mode,
          title: t(`content:editor.mode.${mode}`),
          about: t(`content:editor.mode.${mode}About`),
        }))}
      />
      <p className="text-[12.5px] text-text-3">{t('content:editor.aiLabel')}</p>
      {channels.map((channel, index) => (
        <div
          key={index}
          className="flex flex-col gap-3 rounded-lg border border-line bg-raised p-4">
          <div className="flex items-start gap-3">
            <div className="grid flex-1 grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
              <Field label={t('content:editor.channelName')}>
                <Input
                  value={channel.name}
                  onChange={event => setChannel(index, { name: event.target.value })}
                />
              </Field>
              <Field label={t('content:editor.channelPlatform')}>
                <Select
                  value={channel.platform}
                  onChange={event => {
                    const platform = PUBLISH_PLATFORMS.find(value => value === event.target.value);
                    if (platform) setChannel(index, { platform });
                  }}>
                  {PUBLISH_PLATFORMS.map(platform => (
                    <option key={platform} value={platform}>
                      {t(`content:platform.${platform}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label={t('content:editor.channelAccount')}
                hint={t('content:editor.channelAccountHint')}>
                <Input
                  value={channel.account}
                  onChange={event => setChannel(index, { account: event.target.value })}
                />
              </Field>
              <Field label={t('content:editor.channelPrivacy')}>
                <Select
                  value={channel.privacy}
                  onChange={event => {
                    const privacy = PUBLISH_PRIVACY.find(value => value === event.target.value);
                    if (privacy) setChannel(index, { privacy });
                  }}>
                  {PUBLISH_PRIVACY.map(privacy => (
                    <option key={privacy} value={privacy}>
                      {t(`content:editor.privacy.${privacy}`)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <IconButton
              icon={Trash2}
              label={t('content:editor.channelRemove', { name: channel.name })}
              className="hover:text-fail"
              onClick={() =>
                update(current => ({
                  ...current,
                  publish: {
                    ...current.publish,
                    channels: current.publish.channels.filter((_, i) => i !== index),
                  },
                }))
              }
            />
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
            <Field label={t('content:editor.channelTimes')} htmlFor={`${id}-times-${index}`}>
              <ChipsInput
                id={`${id}-times-${index}`}
                value={channel.times}
                pattern={/^\d{2}:\d{2}$/}
                placeholder="10:00"
                removeLabel={item => t('content:editor.remove', { item })}
                onChange={times => setChannel(index, { times })}
              />
            </Field>
            <Field label={t('content:editor.channelTags')} htmlFor={`${id}-tags-${index}`}>
              <ChipsInput
                id={`${id}-tags-${index}`}
                value={channel.hashtags}
                pattern={/^#?[\p{L}\p{N}_]{1,60}$/u}
                placeholder="#shorts"
                removeLabel={item => t('content:editor.remove', { item })}
                onChange={hashtags => setChannel(index, { hashtags })}
              />
            </Field>
          </div>
          {channel.platform === 'tiktok' ? (
            <p className="text-[12px] text-warn">{t('content:editor.tiktokAudit')}</p>
          ) : null}
        </div>
      ))}
      <Button
        icon={Plus}
        className="self-start"
        onClick={() =>
          update(current => ({
            ...current,
            publish: {
              ...current.publish,
              channels: [
                ...current.publish.channels,
                {
                  name: `${t('content:editor.newChannel')}-${current.publish.channels.length + 1}`,
                  platform: 'youtube',
                  account: 'main',
                  times: [],
                  hashtags: [],
                  privacy: 'private',
                },
              ],
            },
          }))
        }>
        {t('content:editor.channelAdd')}
      </Button>
    </div>
  );
}

// Потолок трат на генерацию
export function MediaBudgetEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const content = config.content;
  if (!content) return null;
  const update = contentPatch(patch);
  return (
    <div className="flex flex-col gap-3">
      <div className="grid max-w-[480px] grid-cols-2 gap-3">
        <Field label={t('content:editor.perVideo')}>
          <Input
            type="number"
            step="0.5"
            value={content.costs.maxPerVideoUsd}
            onChange={event =>
              update(current => ({
                ...current,
                costs: { ...current.costs, maxPerVideoUsd: numberValue(event.target.value) },
              }))
            }
          />
        </Field>
        <Field label={t('content:editor.perDay')}>
          <Input
            type="number"
            step="0.5"
            value={content.costs.maxPerDayUsd}
            onChange={event =>
              update(current => ({
                ...current,
                costs: { ...current.costs, maxPerDayUsd: numberValue(event.target.value) },
              }))
            }
          />
        </Field>
      </div>
      <p className="text-[12.5px] text-text-3">{t('content:editor.budgetHint')}</p>
    </div>
  );
}
