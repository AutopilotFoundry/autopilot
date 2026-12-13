import type { BrowserWindow } from 'electron';
import { writeFile } from 'node:fs/promises';

// Снимки окна для проверки вёрстки при разработке. Включаются переменными окружения, в сборке не работают:
// AUTOPILOT_CAPTURE="файл.png#маршрут[#ШxВ][#light|dark];…", AUTOPILOT_CAPTURE_DELAY — пауза перед первым снимком в мс
export function scheduleDevCaptures(
  getWindow: () => BrowserWindow | null,
  packaged: boolean,
): void {
  const spec = process.env.AUTOPILOT_CAPTURE;
  if (!spec || packaged) return;
  const shots = spec.split(';').map(entry => {
    const [file = '', route = '/', size = '1360x880', theme = ''] = entry.split('#');
    const [width = 1360, height = 880] = size.split('x').map(Number);
    return { file, route, width, height, theme };
  });
  void (async () => {
    await delay(Number(process.env.AUTOPILOT_CAPTURE_DELAY ?? 2500));
    for (const shot of shots) {
      const window = getWindow();
      if (!window) return;
      window.webContents.setBackgroundThrottling(false);
      window.setContentSize(shot.width, shot.height);
      await window.webContents.executeJavaScript(
        `${shot.theme ? `document.documentElement.dataset.theme = ${JSON.stringify(shot.theme)}; ` : ''}history.pushState(null, '', ${JSON.stringify(`#${shot.route}`)}); dispatchEvent(new PopStateEvent('popstate'))`,
      );
      await delay(1800);
      // Окно в фоне Chromium перерисовывает лениво: без перерисовки снимок покажет прошлый экран
      window.webContents.invalidate();
      await delay(400);
      await writeFile(shot.file, (await window.webContents.capturePage()).toPNG());
    }
  })().catch((error: unknown) => console.error('[capture]', error));
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
