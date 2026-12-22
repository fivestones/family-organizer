import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { APP_URL, DEVICE_KEY, query, resetFamily } from './support/family';
import { signInAs } from './support/session';

// The dashboards on PowerSync, in a real browser, against the real sync service.

test.beforeEach(async () => {
    await resetFamily();
});

async function openAs(page: Page, name: string, pin?: string) {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: APP_URL }]);
    await page.goto('/');
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await signInAs(page, name, pin);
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

test('the retired dashboards are kept at an address of their own: the family overview and the personal widget dashboard', async ({ page }) => {
    await openAs(page, 'Dana', '2468');
    await page.goto('/preview-retired-dashboards');

    await expect(page.getByText('Family Dashboard', { exact: true })).toBeVisible();
    await expect(page.getByText('Chores today', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /Personal widget dashboard/ }).click();
    await expect(page.getByText("Today's Chores", { exact: true })).toBeVisible();
    // In the header, and as a widget of its own.
    await expect(page.getByText('Daily XP', { exact: true })).toHaveCount(2);
});

// East of UTC the old date strip under Home's date drew each day's midnight as the UTC date before it, so every card
// was labelled a day early. Home now opens on the family's today and its strip steps through the family's days.
test.describe('in Kathmandu', () => {
    test.use({ timezoneId: 'Asia/Kathmandu' });

    test("Home opens on the family's today, and its date strip shows and picks the right days", async ({ page }) => {
        // Sunday Nov 8, 8 pm in Kathmandu.
        await page.clock.setFixedTime(new Date('2026-11-08T14:15:00Z'));
        await openAs(page, 'Dana', '2468');
        await expect(page.getByRole('heading', { name: "Dana's Day", level: 1 })).toBeVisible();

        const dateButton = page.locator('button:visible', { hasText: 'Sun, Nov 8, 2026' });
        await expect(dateButton).toContainText('Today');
        await dateButton.click();
        await expect(page.getByRole('button', { name: 'Sunday, November 8' })).toHaveAttribute('aria-pressed', 'true');
        await page.getByRole('button', { name: 'Monday, November 9' }).click();

        const picked = page.locator('button:visible', { hasText: 'Mon, Nov 9, 2026' });
        await expect(picked).toContainText('Selected date');
    });
});

test('a signed-in child starts on their own dashboard and opens their chore on its day', async ({page}) => {
    await openAs(page, 'Eli');
    await expect(page.getByRole('heading', {name:"Eli's Day", level:1})).toBeVisible();
    await page.getByRole('link',{name:/Dishes/}).first().click();
    await expect(page.getByRole('heading', { name: /^Eli’s chores for / })).toBeVisible();
    await expect(page.getByRole('button',{name:/Eli, Dishes, pending/})).toBeVisible();
});
