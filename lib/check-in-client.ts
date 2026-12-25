'use client';

import { CHECK_IN_PATH, INSTALLATION_HEADER, type DeviceReport } from '@family-organizer/data/session/check-in';
import type { ServerResponse } from '@family-organizer/data/session/platform';
import { randomId } from '@/lib/random-id';

// How a browser checks in with the server, and hears that it is time to. The same in the app on either backend.

const BROWSER_ID_KEY = 'family-organizer.browser-id';

/** An id this browser made for itself, shared by its tabs. One that keeps nothing has none, and is told apart by its cookie. */
function browserId(): string | undefined {
    try {
        const kept = window.localStorage.getItem(BROWSER_ID_KEY);
        if (kept) return kept;
        const made = randomId();
        window.localStorage.setItem(BROWSER_ID_KEY, made);
        return made;
    } catch {
        return undefined;
    }
}

const isInstalled = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

export async function sendReport(report: DeviceReport, headers: Record<string, string> = {}): Promise<ServerResponse> {
    const response = await fetch(CHECK_IN_PATH, {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ ...report, browserId: browserId(), touch: navigator.maxTouchPoints > 1, installed: isInstalled() }),
    });
    return { status: response.status, json: () => response.json().catch(() => ({})) };
}

let heard: string | null = null;
const listeners = new Set<() => void>();

/** Calls back when an answer from any of the app's routes shows that the server now says something else of itself. */
export function onServerSaysOtherwise(listener: () => void): () => void {
    listenToAnswers();
    listeners.add(listener);
    return () => listeners.delete(listener);
}

// The app asks its server from a great many places, and each answer carries the header. This listens to all of them.
let listening = false;
function listenToAnswers(): void {
    if (listening || typeof window === 'undefined' || typeof window.fetch !== 'function') return;
    listening = true;
    const ask = window.fetch;
    window.fetch = async (...args) => {
        const response = await ask.apply(window, args);
        const says = response.headers?.get(INSTALLATION_HEADER);
        if (says && says !== heard) {
            const isNews = heard !== null;
            heard = says;
            if (isNews) listeners.forEach((listener) => listener());
        }
        return response;
    };
}

const RESTARTED_KEY = 'family-organizer.restarted';
/** One reason to start again is acted on once in this long. If the page comes back the same, a person decides. */
const ONE_TRY_IN_MS = 5 * 60_000;

/** Whether the page may start itself again for this reason. Answering yes counts as having done it. */
export function mayRestartFor(reason: string, now = Date.now()): boolean {
    try {
        const last = JSON.parse(window.sessionStorage.getItem(RESTARTED_KEY) ?? 'null') as { reason: string; at: number } | null;
        if (last && last.reason === reason && now - last.at < ONE_TRY_IN_MS) return false;
        window.sessionStorage.setItem(RESTARTED_KEY, JSON.stringify({ reason, at: now }));
        return true;
    } catch {
        return false;
    }
}

/** Loads the app afresh, with nothing from the copy this browser kept for starting with no network. */
export async function restartApp(): Promise<void> {
    try {
        if ('caches' in window) await Promise.all((await caches.keys()).map((key) => caches.delete(key)));
        await (await navigator.serviceWorker?.getRegistration())?.update();
    } catch {
        // The page is asked for from the server first in any case.
    }
    window.location.reload();
}
