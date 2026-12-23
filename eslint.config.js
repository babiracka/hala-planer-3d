// Rules that catch real bugs only: no style or formatting rules.
// Type-aware rules are left out, so lint stays fast and `tsc` covers the types.
import js from '@eslint/js';
import eslintReact from '@eslint-react/eslint-plugin';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Off in tsconfig too; kept as a warning to spot forgotten code.
const unusedVars = [
  'warn',
  { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true },
];

export default defineConfig(
  globalIgnores(['**/dist/', 'public/', '.claude/']),
  {
    files: ['**/*.{ts,tsx,js,mjs}'],
    extends: [js.configs.recommended],
    rules: {
      'no-unused-vars': unusedVars,
      // Hits are harmless initial values or deliberate nulling to free memory.
      'no-useless-assignment': 'off',
      // Control characters are matched on purpose when cleaning names and chat text.
      'no-control-regex': 'off',
      'preserve-caught-error': 'warn',
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommended],
    rules: {
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': unusedVars,
      // Style, not bugs.
      'prefer-const': 'off',
      'no-var': 'off',
      'prefer-rest-params': 'off',
      'prefer-spread': 'off',
      '@typescript-eslint/no-array-constructor': 'off',
      '@typescript-eslint/prefer-as-const': 'off',
      '@typescript-eslint/prefer-namespace-keyword': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    // Not the `recommended` presets: their React Compiler rules (mutation, refs,
    // purity) flag react-three-fiber code, which mutates objects in useFrame on purpose.
    plugins: { 'react-hooks': reactHooks, '@eslint-react': eslintReact },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      '@eslint-react/no-missing-key': 'error',
      '@eslint-react/no-duplicate-key': 'error',
      '@eslint-react/no-nested-component-definitions': 'error',
    },
  },
  {
    // Node scripts; some also pass functions that run inside a browser page.
    files: ['scripts/**/*.{ts,mjs}', 'server/**/*.{ts,mjs}', '*.{js,ts}'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
);
