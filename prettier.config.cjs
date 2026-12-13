// Общий стиль из @saintleroyalle/core; алиасы проекта (@shared, @/) встают перед относительными импортами
const core = require('@saintleroyalle/core/prettier');

module.exports = {
  ...core,
  importOrder: [
    '<THIRD_PARTY_MODULES>',
    '^@shared/(.*)$',
    '^@/(.*)$',
    '^\\.\\./(.*)$',
    '^\\./(.*)$',
  ],
  // Интерфейс на React: без jsx плагин сортировки импортов не разбирает .tsx
  importOrderParserPlugins: [...core.importOrderParserPlugins, 'jsx'],
};
