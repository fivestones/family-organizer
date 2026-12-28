import { getServerUrl } from './server-url';
import { getDeviceSessionToken } from './device-session-store';

export function getApiBaseUrl() {
  return getServerUrl();
}

export function getMobileFileContentUrl(fileKey) {
  return `${getApiBaseUrl()}/api/mobile/files/content/${encodeURIComponent(fileKey)}`;
}

async function authHeaders() {
  const token = await getDeviceSessionToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function parseJson(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data?.error || data?.message || `Request failed (${response.status})`;
    const error = new Error(message);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

export async function mobileDeviceActivate({ accessKey, platform = 'ios', deviceName, appVersion }) {
  const response = await fetch(`${getApiBaseUrl()}/api/mobile/device-activate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accessKey, platform, deviceName, appVersion }),
  });
  return parseJson(response);
}

export async function refreshMobileDeviceSession() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(`${getApiBaseUrl()}/api/mobile/device-session/refresh`, {
      method: 'POST',
      headers: await authHeaders(),
      signal: controller.signal,
    });
    return await parseJson(response);
  } finally {
    clearTimeout(timeout);
  }
}

export async function revokeMobileDeviceSession() {
  const response = await fetch(`${getApiBaseUrl()}/api/mobile/device-session/revoke`, {
    method: 'POST',
    headers: {
      ...(await authHeaders()),
    },
  });
  return parseJson(response);
}

export async function getPresignedFileUrl(fileKey) {
  const response = await fetch(
    `${getApiBaseUrl()}/api/mobile/files/${encodeURIComponent(fileKey)}`,
    { headers: await authHeaders() }
  );
  const data = await parseJson(response);
  return data.url;
}

export async function createMobilePresignedUpload({ filename, contentType, scope = 'task-attachment' }) {
  const response = await fetch(`${getApiBaseUrl()}/api/mobile/files/presign`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(await authHeaders()),
    },
    body: JSON.stringify({ filename, contentType, scope }),
  });
  return parseJson(response);
}

export async function finalizeMobileUploadedAttachment(payload) {
  const response = await fetch(`${getApiBaseUrl()}/api/mobile/files/finalize`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(await authHeaders()),
    },
    body: JSON.stringify(payload),
  });
  return parseJson(response);
}
