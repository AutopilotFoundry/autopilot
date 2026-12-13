// Рендер иконок из SVG знака (resources/brand) с настоящей прозрачностью. Работает на любой системе:
// node scripts/render-icons.mjs. Результат коммитится, сборка его только берёт
import { Resvg } from '@resvg/resvg-js';
import { readFileSync, writeFileSync } from 'node:fs';

function render(svgPath, size) {
  const svg = readFileSync(svgPath, 'utf8');
  return new Resvg(svg, { fitTo: { mode: 'width', value: size }, background: 'rgba(0,0,0,0)' })
    .render()
    .asPng();
}

writeFileSync('resources/icon.png', render('resources/brand/autopilot-icon.svg', 1024));
// Цветной значок трея для Windows и Linux
writeFileSync('resources/tray.png', render('resources/brand/autopilot-icon.svg', 32));
// Шаблонный значок строки меню macOS: только форма, цвет подставляет система
writeFileSync('resources/trayTemplate.png', render('resources/brand/tray-template.svg', 18));
writeFileSync('resources/trayTemplate@2x.png', render('resources/brand/tray-template.svg', 36));
console.log('иконки обновлены');
