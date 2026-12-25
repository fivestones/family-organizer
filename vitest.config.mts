import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';
import { transformWithOxc, type Plugin } from 'vite';

/** The phone's screens are JSX in `.js` files, which Metro takes and Vite does not. */
const phoneJsx: Plugin = {
    name: 'phone-jsx',
    enforce: 'pre',
    transform: (code, id) => (/\/mobile\/(?:app|src)\/.*\.js$/.test(id) ? transformWithOxc(code, id, { lang: 'jsx' }) : null),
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
            include: ['app/**/*.{ts,tsx}', 'components/**/*.{ts,tsx}', 'lib/**/*.{ts,tsx}', 'middleware.ts', 'instant.perms.ts'],
            exclude: ['**/*.d.ts', '**/*.test.*', 'components/ui/**'],
        },
    },
});
