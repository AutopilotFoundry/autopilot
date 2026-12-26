import { ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { agentChain, agentKey } from '@shared/project-config';
import type {
  AgentAccount,
  AgentAccounts,
  AgentSetup,
  ProjectConfig,
} from '@shared/project-config';

import { t } from '../lib/i18n';

import { Button, IconButton, Input, Textarea } from './ui';

type Patch = (change: (current: ProjectConfig) => ProjectConfig) => void;

const NEW_ACCOUNT: AgentAccount = { name: '', home: '', env: {} };

const envText = (env: Record<string, string>): string =>
  Object.entries(env)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');

function envFrom(text: string): Record<string, string> {
  const entries = text.split('\n').flatMap(line => {
    const at = line.indexOf('=');
    const key = line.slice(0, at).trim();
    return at > 0 && /^[A-Za-z_]\w*$/.test(key) ? [[key, line.slice(at + 1).trim()] as const] : [];
  });
  return Object.fromEntries(entries);
}

// Пока строка набирается, она ещё не «КЛЮЧ=значение»: текст живёт в поле и разбирается при выходе из него
function EnvField({
  env,
  onChange,
}: {
  env: Record<string, string>;
  onChange: (env: Record<string, string>) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Textarea
      rows={2}
      aria-label={t('editors:accounts.env')}
      placeholder={t('editors:accounts.env')}
      className="font-mono text-[12.5px]"
      value={draft ?? envText(env)}
      onChange={event => setDraft(event.target.value)}
      onBlur={() => {
        if (draft !== null) onChange(envFrom(draft));
        setDraft(null);
      }}
    />
  );
}

function ProviderAccounts({
  title,
  setup,
  config,
  patch,
}: {
  title: string;
  setup: AgentSetup;
  config: ProjectConfig;
  patch: Patch;
}) {
  const key = agentKey(setup);
  const own: AgentAccounts = config.agent.accounts.find(item => item.agent === key) ?? {
    agent: key,
    autoSwitch: true,
    list: [],
  };
  const save = (next: AgentAccounts): void =>
    patch(current => ({
      ...current,
      agent: {
        ...current.agent,
        accounts: [
          ...current.agent.accounts.filter(item => item.agent !== key),
          ...(next.list.length > 0 ? [next] : []),
        ],
      },
    }));
  const setList = (list: AgentAccount[]): void => save({ ...own, list });
  const update = (index: number, change: Partial<AgentAccount>): void =>
    setList(own.list.map((item, i) => (i === index ? { ...item, ...change } : item)));
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-line bg-raised p-4">
      <p className="text-[13px] font-medium">{title}</p>
      {own.list.map((account, index) => (
        // Длина в ключе: после удаления черновики полей не переезжают на чужой аккаунт
        <div key={`${own.list.length}-${index}`} className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <Input
              aria-label={t('editors:accounts.name')}
              placeholder={t('editors:accounts.name')}
              className="max-w-[180px]"
              value={account.name}
              onChange={event => update(index, { name: event.target.value })}
            />
            {setup.provider === 'custom' ? null : (
              <Input
                aria-label={t('editors:accounts.home')}
                placeholder={t('editors:accounts.home')}
                className="font-mono text-[12.5px]"
                value={account.home}
                onChange={event => update(index, { home: event.target.value })}
              />
            )}
            {index === 0 ? (
              <span className="ml-auto text-[12.5px] text-text-3">
                {t('editors:accounts.active')}
              </span>
            ) : (
              <IconButton
                icon={ArrowUp}
                label={t('editors:accounts.makeActive')}
                className="ml-auto"
                onClick={() => setList([account, ...own.list.filter((_, i) => i !== index)])}
              />
            )}
            <IconButton
              icon={Trash2}
              label={t('editors:accounts.remove')}
              className="hover:text-fail"
              onClick={() => setList(own.list.filter((_, i) => i !== index))}
            />
          </div>
          <EnvField env={account.env} onChange={env => update(index, { env })} />
        </div>
      ))}
      <div className="flex items-center gap-4">
        <Button
          size="sm"
          variant="ghost"
          icon={Plus}
          onClick={() => setList([...own.list, NEW_ACCOUNT])}>
          {t('editors:accounts.add')}
        </Button>
        {own.list.length > 1 ? (
          <label className="flex items-center gap-2 text-[13px] text-text-2">
            <input
              type="checkbox"
              checked={own.autoSwitch}
              onChange={event => save({ ...own, autoSwitch: event.target.checked })}
            />
            {t('editors:accounts.autoSwitch')}
          </label>
        ) : null}
      </div>
    </div>
  );
}

// Подписки каждого агента очереди настраиваются отдельно
export function AccountsEditor({
  config,
  patch,
  title,
}: {
  config: ProjectConfig;
  patch: Patch;
  title: (setup: AgentSetup) => string;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-[13.5px] font-medium">{t('editors:accounts.title')}</p>
        <p className="text-[12.5px] text-text-3">{t('editors:accounts.about')}</p>
      </div>
      {agentChain(config).map(setup => (
        <ProviderAccounts
          key={agentKey(setup)}
          title={title(setup)}
          setup={setup}
          config={config}
          patch={patch}
        />
      ))}
    </div>
  );
}
