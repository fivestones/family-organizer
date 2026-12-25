/**
 * What every device used to show: one value for the household, worked out from the activation key. A deployment with no
 * Postgres still uses it. One with Postgres takes it until each device has a token of its own (lib/server/devices.ts).
 */
export const DEVICE_AUTH_COOKIE_NAME = 'activation_token';
/** A browser's own token. A cookie of its own name, so that one server's never replaces a neighbor's on the same domain. */
export const DEVICE_TOKEN_COOKIE_NAME = 'device_token';
export const DEVICE_AUTH_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 400; // ~400 days

/** SHA-256 hex digest. Uses crypto.subtle so it works in both Edge and Node runtimes. */
export async function sha256hex(text: string): Promise<string> {
    const encoded = new TextEncoder().encode(text);
    const buf = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
}

const COMMON_COUNTRY_CODE_SECOND_LEVEL_DOMAINS = new Set([
    'ac',
    'co',
    'com',
    'edu',
    'gov',
    'net',
    'org',
]);

function normalizeHostname(hostname: string): string {
    const value = hostname.trim().toLowerCase();
    if (value.startsWith('[')) {
        const closingBracket = value.indexOf(']');
        return closingBracket === -1 ? value : value.slice(1, closingBracket);
    }

    const colonCount = (value.match(/:/g) ?? []).length;
    return colonCount === 1 ? value.slice(0, value.lastIndexOf(':')) : value;
}

function isIpLiteral(hostname: string): boolean {
    if (hostname.includes(':')) return true;

    const octets = hostname.split('.');
    return octets.length === 4
        && octets.every((octet) => /^\d{1,3}$/.test(octet) && Number(octet) <= 255);
}

/**
 * Returns the shared parent domain for subdomain deployments so the activation
 * cookie is visible to all sibling subdomains (SSO).
 *
 * Examples:
 *   fam.domain.com   → '.domain.com'
 *   app.domain.co.uk → '.domain.co.uk'
 *   family-org.com   → undefined   (no explicit domain — cookie scoped to exact host)
 *   192.168.1.20     → undefined
 *   localhost        → undefined
 *
 * The caller should omit the `domain` cookie attribute when this returns undefined.
 */
export function getParentDomain(hostname: string): string | undefined {
    const host = normalizeHostname(hostname);
    if (!host || host === 'localhost' || host.endsWith('.localhost') || isIpLiteral(host)) return undefined;

    const parts = host.split('.').filter(Boolean);
    const tld = parts.at(-1) ?? '';
    const secondLevel = parts.at(-2) ?? '';
    const usesCommonCountryCodeSuffix = tld.length === 2
        && COMMON_COUNTRY_CODE_SECOND_LEVEL_DOMAINS.has(secondLevel);
    const registrableDomainParts = usesCommonCountryCodeSuffix ? 3 : 2;

    if (parts.length <= registrableDomainParts) return undefined;
    return `.${parts.slice(-registrableDomainParts).join('.')}`;
}

export function getDeviceAuthCookieOptions(hostname?: string) {
    const configuredDomain = process.env.DEVICE_AUTH_COOKIE_DOMAIN?.trim();
    const domain = configuredDomain
        ? configuredDomain.startsWith('.') ? configuredDomain : `.${configuredDomain}`
        : hostname ? getParentDomain(hostname) : undefined;
    return {
        maxAge: DEVICE_AUTH_COOKIE_MAX_AGE_SECONDS,
        path: '/',
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax' as const,
        ...(domain !== undefined ? { domain } : {}),
    };
}

/** A browser's own token goes to this address and no other, unless a domain is set to share it on. */
export const getDeviceTokenCookieOptions = () => getDeviceAuthCookieOptions();

/**
 * API routes that check for an activated device themselves, so the gate (proxy.ts) lets a request through to them
 * without the activation cookie. A phone has no cookie: it proves itself with a token in `Authorization`, which
 * only a route can verify. A contract test holds every route under these to making that check.
 */
export const SELF_AUTHENTICATING_API_PREFIXES = [
    '/api/calendar-sync/',
    '/api/auth/',
    '/api/sync/',
    '/api/client-config',
    '/api/devices',
    '/api/devices/',
    '/api/finance/',
    '/api/messages/',
] as const;

/** A name ending in a slash covers everything beneath it; any other names one route exactly. */
/**
 * Routes that change nothing of the family's: letting a device or a person in, and what a device has to say of itself.
 * They are served while writes are frozen. Under /api/sync/ are an upload and the first parent, which look at the
 * freeze themselves, because they have more to answer than that.
 */
const SERVED_WHILE_FROZEN = [
    '/api/auth/sessions',
    '/api/auth/members/',
    '/api/device-activate',
    '/api/devices',
    '/api/instant-auth-',
    '/api/mobile/device-',
    '/api/mobile/instant-auth-',
    '/api/mobile/shortcuts/chore-create-token',
    '/api/sync/',
];
export const isServedWhileFrozen = (method: string, pathname: string) =>
    ['GET', 'HEAD', 'OPTIONS'].includes(method) || SERVED_WHILE_FROZEN.some((prefix) => pathname.startsWith(prefix));

export const isSelfAuthenticatingApiPath = (pathname: string) =>
    SELF_AUTHENTICATING_API_PREFIXES.some((prefix) => (prefix.endsWith('/') ? pathname.startsWith(prefix) : pathname === prefix));
