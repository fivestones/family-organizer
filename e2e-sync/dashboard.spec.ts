import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { DEVICE_KEY, query, resetFamily } from './support/family';

// The dashboards on PowerSync, in a real browser, against the real sync service.

test.beforeEach(async () => {
    await resetFamily();
});

async function openAs(page: Page, name: string, pin?: string) {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: 'http://127.0.0.1:3210' }]);
    await page.goto('/');
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await page.getByTestId('person-button').click();
    await page.getByTestId('person-option').filter({ hasText: name }).click();
    if (pin) {
        await page.getByTestId('pin-input').fill(pin);
        await page.getByTestId('pin-submit').click();
    }
    await expect(page.getByTestId('person-button')).toContainText(name);
}

test('the family dashboard is set up the first time a parent opens it, and shows the day\'s chores and the family chat', async ({ page }) => {
    await openAs(page, 'Dana', '2468');
    // Home opens on a person's own view, as before; the family's is a click away.
    await expect(page.getByRole('heading', { name: "Dana's Day", level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'Family View' }).click();

    await expect.poll(async () => (await query<{ n: number }>(`SELECT count(*)::int AS n FROM family_dashboard_layouts`))[0]?.n, { timeout: 20_000 }).toBeGreaterThan(0);
    await expect(page.getByText('Family Chat').first()).toBeVisible();
    await expect(page.getByText('Dishes').first()).toBeVisible();
});

test('a kid sees the family dashboard a parent set up, and can turn to a person\'s own view', async ({ page }) => {
    await openAs(page, 'Dana', '2468');
    await page.getByRole('button', { name: 'Family View' }).click();
    await expect.poll(async () => (await query<{ n: number }>(`SELECT count(*)::int AS n FROM family_dashboard_widgets`))[0]?.n, { timeout: 20_000 }).toBeGreaterThan(0);
    await openAs(page, 'Eli');

    await expect(page.getByText('Family Chat').first()).toBeVisible();
    await page.getByRole('button', { name: 'Personal View' }).click();
    await expect(page.getByRole('heading', { name: /'s Day$/, level: 1 })).toBeVisible();
});
