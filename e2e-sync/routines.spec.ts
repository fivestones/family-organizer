import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { APP_URL, DEVICE_KEY, ELI, query, resetFamily } from './support/family';
import { signInAs } from './support/session';

// The routine manager on PowerSync, in a real browser, against the real sync service.

test.beforeEach(async () => {
    await resetFamily();
});

async function open(page: Page) {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: APP_URL }]);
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

test('steps set for the morning are saved so, and a child can start the routine before the morning opens', async ({ page }) => {
    // 6:45 on a Monday, where the page is. The household's morning opens at 7:00.
    await page.clock.setFixedTime(new Date('2026-11-09T06:45:00'));
    await open(page);
    await signInAs(page, 'Dana', '2468');
    await page.goto('/routines');
    await page.getByRole('button', { name: 'New routine' }).first().click();
    await page.getByLabel('Name', { exact: true }).fill('School morning');
    await page.getByRole('group', { name: 'Who the new steps are for' }).getByRole('button', { name: 'Eli' }).click();

    const time = page.getByRole('group', { name: 'Time of day for the new steps' });
    await expect(time.getByRole('button', { pressed: true })).toHaveText('Anytime');
    await time.getByRole('button', { name: 'Morning', exact: true }).click();
    await expect(page.getByText('7:00 AM to 11:00 AM. The countdown can start these steps sooner')).toBeVisible();
    for (const step of ['Brush teeth', 'Pack school bag']) {
        await page.getByLabel('New step name').fill(step);
        await page.getByLabel('New step minutes').fill('3');
        await page.getByRole('button', { name: 'Add', exact: true }).click();
    }
    // On a phone everything in the editor fits its width, typed steps and all.
    await page.setViewportSize({ width: 390, height: 844 });
    const editor = page.getByRole('dialog', { name: 'New routine' });
    const tooWide = () =>
        editor.evaluate((dialog) =>
            Array.from(dialog.querySelectorAll('button, input, p, li'))
                .filter((element) => {
                    const box = element.getBoundingClientRect();
                    return box.width > 0 && (box.left < 0 || box.right > window.innerWidth);
                })
                .map((element) => `${element.tagName} ${element.getAttribute('aria-label') || element.textContent}`)
        );
    await expect.poll(tooWide).toEqual([]);
    // And there is room to read a step's name.
    expect((await page.getByLabel('Step 2 name').boundingBox())!.width).toBeGreaterThan(120);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByRole('button', { name: 'Create routine' }).click();
    await expect(page.getByTestId('routine-card')).toContainText('2 steps · 6 min · Eli');
    await expect
        .poll(() => query(`SELECT title, timing_mode, timing_window_key FROM chores WHERE hide_from_day_list ORDER BY title`))
        .toEqual([
            { title: 'Brush teeth', timing_mode: 'named_window', timing_window_key: 'morning' },
            { title: 'Pack school bag', timing_mode: 'named_window', timing_window_key: 'morning' },
        ]);

    await signInAs(page, 'Eli');
    await page.goto('/countdown');
    const panel = page.getByTestId(`countdown-panel-${ELI}`);
    await panel.getByRole('button', { name: 'Start School morning' }).click();
    await expect(panel).toContainText('Brush teeth');
    await panel.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(panel).toContainText('Pack school bag');
    await expect.poll(() => query(`SELECT c.title FROM chore_completions d JOIN chores c ON c.id = d.chore_id WHERE d.completed_at IS NOT NULL`)).toEqual([{ title: 'Brush teeth' }]);
});

test('a kid is told the routine manager is a parent’s', async ({ page }) => {
    await open(page);
    await signInAs(page, 'Eli');
    await page.goto('/routines');
    await expect(page.getByTestId('parent-only')).toBeVisible();
});
