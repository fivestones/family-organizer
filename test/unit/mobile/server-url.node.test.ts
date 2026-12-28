import { beforeEach, describe, expect, it, vi } from 'vitest';

const asyncStorageState = new Map<string, string>();
const getDeviceSessionToken = vi.fn();

vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        async getItem(key: string) {
            return asyncStorageState.has(key) ? asyncStorageState.get(key)! : null;
        },
        async setItem(key: string, value: string) {
            asyncStorageState.set(key, value);
        },
        async multiRemove(keys: string[]) {
            keys.forEach((key) => asyncStorageState.delete(key));
        },
    },
}));

vi.mock('expo-constants', () => ({
    default: {
        expoConfig: {
            extra: {},
        },
    },
}));

vi.mock('../../../mobile/src/lib/device-session-store.js', () => ({
    getDeviceSessionToken,
}));

describe('mobile server-url cache helpers', () => {
    beforeEach(() => {
        asyncStorageState.clear();
        getDeviceSessionToken.mockReset();
        getDeviceSessionToken.mockResolvedValue('device-token');
        vi.resetModules();
        vi.stubGlobal('__DEV__', true);
    });

    it('keeps no answer that is not the server’s, and forgets what the old app kept', async () => {
        asyncStorageState.set('familyOrganizer.serverUrl', 'https://family.test');
        asyncStorageState.set('familyOrganizer.serverConfig', JSON.stringify({ instantAppId: 'from-the-old-app' }));
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ hello: 'from a hotel’s sign-in page' }) })));
        const server = await import('../../../mobile/src/lib/server-url.js');
        await server.preloadServerUrl();
        expect(await server.preloadServerConfig()).toBeNull();
        expect(await server.refreshServerConfig()).toBeNull();
    });

    it('starts offline on what the server last said', async () => {
        const config = { installationId: 'household', dataGeneration: 1, powersyncUrl: '/powersync' };
        const request = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => config }).mockRejectedValue(new Error('offline'));
        vi.stubGlobal('fetch', request);
        const server = await import('../../../mobile/src/lib/server-url.js');
        await server.setServerUrl('family.test/');
        expect(await server.refreshServerConfig()).toEqual(config);
        expect(request).toHaveBeenCalledExactlyOnceWith('https://family.test/api/client-config', expect.objectContaining({
            headers: { Authorization: 'Bearer device-token' },
        }));
        vi.resetModules();
        const restored = await import('../../../mobile/src/lib/server-url.js');
        await restored.preloadServerUrl();
        expect(await restored.preloadServerConfig()).toEqual(config);
        expect(await restored.refreshServerConfig()).toEqual(config);
        await restored.setServerUrl('another.test');
        expect(await restored.refreshServerConfig()).toBeNull();
    });

    it('ignores a delayed response from the previous family server', async () => {
        let reply!: (response: Response) => void;
        const response = new Promise<Response>(resolve => { reply = resolve; });
        const request = vi.fn(() => response);
        vi.stubGlobal('fetch', request);
        const server = await import('../../../mobile/src/lib/server-url.js');
        await server.setServerUrl('first.test');
        const refresh = server.refreshServerConfig();
        await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
        await server.setServerUrl('second.test');
        reply(Response.json({ installationId: 'old', dataGeneration: 1, powersyncUrl: '/powersync' }));
        expect(await refresh).toBeNull();
        expect(await server.preloadServerConfig()).toBeNull();
    });
});
