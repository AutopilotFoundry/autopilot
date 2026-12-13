// Правила @saintleroyalle/core, расширенные на React (tsx) и модули mjs
const core = require('@saintleroyalle/core/lint-staged');

module.exports = {
  ...core,
  '**/*.{js,mjs,cjs,ts,tsx}': ['prettier --write', 'eslint --max-warnings 0 --no-warn-ignored'],
  '**/*.{css,md}': ['prettier --write'],
};
