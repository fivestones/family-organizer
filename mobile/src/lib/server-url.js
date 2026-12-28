import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { getDeviceSessionToken } from './device-session-store';

const STORAGE_KEY = 'familyOrganizer.serverUrl';
const CONFIG_CACHE_KEY = 'familyOrganizer.serverConfig';
const CONFIG_FETCH_TIMEOUT_MS = 7000;

// Module-level cache. Preloaded before any provider mounts.
let _cachedUrl = null;
let _cachedConfig = null;

/**
 * Synchronous read of the server URL.
 * In dev builds, falls back to env var -> expo config -> localhost.
 * In release builds, returns null when no URL has been stored yet
 * (the user must configure the server URL via the activation screen).
 */
export function getServerUrl() {
  if (_cachedUrl) return _cachedUrl;

  // Only use the baked-in env var / defaults during development.
  // Release builds must go through the activation screen to set a URL.
  if (!__DEV__) return null;

  const raw =
    process.env.EXPO_PUBLIC_API_BASE_URL ||
    Constants.expoConfig?.extra?.apiBaseUrl ||
    'http://localhost:3000';

  return /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
}

/**
 * Async one-time read from AsyncStorage into the module cache.
 * Must be awaited before any API calls fire.
 */
export async function preloadServerUrl() {
  try {
    const stored = await AsyncStorage.getItem(STORAGE_KEY);
    if (stored) {
      _cachedUrl = stored;
    }
  } catch {
    // Best-effort; fall through to env var / default.
  }
}

const isServerConfig = (config) => Boolean(config?.installationId && Number.isInteger(config.dataGeneration) && config.powersyncUrl);

export async function preloadServerConfig() {
  if (_cachedConfig) return _cachedConfig;

  try {
    const stored = await AsyncStorage.getItem(CONFIG_CACHE_KEY);
    if (stored) {
      const config = JSON.parse(stored);
      if (isServerConfig(config)) _cachedConfig = config;
    }
  } catch {
    // Ignore parse errors.
  }

  return _cachedConfig;
}

/**
 * Persist a new server URL and update the module cache immediately.
 */
export async function setServerUrl(url) {
  const trimmed = (url || '').trim();
  if (!trimmed) {
    await clearServerUrl();
    return;
  }
  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const cleaned = normalized.replace(/\/+$/, '');
  if (cleaned !== getServerUrl()) {
    _cachedConfig = null;
    await AsyncStorage.multiRemove([CONFIG_CACHE_KEY]);
  }
  _cachedUrl = cleaned;
  await AsyncStorage.setItem(STORAGE_KEY, cleaned);
}

/**
 * Clear stored URL; reverts to env var / default fallback.
 */
export async function clearServerUrl() {
  _cachedUrl = null;
  _cachedConfig = null;
  try {
    await AsyncStorage.multiRemove([STORAGE_KEY, CONFIG_CACHE_KEY]);
  } catch {
    // Best-effort.
  }
}

/** Asks the server what it runs on, and keeps the answer. With no answer, what it last said stands. */
export async function refreshServerConfig() {
  const serverUrl = getServerUrl();
  if (serverUrl) {
    const token = await getDeviceSessionToken();
    let timeoutId = null;
    try {
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      timeoutId = controller
        ? setTimeout(() => {
            controller.abort();
          }, CONFIG_FETCH_TIMEOUT_MS)
        : null;
      const options = {
        headers,
        cache: 'no-store',
        ...(controller ? { signal: controller.signal } : {}),
      };
      const response = await fetch(`${serverUrl}/api/client-config`, options);
      const config = response.ok ? await response.json() : null;
      if (serverUrl !== getServerUrl()) return null;
      if (isServerConfig(config)) {
        _cachedConfig = config;
        await AsyncStorage.setItem(CONFIG_CACHE_KEY, JSON.stringify(config));
      }
    } catch {
      // Network failure — use cached config if available
    } finally {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
    }
  }

  return _cachedConfig;
}

/**
 * Get the cached server config synchronously. Returns null if not yet fetched.
 */
export function getServerConfig() {
  return _cachedConfig;
}
