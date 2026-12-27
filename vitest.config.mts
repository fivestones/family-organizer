import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';
import { transformWithOxc, type Plugin } from 'vite';
import { transformAsync } from '@babel/core';
import { createRequire } from 'node:module';

/**
 * What the phone's build does to code for gestures and animations, which changes what it means: a variable set in one
 * part of a gesture is not seen by the next. A test of code that has not been through it can pass where a phone fails.
 */
const worklets = createRequire(import.meta.url).resolve('react-native-worklets/plugin');
const asOnThePhone = (code: string, id: string) =>
    /from 'react-native-(?:gesture-handler|reanimated)'/.test(code)
        ? transformAsync(code, { filename: id, babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] }, plugins: [worklets] }).then((built) => built?.code ?? code)
        : code;

/** The phone's screens are JSX in `.js` files, which Metro takes and Vite does not. */
const phoneJsx: Plugin = {
    name: 'phone-jsx',
    enforce: 'pre',
    transform: async (code, id) => (/\/mobile\/(?:app|src)\/.*\.js$/.test(id) ? transformWithOxc(await asOnThePhone(code, id), id, { lang: 'jsx' }) : null),
};

export default defineConfig({
    plugins: [phoneJsx, tsconfigPaths()],
    // The phone has a React of its own. A test draws its screens with the one the data layer's hooks use here.
    resolve: { dedupe: ['react', 'react-dom'] },
    test: {
        // The suite now runs hundreds of database tests beside the browser ones, and with every core busy a
        // component test that takes a second alone has crossed the usual five and failed for no other reason.
        testTimeout: 20_000,
        globals: true,
        environment: 'node',
        setupFiles: ['./test/setup/vitest.setup.ts'],
        include: ['test/**/*.test.{ts,tsx}'],
        exclude: ['node_modules/**', '.next/**', 'e2e/**'],
        restoreMocks: true,
        clearMocks: true,
        mockReset: true,
        coverage: {
            provider: 'v8',
            reporter: ['text', 'html', 'lcov'],
            reportsDirectory: './coverage',
            include: ['app/**/*.{ts,tsx}', 'components/**/*.{ts,tsx}', 'lib/**/*.{ts,tsx}', 'proxy.ts', 'instant.perms.ts'],
            exclude: ['**/*.d.ts', '**/*.test.*', 'components/ui/**'],
        },
    },
});
