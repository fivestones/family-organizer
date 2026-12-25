import tsPlugin from '@typescript-eslint/eslint-plugin';
import tsParser from '@typescript-eslint/parser';
import reactHooks from 'eslint-plugin-react-hooks';

// `npm run lint`, for the web app, the server and the shared packages. The phone has its own (mobile/eslint.config.js).
// The type check already finds what is wrong with types, so this holds only what it cannot see.
export default [
    { ignores: ['**/node_modules/**', '.next/**', '.claude/**', '.migration/**', '.agents/**', '.pnpm-store/**', 'coverage/**', 'dist/**', 'mobile/**', 'playwright-report/**', 'public/**', 'test-results/**'] },
    {
        files: ['**/*.{ts,tsx,js,mjs}'],
        languageOptions: { parser: tsParser, parserOptions: { ecmaFeatures: { jsx: true } } },
        plugins: {
            '@typescript-eslint': tsPlugin,
            'react-hooks': reactHooks,
            // Two files name this rule in a comment, and nothing else here comes from Next's plugin.
            '@next/next': { rules: { 'no-img-element': { create: () => ({}) } } },
        },
        linterOptions: { reportUnusedDisableDirectives: 'off' },
        rules: {
            'react-hooks/rules-of-hooks': 'error',
            'react-hooks/exhaustive-deps': 'warn',
            '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true }],
        },
    },
    {
        // The old app is frozen until cutover. Both call hooks after an early return; the new checklist is put right.
        files: ['components/TaskSeriesChecklist.tsx', 'components/task-series/TaskDetailsPopover.tsx'],
        rules: { 'react-hooks/rules-of-hooks': 'warn' },
    },
];
