import core from '@saintleroyalle/core/eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

// База — @saintleroyalle/core (проверки по типам и prettier). Поверх неё — строгость проекта:
// strict typescript-eslint, хуки React, запрет приведений типов и unused как ошибка
export default tseslint.config(
  { ignores: ['out/**', 'dist/**', 'node_modules/**'] },
  ...core,
  ...tseslint.configs.strict,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      // Мапперы — классы со статическими методами, как в Royalis
      '@typescript-eslint/no-extraneous-class': ['error', { allowStaticOnly: true }],
    },
  },
);
