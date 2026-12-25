import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { choresSql } from '../test/utils/chore-seed';
import { APP_URL, DEVICE_KEY, DISHES, ELI, FAY, LAUNDRY, query, resetFamily } from './support/family';
import { expectSynced, signInAs } from './support/session';

// A checkoff the server declined: told on the chore's own row, and above the page only until that row has been seen.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TODAY = '2026-11-06';
const YESTERDAY = '2026-11-05';

test.beforeEach(async () => {
    await resetFamily();
});

async function open(page: Page, path = '/chores') {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: APP_URL }]);
    await page.goto(path);
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
}
/** Eli's claim of a chore Fay had already done, as the server leaves it. */
async function declined(n: number, choreId: string, day: string, member = ELI) {
    await query(`INSERT INTO chore_completions (id, chore_id, completed_by, date_due, completed_at) VALUES ('${id(n)}', '${choreId}', '${FAY}', '${day}', '${day}T17:21:00Z')`);
    await query(`INSERT INTO write_refusals (family_member_id, principal_type, mutation, reason, table_name, row_id) VALUES ('${member}', 'kid', 'completeChore', 'already_claimed', 'chore_completions', '${id(n)}')`);
}
const row = (page: Page, choreId: string) => page.locator(`#chore-${choreId}`);
const told = (page: Page, choreId: string) => page.getByTestId(`declined-${choreId}`);
const above = (page: Page) => page.getByTestId('refusals');

test('a claim that arrives second is told on the chore itself, and dismissed there', async ({ page, context, browser }) => {
    await open(page);
    await signInAs(page, 'Eli');
    await expect(row(page, LAUNDRY)).toBeVisible();
    await expectSynced(page);
    await context.setOffline(true);
    const elis = row(page, LAUNDRY).locator('button[aria-pressed]:visible').first();
    await elis.click();
    await expect(elis).toHaveAttribute('aria-pressed', 'true');

    const other = await browser.newContext();
    const fays = await other.newPage();
    await open(fays);
    await signInAs(fays, 'Fay', '1357');
    await row(fays, LAUNDRY).locator('button[aria-pressed]:visible').first().click();
    await expect.poll(() => query(`SELECT completed_by FROM chore_completions WHERE completed_at IS NOT NULL`)).toEqual([{ completed_by: FAY }]);
    await other.close();

    await context.setOffline(false);
    await expect(row(page, LAUNDRY).getByRole('alert')).toContainText(/Your checkoff was declined\. Fay claimed it first, at \d/, { timeout: 30_000 });
    // Told there, it is not told a second time above the page.
    await page.waitForTimeout(1_000);
    await expect(above(page)).toHaveCount(0);
    await row(page, LAUNDRY).getByRole('button', { name: 'Dismiss' }).click();
    await expect(told(page, LAUNDRY)).toHaveCount(0);
    await expect.poll(() => query(`SELECT dismissed_at IS NOT NULL AS dismissed FROM write_refusals`)).toEqual([{ dismissed: true }]);
});

test('from another page and another day, the chore is named and led to', async ({ page }) => {
    await page.clock.setFixedTime(new Date(`${TODAY}T18:00:00Z`));
    await declined(500, LAUNDRY, YESTERDAY);
    await open(page, '/history');
    await signInAs(page, 'Eli');
    await expect(above(page)).toContainText('Laundry, Thu, Nov 5: Your checkoff was declined. Fay claimed it first, at');
    await above(page).getByRole('button', { name: 'Show it' }).click();
    await expect(page).toHaveURL(/\/chores$/);
    await expect(page.locator(`[data-day="${YESTERDAY}"]`)).toHaveAttribute('aria-pressed', 'true');
    await expect(told(page, LAUNDRY)).toBeInViewport();
    await expect(above(page)).toHaveCount(0);

    // Back on today, where there is no row for it, it is named above again, and leads there again.
    await page.locator(`[data-day="${TODAY}"]`).click();
    await above(page).getByRole('button', { name: 'Show it' }).click();
    await expect(told(page, LAUNDRY)).toBeInViewport();
});

test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('a parent is told whose it was, and is led to it down a long list and out of a fold', async ({ page }) => {
        await page.clock.setFixedTime(new Date(`${TODAY}T18:00:00Z`));
        await query(
            choresSql(Array.from({ length: 24 }, (_, n) => ({ id: id(200 + n), title: `Tidy the shelf in room number ${n + 1}`, startDate: '2026-10-01', rrule: 'FREQ=DAILY', people: [n % 2 ? ELI : FAY], weight: 1, columns: { sort_order: 10 + n } })))
        );
        await query(`UPDATE chores SET sort_order = 99 WHERE id = '${LAUNDRY}'`);
        await declined(500, LAUNDRY, TODAY);
        await open(page);
        await signInAs(page, 'Dana', '2468');
        const show = above(page).getByRole('button', { name: 'Show it' });
        await expect(above(page)).toContainText('Laundry: Eli’s checkoff was declined. Fay claimed it first, at');
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
        await show.click();
        await expect(told(page, LAUNDRY)).toBeInViewport({ ratio: 1 });
        await expect(above(page)).toHaveCount(0);

        // A person at a time, a claimed chore is put away, and is opened for this.
        await page.getByRole('button', { name: 'View options' }).click();
        await page.getByRole('switch', { name: 'Group by person' }).click();
        await page.keyboard.press('Escape');
        await expect(told(page, LAUNDRY)).toHaveCount(1);
        await page.getByRole('button', { name: 'Done (1)' }).click();
        await expect(told(page, LAUNDRY)).toHaveCount(0);
        await show.click();
        await expect(told(page, LAUNDRY)).toBeInViewport({ ratio: 1 });
    });
});

test('a step folded into a routine is told on the routine, and a shared chore on one person’s row', async ({ page }) => {
    await page.clock.setFixedTime(new Date(`${TODAY}T18:00:00Z`));
    const [routine, step] = [id(900), id(901)];
    await query(`INSERT INTO routines (id, name, sort_order) VALUES ('${routine}', 'Bedtime', 0)`);
    await query(choresSql([{ id: step, title: 'Close the hens in', startDate: '2026-10-01', rrule: 'FREQ=DAILY', people: [ELI, FAY], upForGrabs: true, weight: 1, columns: { sort_order: 1, hide_from_day_list: true } }]));
    await query(`INSERT INTO routine_steps (routine_id, chore_id, position) VALUES ('${routine}', '${step}', 0)`);
    await declined(500, step, TODAY);
    await declined(501, DISHES, TODAY);
    await open(page);
    await signInAs(page, 'Dana', '2468');
    await expect(page.getByTestId('routine-day-row').getByRole('alert')).toContainText('Close the hens in: Eli’s checkoff was declined.');

    await page.getByRole('button', { name: 'View options' }).click();
    await page.getByRole('switch', { name: 'Group by person' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('region', { name: /Eli/ }).getByTestId(`declined-${DISHES}`)).toBeVisible();
    await expect(told(page, DISHES)).toHaveCount(1);
});
