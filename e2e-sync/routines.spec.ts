import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { DEVICE_KEY, ELI, query, resetFamily } from './support/family';
import { signInAs } from './support/session';

// The routine manager on PowerSync, in a real browser, against the real sync service.

test.beforeEach(async () => {
    await resetFamily();
});

async function open(page: Page) {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: 'http://127.0.0.1:3210' }]);
    await page.goto('/');
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await expect(page.getByTestId('sync-badge')).toContainText('Synced');
}

test('a parent makes a routine of typed steps, and its chores are made for the people chosen', async ({ page }) => {
    await open(page);
    await signInAs(page, 'Dana', '2468');
    await page.goto('/routines');
    await expect(page.getByText('No routines yet')).toBeVisible();

    await page.getByRole('button', { name: 'New routine' }).first().click();
    await page.getByLabel('Name', { exact: true }).fill('Morning');
    // It asks who first, with nobody chosen, so no parent has to be taken off.
    const who = page.getByRole('group', { name: 'Who the new steps are for' });
    await expect(who.getByRole('button', { pressed: true })).toHaveCount(0);
    await who.getByRole('button', { name: 'Eli' }).click();
    await page.getByLabel('New step name').fill('Brush teeth');
    await page.getByLabel('New step minutes').fill('2');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('button', { name: 'Create routine' }).click();

    const card = page.getByTestId('routine-card');
    await expect(card).toContainText('Morning');
    await expect(card).toContainText('1 step · 2 min · Eli');
    await expect
        .poll(() => query(`SELECT r.name, c.title, c.estimated_duration_secs, c.hide_from_day_list FROM routines r JOIN routine_steps s ON s.routine_id = r.id JOIN chores c ON c.id = s.chore_id`))
        .toEqual([{ name: 'Morning', title: 'Brush teeth', estimated_duration_secs: 120, hide_from_day_list: true }]);
    expect(await query(`SELECT v.assignee_ids::text[] FROM chore_versions v JOIN chores c ON c.id = v.chore_id WHERE c.title = 'Brush teeth'`)).toEqual([{ assignee_ids: [ELI] }]);
});

test('a kid is told the routine manager is a parent’s', async ({ page }) => {
    await open(page);
    await signInAs(page, 'Eli');
    await page.goto('/routines');
    await expect(page.getByTestId('parent-only')).toBeVisible();
});
