import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { DEVICE_KEY, DISHES, ELI, FAY, LAUNDRY, query, resetFamily } from './support/family';

// The countdown on PowerSync, in a real browser, against the real sync service.

test.beforeEach(async () => {
    await resetFamily();
});

async function open(page: Page) {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: 'http://127.0.0.1:3210' }]);
    await page.goto('/');
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await expect(page.getByTestId('sync-badge')).toContainText('Up to date');
}

async function signInAs(page: Page, name: string) {
    await page.getByTestId('person-button').click();
    await page.getByTestId('person-option').filter({ hasText: name }).click();
    await expect(page.getByTestId('person-button')).toContainText(name);
}

const runs = async () => query<{ family_member_id: string; status: string; current_chore_id: string | null }>(`SELECT family_member_id, status, current_chore_id FROM countdown_runs`);
const completions = async () => (await query<{ completed_by: string; chore_id: string }>(`SELECT completed_by, chore_id FROM chore_completions WHERE completed_at IS NOT NULL`)).map((row) => [row.completed_by, row.chore_id]);

test('a kid starts their countdown, finishes a step, and the chore is done and the run moves on', async ({ page }) => {
    await open(page);
    await signInAs(page, 'Eli');
    await page.goto('/countdown');

    const panel = page.getByTestId(`countdown-panel-${ELI}`);
    await expect(panel).toContainText('Dishes');
    await panel.getByRole('button', { name: 'Start', exact: true }).click();
    await expect.poll(runs).toEqual([{ family_member_id: ELI, status: 'running', current_chore_id: DISHES }]);

    await panel.getByRole('button', { name: 'Done', exact: true }).click();
    await expect.poll(completions).toEqual([[ELI, DISHES]]);
    await expect.poll(runs).toEqual([{ family_member_id: ELI, status: 'running', current_chore_id: LAUNDRY }]);
    await expect(panel).toContainText('Laundry');

    await panel.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect.poll(runs).toEqual([{ family_member_id: ELI, status: 'stopped', current_chore_id: LAUNDRY }]);
    await expect(page.getByTestId('sync-badge')).toContainText('Up to date');
});

test('a kid sees a sister’s countdown beside their own, and cannot start it', async ({ page }) => {
    await open(page);
    await signInAs(page, 'Eli');
    await page.goto('/countdown');

    await page.getByRole('group', { name: 'People on screen' }).getByRole('button', { name: 'Fay' }).click();
    const own = page.getByTestId(`countdown-panel-${ELI}`);
    const sisters = page.getByTestId(`countdown-panel-${FAY}`);
    await expect(sisters).toContainText('Dishes');
    await expect(own.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
    await expect(sisters.getByRole('button', { name: 'Start', exact: true })).toHaveCount(0);
    expect(await runs()).toEqual([]);
});
