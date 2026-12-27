import AsyncStorage from '@react-native-async-storage/async-storage';
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { PowerSyncDatabase } from '@powersync/react-native';
import { AppSchema } from '../../../packages/data/src/powersync/schema';
import { SESSION_TOKEN_HEADER, type DevicePlatform } from '../../../packages/data/src/session/platform';
import { getServerUrl } from '../lib/server-url';

const ANSWER_WAIT_MS = 10_000;

export function syncEndpoint(server: string, endpoint: string) {
  const url = endpoint.startsWith('/') ? server + endpoint : endpoint;
  if (!/^https?:\/\//i.test(url)) throw new Error('Invalid sync address.');
  return url.replace(/\/+$/, '');
}

// Only the opaque installation key goes into AsyncStorage. It is lost on uninstall, even
// when iOS keeps Keychain items. Different servers must never share sessions or files.
export async function nativePlatform(server: string, readDeviceToken: () => Promise<string | null>): Promise<DevicePlatform> {
  const hash = await digestStringAsync(CryptoDigestAlgorithm.SHA256, server);
  const key = 'familyOrganizer.sync.' + hash;
  let namespace = await AsyncStorage.getItem(key);
  if (!namespace) {
    namespace = randomUUID();
    await AsyncStorage.setItem(key, namespace);
  }

  return {
    openDatabase: file => new PowerSyncDatabase({ schema: AppSchema, database: { dbFilename: namespace + '-' + file } }),
    // Let the native SDK stream through expo/fetch. Forcing the browser's WebSocket
    // transport could stall retries when the API returned before the sync service.
    connect: (db, connector) => db.connect(connector, { crudUploadThrottleMs: 100, retryDelayMs: 1000 }),
    loginWaitMs: 3000,
    storage: {
      get: name => SecureStore.getItemAsync(namespace + '.' + name),
      set: (name, value) => SecureStore.setItemAsync(namespace + '.' + name, value, {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      }),
    },
    async request(path, { method = 'GET', sessionToken, body, waitMs = ANSWER_WAIT_MS } = {}) {
      // Device credentials rotate on launch and resume. A device rejection must never
      // be mistaken for an expired member session and clear the local database.
      const token = await readDeviceToken();
      if (!token || getServerUrl() !== server) throw new Error('Activate this device again.');
      const isForm = body instanceof FormData;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), waitMs);
      try {
        const response = await fetch(server + path, {
          method, signal: controller.signal, cache: 'no-store',
          headers: {
            Authorization: 'Bearer ' + token,
            ...(sessionToken ? { [SESSION_TOKEN_HEADER]: sessionToken } : {}),
            ...(body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {}),
          },
          body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
        });
        const data = await response.json();
        if (response.status === 401 && data.code !== 'session_ended') {
          throw new Error('Could not verify this device. Try again.');
        }
        return { status: response.status, json: async () => data };
      } finally {
        clearTimeout(timeout);
      }
    },
    resolveUrl: url => syncEndpoint(server, url),
    createId: randomUUID,
    now: () => new Date(),
  };
}
