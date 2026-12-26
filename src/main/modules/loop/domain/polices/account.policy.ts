import { homedir } from 'node:os';
import { join } from 'node:path';

import type { AgentProvider, AgentSetup } from '@shared/project-config';

// Переменная, которой CLI узнаёт свою папку входа и настроек. У своего CLI такой нет: ему задают переменные сами
const HOME_VARIABLE: Partial<Record<AgentProvider, string>> = {
  claude: 'CLAUDE_CONFIG_DIR',
  codex: 'CODEX_HOME',
  opencode: 'XDG_DATA_HOME',
};

// Окружение аккаунта; «~» в начале пути — домашняя папка: оболочка здесь не участвует и его не раскроет
export function accountEnv({ provider, account }: AgentSetup): Record<string, string> {
  if (!account) return {};
  const variable = HOME_VARIABLE[provider];
  const home = account.home.trim().replace(/^~(?=$|[\\/])/, homedir());
  return {
    ...(variable && home ? { [variable]: join(home) } : {}),
    ...account.env,
  };
}

// Имя агента в журнале: с аккаунтом, когда он задан
export function accountLabel(label: string, { account }: AgentSetup): string {
  const name = account?.name.trim();
  return name ? `${label} (${name})` : label;
}
