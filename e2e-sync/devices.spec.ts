import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { APP_URL, DEVICE_KEY, DISHES, ELI, query, resetFamily } from './support/family';
import { expectSynced, signInAs } from './support/session';

// The household's devices, and what a page does about what the server says of itself, in real browsers. A minute between
// check-ins is long for a test, so a page is told that it has come back online, which is when it asks too.

test.beforeEach(async () => {
    await resetFamily();
});

async function open(page: Page, path = '/') {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: APP_URL }]);
    await page.goto(path);
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await expectSynced(page);
}
const checkIn = (page: Page) => page.evaluate(() => void window.dispatchEvent(new Event('online')));
const dishes = (page: Page) => page.locator(`#chore-${DISHES}`).locator('button[aria-pressed]:visible').first();
const completed = async () => (await query(`SELECT 1 FROM chore_completions WHERE completed_at IS NOT NULL`)).length;

test('a device from before joins the list by itself, is named, and is shut out when it is removed', async ({ page, browser }) => {
    await open(page);
    const lost = await browser.newContext();
    const other = await lost.newPage();
    await open(other);
    await signInAs(other, 'Eli', undefined, { remember: true });
    await checkIn(other);
    await expect.poll(async () => (await query(`SELECT family_member_id, backend, client_build > 0 AS has_build, unsent_count FROM devices WHERE family_member_id IS NOT NULL`))).toEqual([{ family_member_id: ELI, backend: 'powersync', has_build: true, unsent_count: 0 }]);

    await signInAs(page, 'Dana', '2468');
    await page.goto('/settings');
    const card = page.getByTestId('devices-settings');
    const row = card.getByTestId('device').filter({ hasText: 'Eli logged in' });
    await expect(row).toContainText('Up to date');
    await expect(card.getByTestId('device')).toHaveCount(2);

    await row.getByRole('button', { name: /^Rename / }).click();
    await row.getByRole('textbox').fill('Hall iPad');
    await row.getByRole('button', { name: 'Save the name' }).click();
    await expect(row).toContainText('Hall iPad');

    await row.getByRole('button', { name: 'Remove Hall iPad' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
    await expect(card.getByTestId('device')).toHaveCount(1);

    // It may be asking who is here at the time, and the way back in has to work over that.
    await other.getByTestId('person-button').click();
    await other.getByTestId('switch-user').click();
    await expect(other.getByRole('dialog')).toBeVisible();
    await checkIn(other);
    await expect(other.getByTestId('shut-out')).toContainText('This device was removed');
    expect((await lost.request.get(`${APP_URL}/api/client-config`)).status()).toBe(401);
    await other.getByRole('link', { name: 'Enter the key' }).click();
    await expect(other).toHaveURL(/\/activate$/);
    await lost.close();
});

test('changes stop while they are paused, and go on when that is over', async ({ page }) => {
    await open(page, '/chores');
    await signInAs(page, 'Eli', undefined, { remember: true });
    await query(`UPDATE installation SET writes_frozen = true`);
    await checkIn(page);
    await expect(page.getByTestId('app-notice')).toContainText('Changes are paused');
    await dishes(page).click();
    await page.waitForTimeout(500);
    await expect(dishes(page)).toHaveAttribute('aria-pressed', 'false');
    expect(await completed()).toBe(0);

    await query(`UPDATE installation SET writes_frozen = false`);
    await checkIn(page);
    await expect(page.getByTestId('app-notice')).toHaveCount(0);
    await dishes(page).click();
    await expect(dishes(page)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(completed).toBe(1);
});

test('when the data is replaced the page starts again on the new data by itself, and shows what could not be sent', async ({ page, context }) => {
    await open(page, '/chores');
    await signInAs(page, 'Eli', undefined, { remember: true });
    await expectSynced(page);
    await context.setOffline(true);
    await dishes(page).click();
    await expect(dishes(page)).toHaveAttribute('aria-pressed', 'true');
    // Replaced while this device was away.
    await query(`UPDATE installation SET data_generation = 2`);
    await page.evaluate(() => void ((window as { before?: boolean }).before = true));
    await context.setOffline(false);
    await expect.poll(() => page.evaluate(() => (window as { before?: boolean }).before ?? false).catch(() => true), { timeout: 30_000 }).toBe(false);
    await expect(page.getByTestId('device-notices')).toContainText('could not be sent', { timeout: 30_000 });
    await expect(dishes(page)).toHaveAttribute('aria-pressed', 'false');
    expect(await completed()).toBe(0);
});

test('a page that needs a newer build reloads once, and then leaves it to a person', async ({ page }) => {
    await open(page, '/chores');
    await query(`UPDATE installation SET min_client_build = 1000`);
    let loads = 0;
    page.on('load', () => (loads += 1));
    await checkIn(page);
    await expect.poll(() => loads).toBe(1);
    await expect(page.getByTestId('app-notice')).toContainText('There is a new version of Family Organizer.');
    await page.waitForTimeout(6_000);
    expect(loads).toBe(1);
});
