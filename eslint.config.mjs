import js from '@eslint/js';
import eslintPluginAstro from 'eslint-plugin-astro';
import tsParser from '@typescript-eslint/parser';
import css from '@eslint/css';
import { includeIgnoreFile } from 'eslint/config';
import path from 'node:path';

export default [
  includeIgnoreFile(path.join(import.meta.dirname, '.gitignore')),
  { ...js.configs.recommended, files: ['**/*.{js,mjs,cjs,ts,astro}'] },
  ...eslintPluginAstro.configs.recommended,
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: Object.fromEntries(
        ['AbortSignal', 'Blob', 'FormData', 'Response', 'URL', 'console', 'fetch', 'process'].map(
          (name) => [name, 'readonly']
        )
      ),
    },
  },
  {
    files: ['**/*.astro'],
    languageOptions: {
      parserOptions: {
        parser: tsParser,
      },
    },
  },
  {
    files: ['**/*.css'],
    language: 'css/css',
    plugins: { css },
    rules: {
      'css/no-empty-blocks': 'error',
      'css/no-duplicate-imports': 'error',
      'css/no-invalid-properties': 'error',
    },
  },
];
