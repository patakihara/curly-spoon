import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import { layers } from './scripts/lint/layers.mjs';
import { HAND_UI_ALLOWED, noHandUi } from './scripts/lint/no-hand-ui.mjs';

export default tseslint.config(
  {
    // ESLint's flat config ignores only node_modules and .git by default. The whole-repo
    // pre-push hook lints `.`, so anything vendored, generated or checked out elsewhere must be
    // listed here or it gets linted.
    ignores: [
      '**/dist/**',
      '**/build/**',
      '**/coverage/**',
      '**/node_modules/**',
      'android/**',
      'design/sonora/**',
      '.claude/worktrees/**',
      '**/generated/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
    },
  },
  {
    files: ['**/scripts/**/*.{js,mjs,cjs,ts}'],
    languageOptions: {
      globals: {
        AbortSignal: 'readonly',
        Buffer: 'readonly',
        console: 'readonly',
        fetch: 'readonly',
        process: 'readonly',
        Response: 'readonly',
        URL: 'readonly',
        URLSearchParams: 'readonly',
        __dirname: 'readonly',
        __filename: 'readonly',
      },
    },
    rules: {
      'no-console': 'off',
    },
  },
  {
    // The web app composes generated pages and Sonora components; see scripts/lint/no-hand-ui.mjs.
    files: ['web/src/**/*.{ts,tsx}'],
    ignores: ['web/src/generated/**', ...HAND_UI_ALLOWED],
    plugins: { auralis: { rules: { 'no-hand-ui': noHandUi } } },
    rules: { 'auralis/no-hand-ui': 'error' },
  },
  {
    // Each server folder imports only from the layers below it; see scripts/lint/layers.mjs.
    files: ['server/src/**/*.ts'],
    ignores: ['**/*.test.ts'],
    plugins: { server: { rules: { layers } } },
    rules: { 'server/layers': 'error' },
  },
  prettier,
);
