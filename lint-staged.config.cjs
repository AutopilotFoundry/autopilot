// Правила @saintleroyalle/core; правило для js/ts расширено на React (tsx) и модули mjs/cjs
const { '**/*.{js,ts}': script, ...core } = require('@saintleroyalle/core/lint-staged');

module.exports = {
  ...core,
  '**/*.{js,mjs,cjs,ts,tsx}': [...script.slice(0, -1), 'eslint --max-warnings 0 --no-warn-ignored'],
  '**/*.{css,md}': ['prettier --write'],
};
