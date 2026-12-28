import { describe, expect, it } from 'vitest';
import { getSyncBadgePresentation } from '@/lib/sync-status';

describe('getBadgePresentation', () => {
    it('maps connection states to user-facing labels', () => {
        expect(getSyncBadgePresentation({ online: false, status: 'authenticated' }).label).toBe('Offline');
        expect(getSyncBadgePresentation({ online: true, status: 'authenticated' }).label).toBe('Synced');
        expect(getSyncBadgePresentation({ online: true, status: 'connecting' }).label).toBe('Syncing');
        expect(getSyncBadgePresentation({ online: true, status: 'errored' }).label).toBe('Reconnecting');
    });
});
