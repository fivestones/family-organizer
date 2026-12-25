import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as data from '@family-organizer/data';
import { getRoutes } from 'expo-router/build/getRoutesCore';
import { OLD_ROUTES } from '../../mobile/src/powersync/old-routes';

// The phone holds two apps until the family moves: the pages under `mobile/app/sync` on PowerSync, and every other page
// on InstantDB. A device has one app's pages or the other's.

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

describe('the phone screens on PowerSync', () => {
    it('leave out every page of the app on InstantDB, and only those', () => {
        expect(rootRoutes().filter((route) => route !== 'sync').sort()).toEqual([...OLD_ROUTES].sort());
        expect(rootRoutes()).toContain('sync');
    });

    // They are JavaScript, so nothing else would notice a name the data layer does not have until the screen is opened.
    it('take only names from the data layer that it has', () => {
        const files = [...filesUnder('src/powersync'), ...filesUnder('app/sync')];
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
