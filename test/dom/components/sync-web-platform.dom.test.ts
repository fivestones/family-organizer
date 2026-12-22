// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createWebPlatform } from '@/lib/powersync/web-platform';

vi.mock('@powersync/web', () => ({ WASQLiteVFS: {}, SyncStreamConnectionMethod: {} }));

afterEach(() => window.localStorage.clear());

it('hears from another tab when that tab’s change can be read, and only of what this app keeps', async () => {
    const { platform, onOtherTabChanged } = await createWebPlatform();
    await platform.storage.set('sessions', 'Fay');
    const read: Array<string | null> = [];
    const stop = onOtherTabChanged(() => read.push(window.localStorage.getItem('sessions')));

    // What the browser does here once another tab has written: the new value, and then the event.
    const fromAnotherTab = (key: string, value: string) => {
        window.localStorage.setItem(key, value);
        window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }));
    };
    fromAnotherTab('sessions', 'nobody');
    fromAnotherTab('last-touched', '1');
    expect(read).toEqual(['nobody']);

    stop();
    fromAnotherTab('sessions', 'Eli');
    expect(read).toEqual(['nobody']);
});
