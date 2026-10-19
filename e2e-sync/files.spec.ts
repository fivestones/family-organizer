import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { DEVICE_KEY, resetFamily } from './support/family';
import { signInAs } from './support/session';

// The file manager on PowerSync, in a real browser, against the real server actions and file storage.

test.beforeEach(async () => {
    await resetFamily();
});

test('a parent uploads a file, and it is listed', async ({ page }) => {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: 'http://127.0.0.1:3210' }]);
    await page.goto('/');
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await signInAs(page, 'Dana', '2468');
    await page.goto('/files');

    // The test storage keeps what earlier runs put in it, so each run's file has a name of its own.
    const name = `packing-list-${Date.now()}.txt`;
    await page.locator('input[type="file"]').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from('socks\n') });
    await page.getByRole('button', { name: 'Start Upload' }).click();
    await expect(page.getByText(name)).toBeVisible();
});
