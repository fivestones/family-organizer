import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as data from '@family-organizer/data';
import { getRoutes } from 'expo-router/build/getRoutesCore';

// The phone's pages. A device has the family's, under `mobile/app/(family)`, or the activation page, and never both.

const MOBILE = path.resolve(__dirname, '../../mobile');
const filesUnder = (directory: string) =>
    readdirSync(path.join(MOBILE, directory), { recursive: true, encoding: 'utf8' })
        .filter((file) => file.endsWith('.js'))
        .map((file) => path.join(directory, file));

/** The names expo-router gives the pages at the root, worked out by expo-router itself from the files there are. */
function rootRoutes(): string[] {
    const files = filesUnder('app').map((file) => `./${path.relative('app', file)}`);
    const context = Object.assign(() => ({ default: () => null }), { keys: () => files, resolve: (file: string) => file, id: 'app' });
    const root = getRoutes(context as any, { skipGenerated: true, ignoreRequireErrors: true, getSystemRoute: (route: any) => ({ ...route, loadRoute: () => ({}) }) } as any);
    return root!.children.map((route) => route.route);
}

describe('the phone’s pages', () => {
    // `mobile/app/_layout.js` keeps these three apart by name. Another page beside them would be on every device.
    it('are the family’s, the activation page, and the way to it', () => {
        expect(rootRoutes().sort()).toEqual(['(family)', 'activate', 'index']);
    });

    // They are JavaScript, so nothing else would notice a name the data layer does not have until the screen is opened.
    it('take only names from the data layer that it has', () => {
        const files = [...filesUnder('src/powersync'), ...filesUnder('app/(family)')];
        const taken = files.flatMap((file) => {
            const source = readFileSync(path.join(MOBILE, file), 'utf8');
            return Array.from(source.matchAll(/import\s*\{([^}]*)\}\s*from\s*'(?:\.\.\/)+(?:src\/)?lib\/data'/g)).flatMap(([, names]) =>
                names!.split(',').map((name) => name.trim().split(/\s+as\s+/)[0]!).filter(Boolean).map((name) => ({ file, name }))
            );
        });
        expect(taken.length).toBeGreaterThan(40);
        expect(taken.filter(({ name }) => !(name in data))).toEqual([]);
    });
});
