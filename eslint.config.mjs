// @ts-check
import js from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier';
import boundaries from 'eslint-plugin-boundaries';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const tsSourceFiles = ['apps/*/src/**/*.{ts,tsx}', 'packages/*/src/**/*.ts'];

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/build/**', '**/coverage/**', '**/node_modules/**', '.husky/**'],
  },

  js.configs.recommended,

  {
    files: tsSourceFiles,
    extends: [...tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },

  {
    files: ['apps/api/src/**/*.ts', 'packages/shared/src/**/*.ts'],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },

  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks,
      boundaries,
    },
    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
    settings: {
      'import/resolver': {
        typescript: {
          alwaysTryTypes: true,
          project: 'apps/web/tsconfig.json',
        },
      },
      'boundaries/elements': [
        { type: 'app', pattern: 'apps/web/src/app/*' },
        {
          type: 'feature',
          pattern: 'apps/web/src/features/*',
          capture: ['featureName'],
        },
        {
          type: 'shared',
          pattern: ['apps/web/src/components/*', 'apps/web/src/lib/*'],
        },
        { type: 'locale', pattern: 'apps/web/src/locales/*' },
      ],
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          policies: [
            {
              from: { element: { type: 'shared' } },
              allow: { to: { element: { types: ['shared', 'locale'] } } },
              message: 'Shared components/lib must not depend on features or app.',
            },
            {
              from: { element: { type: 'feature' } },
              allow: {
                to: {
                  element: [
                    { type: 'shared' },
                    {
                      type: 'feature',
                      captured: {
                        featureName: '{{ from.element.captured.featureName }}',
                      },
                    },
                  ],
                },
              },
              message:
                'Features must not import directly from other features; share via components/ or lib/.',
            },
            {
              from: { element: { type: 'app' } },
              allow: { to: { element: { types: ['shared', 'feature', 'app'] } } },
            },
          ],
        },
      ],
    },
  },

  {
    files: ['**/*.cjs'],
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.commonjs,
      },
    },
  },

  eslintConfigPrettier,
);
