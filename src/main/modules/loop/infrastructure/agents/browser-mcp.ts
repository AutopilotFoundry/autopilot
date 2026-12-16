// Браузер для агента без своего (Codex): Playwright MCP, который агент запускает сам на время сессии.
// Профиль в памяти: ни входов человека, ни связки ключей macOS. Сессия получает его только под очередью
// к живому приложению, как и Chrome у Claude
export const BROWSER_MCP_NAME = 'browser';
export const BROWSER_MCP_COMMAND = 'npx';
export const BROWSER_MCP_ARGS = ['-y', '@playwright/mcp@0.0.86', '--isolated'];
