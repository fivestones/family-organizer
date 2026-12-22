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

    it('returns cached config when refresh fails', async () => {
        asyncStorageState.set(
            'familyOrganizer.serverConfig',
            JSON.stringify({ instantAppId: 'cached-app', instantApiURI: 'https://cached.example/api' }),
        );
        asyncStorageState.set('familyOrganizer.serverUrl', 'https://cached.example');
        vi.stubGlobal('fetch', vi.fn(async () => {
            throw new Error('offline');
        }));

        const module = await import('../../../mobile/src/lib/server-url.js');
        expect(await module.preloadServerConfig()).toEqual({
            instantAppId: 'cached-app',
            instantApiURI: 'https://cached.example/api',
        });
        expect(await module.refreshServerConfig()).toEqual({
            instantAppId: 'cached-app',
            instantApiURI: 'https://cached.example/api',
        });
    });

    it('updates cached config after a successful network refresh', async () => {
        asyncStorageState.set('familyOrganizer.serverUrl', 'https://fresh.example');
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string) => ({
                ok: true,
                async json() {
                    if (url.endsWith('/api/client-config')) return { backend: 'instant' };
                    return {
                        instantAppId: 'fresh-app',
                        instantApiURI: 'https://fresh.example/api',
                    };
                },
            })),
        );

        const module = await import('../../../mobile/src/lib/server-url.js');
        expect(await module.refreshServerConfig()).toEqual({
            instantAppId: 'fresh-app',
            instantApiURI: 'https://fresh.example/api',
        });
        expect(asyncStorageState.get('familyOrganizer.serverConfig')).toBe(
            JSON.stringify({
                instantAppId: 'fresh-app',
                instantApiURI: 'https://fresh.example/api',
            }),
        );
    });

    it('starts offline on the selected PowerSync installation without asking for Instant credentials', async () => {
        const config = { backend: 'powersync', installationId: 'household', dataGeneration: 1, powersyncUrl: '/powersync' };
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
        expect(await restored.fetchServerConfig()).toEqual(config);
        await restored.setServerUrl('another.test');
        expect(await restored.fetchServerConfig()).toBeNull();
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
        reply(Response.json({ backend: 'powersync', installationId: 'old', dataGeneration: 1, powersyncUrl: '/powersync' }));
        expect(await refresh).toBeNull();
        expect(await server.preloadServerConfig()).toBeNull();
    });
});
