import { Like } from 'typeorm';
import type { DataSource, Repository } from 'typeorm';

import type { AppSettings } from '@shared/api';

import type { SecretBox } from '../../../platform/desktop/secret-box';
import { DomainError } from '../../../shared/domain-error';
import { t } from '../../../shared/i18n';
import {
  appSettingsSchema,
  DEFAULT_APP_SETTINGS,
  restoreAppSettings,
  withDerived,
} from '../domain/app-settings';
import type { StoredAppSettings } from '../domain/app-settings';

import { SettingOrmEntity } from './setting-orm.entity';

const APP_KEY = 'app';
const TELEGRAM_TOKEN_KEY = 'secret:telegram-token';
// Ключи генераторов и доступы площадок: secret:provider:<имя>, имя — провайдер или площадка:аккаунт
const PROVIDER_PREFIX = 'secret:provider:';

// Настройки читаются на каждом шаге цикла (путь к CLI, уведомления), поэтому держатся в памяти после загрузки
export class SettingsRepository {
  private readonly repository: Repository<SettingOrmEntity>;
  private current: StoredAppSettings = DEFAULT_APP_SETTINGS;
  private sealedToken: string | null = null;
  private readonly sealedSecrets = new Map<string, string>();

  public constructor(
    dataSource: DataSource,
    private readonly secrets: SecretBox,
    // Языки системы по предпочтению: из них раскрывается выбор языка system
    private readonly systemLocales: () => readonly string[],
  ) {
    this.repository = dataSource.getRepository(SettingOrmEntity);
  }

  public async load(): Promise<void> {
    const [row, token] = await Promise.all([
      this.repository.findOneBy({ key: APP_KEY }),
      this.repository.findOneBy({ key: TELEGRAM_TOKEN_KEY }),
    ]);
    this.current = row ? restoreAppSettings(parseJson(row.value)) : DEFAULT_APP_SETTINGS;
    this.sealedToken = token?.value ?? null;
    const secrets = await this.repository.findBy({ key: Like(`${PROVIDER_PREFIX}%`) });
    for (const row of secrets)
      this.sealedSecrets.set(row.key.slice(PROVIDER_PREFIX.length), row.value);
  }

  public get(): AppSettings {
    return withDerived(
      this.current,
      this.sealedToken !== null,
      [...this.sealedSecrets.keys()].sort(),
      this.systemLocales(),
    );
  }

  // Привязанный чат Telegram меняют только привязка кодом и отвязка: сохранение формы настроек его не трогает,
  // иначе окно, открытое до привязки, затёрло бы чат своим старым черновиком
  public async save(input: unknown): Promise<AppSettings> {
    const parsed = appSettingsSchema.parse(input);
    return this.write({
      ...parsed,
      telegram: { ...parsed.telegram, chatId: this.current.telegram.chatId },
    });
  }

  public async setTelegramChat(chatId: string | null): Promise<AppSettings> {
    return this.write({ ...this.current, telegram: { ...this.current.telegram, chatId } });
  }

  private async write(settings: StoredAppSettings): Promise<AppSettings> {
    await this.repository.save({ key: APP_KEY, value: JSON.stringify(settings) });
    this.current = settings;
    return this.get();
  }

  public async setTelegramToken(token: string | null): Promise<AppSettings> {
    if (token === null) {
      await this.repository.delete({ key: TELEGRAM_TOKEN_KEY });
      this.sealedToken = null;
      return this.get();
    }
    if (!this.secrets.available()) {
      throw new DomainError('secrets-unavailable', t('errors:secretsUnavailable'));
    }
    const sealed = this.secrets.seal(token.trim());
    await this.repository.save({ key: TELEGRAM_TOKEN_KEY, value: sealed });
    this.sealedToken = sealed;
    return this.get();
  }

  // Секрет провайдера генерации или аккаунта площадки; null удаляет его
  public async setSecret(name: string, value: string | null): Promise<AppSettings> {
    const key = `${PROVIDER_PREFIX}${name}`;
    if (value === null) {
      await this.repository.delete({ key });
      this.sealedSecrets.delete(name);
      return this.get();
    }
    if (!this.secrets.available()) {
      throw new DomainError('secrets-unavailable', t('errors:secretsUnavailable'));
    }
    const sealed = this.secrets.seal(value.trim());
    await this.repository.save({ key, value: sealed });
    this.sealedSecrets.set(name, sealed);
    return this.get();
  }

  public secret(name: string): string | null {
    const sealed = this.sealedSecrets.get(name);
    return sealed ? this.secrets.open(sealed) : null;
  }

  // Служебные значения приложения (например, день последней сводки) рядом с настройками
  public async getValue(key: string): Promise<string | null> {
    return (await this.repository.findOneBy({ key: `state:${key}` }))?.value ?? null;
  }

  public async setValue(key: string, value: string): Promise<void> {
    await this.repository.save({ key: `state:${key}`, value });
  }

  public telegramToken(): string | null {
    return this.sealedToken ? this.secrets.open(this.sealedToken) : null;
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
