import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Clapperboard } from 'lucide-react';
import { useState } from 'react';

import { PUBLISH_PLATFORMS } from '@shared/content';
import { GENERATOR_PROVIDER_NAMES } from '@shared/media';

import { call, errorText } from '../lib/api';
import { t } from '../lib/i18n';
import { keys, useSettings } from '../lib/queries';

import { Button, Field, Input, Textarea } from './ui';

// Ключи провайдеров генерации и доступы аккаунтов площадок. Секрет уходит в главный процесс и шифруется;
// окно видит только, какие секреты заданы
export function VideoSecretsSection() {
  const client = useQueryClient();
  const saved = useSettings().data?.secretsSet ?? [];
  const [keysDraft, setKeysDraft] = useState<Record<string, string>>({});
  const [account, setAccount] = useState('');
  const [access, setAccess] = useState('');
  const save = useMutation({
    mutationFn: (input: { name: string; value: string | null }) => call('app.setSecret', input),
    onSuccess: async (_settings, input) => {
      setKeysDraft(current => ({ ...current, [input.name]: '' }));
      if (input.name === account) {
        setAccount('');
        setAccess('');
      }
      await client.invalidateQueries({ queryKey: keys.settings });
    },
  });
  const accounts = saved.filter(name => name.includes(':'));
  return (
    <section
      className="flex flex-col gap-5 rounded-lg border border-line bg-raised p-5"
      aria-labelledby="video-secrets-title">
      <div className="flex items-start gap-3">
        <Clapperboard className="mt-0.5 size-5 text-ink" aria-hidden />
        <div>
          <h2 id="video-secrets-title" className="text-[15px] font-semibold">
            {t('content:secrets.title')}
          </h2>
          <p className="mt-0.5 max-w-[64ch] text-[13px] leading-relaxed text-text-2">
            {t('content:secrets.about')}
          </p>
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <h3 className="text-[13.5px] font-medium">{t('content:secrets.providers')}</h3>
        {GENERATOR_PROVIDER_NAMES.map(provider => {
          const set = saved.includes(provider);
          return (
            <Field
              key={provider}
              label={t('content:secrets.keyLabel', { provider })}
              htmlFor={`secret-${provider}`}
              hint={set ? t('content:secrets.saved') : t('content:secrets.notSet')}>
              <div className="flex gap-2">
                <Input
                  id={`secret-${provider}`}
                  type="password"
                  autoComplete="off"
                  className="font-mono text-[12.5px]"
                  value={keysDraft[provider] ?? ''}
                  onChange={event =>
                    setKeysDraft(current => ({ ...current, [provider]: event.target.value }))
                  }
                />
                <Button
                  variant="primary"
                  disabled={!(keysDraft[provider] ?? '').trim()}
                  busy={save.isPending && save.variables.name === provider}
                  onClick={() => save.mutate({ name: provider, value: keysDraft[provider] ?? '' })}>
                  {t('content:secrets.save')}
                </Button>
                {set ? (
                  <Button
                    variant="ghost"
                    onClick={() => save.mutate({ name: provider, value: null })}>
                    {t('content:secrets.remove')}
                  </Button>
                ) : null}
              </div>
            </Field>
          );
        })}
      </div>
      <div className="flex flex-col gap-3">
        <h3 className="text-[13.5px] font-medium">{t('content:secrets.accounts')}</h3>
        {accounts.length > 0 ? (
          <ul className="flex flex-col gap-1.5">
            {accounts.map(name => (
              <li key={name} className="flex items-center gap-3 text-[13px]">
                <span className="font-mono">{name}</span>
                <Button variant="ghost" onClick={() => save.mutate({ name, value: null })}>
                  {t('content:secrets.remove')}
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
        <Field
          label={t('content:secrets.accountName')}
          htmlFor="secret-account"
          hint={t('content:secrets.accountHint')}>
          <Input
            id="secret-account"
            className="max-w-[320px] font-mono text-[12.5px]"
            placeholder="youtube:main"
            value={account}
            onChange={event => setAccount(event.target.value.trim())}
          />
        </Field>
        <Field label={t('content:secrets.accountJson')} htmlFor="secret-access">
          <Textarea
            id="secret-access"
            rows={3}
            className="font-mono text-[12.5px]"
            value={access}
            onChange={event => setAccess(event.target.value)}
          />
        </Field>
        <ul className="flex flex-col gap-1 text-[12px] text-text-3">
          {PUBLISH_PLATFORMS.map(platform => (
            <li key={platform}>{t(`content:secrets.accountHelp.${platform}`)}</li>
          ))}
        </ul>
        <Button
          className="self-start"
          disabled={!account.includes(':') || !access.trim()}
          busy={save.isPending && save.variables.name === account}
          onClick={() => save.mutate({ name: account, value: access })}>
          {t('content:secrets.addAccount')}
        </Button>
        {save.error ? <p className="text-[12.5px] text-fail">{errorText(save.error)}</p> : null}
      </div>
    </section>
  );
}
