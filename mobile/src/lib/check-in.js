import { CHECK_IN_PATH } from '../../../packages/data/src/session/check-in';
import { getServerUrl } from './server-url';

// How the phone checks in with the server, the same in the app on either backend (lib/check-in-client.ts on the web).

const TIMEOUT_MS = 10_000;

/** Sends what this phone has to say of itself. Throws when there is no server to say it to, which changes nothing. */
export async function sendReport(report, readDeviceToken, headers = {}) {
  // The token changes as the app opens and as it comes back to the front, so a change under way is waited for.
  const token = await readDeviceToken();
  const server = getServerUrl();
  if (!token || !server) throw new Error('This device is not activated.');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(server + CHECK_IN_PATH, {
      method: 'POST',
      cache: 'no-store',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...headers },
      body: JSON.stringify(report),
    });
    const answer = await response.json().catch(() => ({}));
    return { status: response.status, json: async () => answer };
  } finally {
    clearTimeout(timeout);
  }
}

/** One reason to start again is acted on once in this long. If the app comes back the same, a person decides. */
const ONE_TRY_IN_MS = 5 * 60_000;
let last = null;

/** Whether the app may start itself again for this reason. Answering yes counts as having done it. */
export function mayRestartFor(reason, now = Date.now()) {
  if (last && last.reason === reason && now - last.at < ONE_TRY_IN_MS) return false;
  last = { reason, at: now };
  return true;
}
