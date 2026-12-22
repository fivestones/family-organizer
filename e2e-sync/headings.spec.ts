import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { APP_URL, DEVICE_KEY, query, resetFamily } from './support/family';
import { signInAs } from './support/session';

// Whose page it is and which day, in the heading: spelled out where there is room, short on a phone.

const PHILOMENA = '00000000-0000-4000-8000-000000000100';

test.beforeEach(async ({ context }) => {
    await resetFamily();
    // The longest name in the walkthroughs' families.
    await query(`INSERT INTO family_members (id, name, role, sort_order, color) VALUES ('${PHILOMENA}', 'Philomena', 'child', 3, '#2563eb')`);
    await context.addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: APP_URL }]);
});

async function openAs(page: Page, address: string, name: string, pin?: string) {
    await page.goto(address);
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await signInAs(page, name, pin);
}

/** The heading as someone listening hears it, which is the whole of it, once. */
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });

/** How many lines it takes. */
const linesOf = (page: Page, name: string) => heading(page, name).evaluate((element) => Math.round(element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight)));

test('the Chores page says whose day it is and which, short on a phone', async ({ page }) => {
    // The longest day there is, in the longest month.
    await page.clock.setFixedTime(new Date('2026-09-30T12:00:00Z'));
    await openAs(page, '/chores', 'Philomena');

    for (const width of [1280, 800]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(heading(page, 'Philomena’s chores for Wednesday, September 30')).toHaveCount(1);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(heading(page, 'Philomena’s chores for Wed, Sep 30')).toHaveCount(1);
    expect(await linesOf(page, 'Philomena’s chores for Wed, Sep 30')).toBeLessThanOrEqual(2);
    await expect(page.getByRole('heading', { name: /chores for/ })).toHaveCount(1);

    await page.getByRole('button', { name: 'Next day' }).click();
    await expect(heading(page, 'Philomena’s chores for Thu, Oct 1')).toBeVisible();
    await page.getByRole('region', { name: 'Who is checking off chores' }).getByRole('button', { name: 'Family', exact: true }).click();
    await expect(heading(page, 'Everybody’s chores for Thu, Oct 1')).toBeVisible();
});

test('a day in another year says its year', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-31T12:00:00Z'));
    await openAs(page, '/chores', 'Philomena');
    await expect(heading(page, 'Philomena’s chores for Thursday, December 31')).toBeVisible();
    await page.getByRole('button', { name: 'Next day' }).click();
    await expect(heading(page, 'Philomena’s chores for Friday, January 1, 2027')).toBeVisible();
});

test('tasks, task series and money say whose they are', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-06T12:00:00Z'));
    await openAs(page, '/tasks', 'Dana', '2468');
    await expect(heading(page, 'Everybody’s tasks')).toBeVisible();
    await page.goto(`/tasks?member=${PHILOMENA}`);
    await expect(heading(page, 'Philomena’s tasks')).toBeVisible();
    await page.goto(`/my-tasks?member=${PHILOMENA}`);
    await expect(heading(page, 'Philomena’s task series')).toBeVisible();
    await page.goto('/my-tasks');
    await expect(heading(page, 'My Task Series')).toBeVisible();
    await page.goto('/familyMemberDetail');
    await page.getByTestId('money-page').getByRole('button', { name: 'Philomena' }).click();
    await expect(heading(page, 'Philomena’s allowance')).toBeVisible();
});

test.describe('on a device set to the UK', () => {
    test.use({ locale: 'en-GB' });

    test('the day is written the way it is there', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2027-03-01T12:00:00Z'));
        await openAs(page, '/chores', 'Philomena');
        await expect(heading(page, 'Philomena’s chores for Monday 1 March')).toBeVisible();
    });
});
