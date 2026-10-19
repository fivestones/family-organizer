import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { DANA, DEVICE_KEY, query, resetFamily } from './support/family';

// The calendar on PowerSync, in a real browser, against the real sync service.

test.beforeEach(async () => {
    await resetFamily();
});

async function openAs(page: Page, name: string, pin?: string) {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: 'http://127.0.0.1:3210' }]);
    await page.goto('/');
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await expect(page.getByTestId('sync-badge')).toContainText('Up to date');
    await page.getByTestId('person-button').click();
    await page.getByTestId('person-option').filter({ hasText: name }).click();
    if (pin) {
        await page.getByTestId('pin-input').fill(pin);
        await page.getByTestId('pin-submit').click();
    }
    await expect(page.getByTestId('person-button')).toContainText(name);
    await page.goto('/calendar');
    await expect(page.locator('table').first()).toBeVisible();
}

/** An event as the calendar shows it. */
const event = (page: Page, title: string) => page.locator('[data-testid^="calendar-event-"]').getByText(title, { exact: true });
const titles = async () => (await query<{ title: string }>(`SELECT title FROM calendar_items ORDER BY title`)).map((row) => row.title);

test('a parent adds an event, renames it and deletes it, and the history says so', async ({ page }) => {
    await openAs(page, 'Dana', '2468');

    await page.getByRole('button', { name: 'Add event' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Title').fill('Picnic');
    await dialog.getByRole('button', { name: /add event/i }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(event(page, 'Picnic')).toBeVisible();
    await expect.poll(titles).toEqual(['Picnic']);

    // A double click shows an event's details, and Edit opens the form.
    await event(page, 'Picnic').dblclick();
    await page.getByRole('dialog').getByRole('button', { name: /^edit/i }).click();
    await page.getByRole('dialog').getByLabel('Title').fill('Picnic in the park');
    await page.getByRole('dialog').getByRole('button', { name: /update event/i }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(event(page, 'Picnic in the park')).toBeVisible();
    await expect.poll(titles).toEqual(['Picnic in the park']);

    await event(page, 'Picnic in the park').dblclick();
    await page.getByRole('dialog').getByRole('button', { name: /^edit/i }).click();
    await page.getByRole('dialog').getByRole('button', { name: /delete event/i }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: /delete/i }).click();
    await expect(event(page, 'Picnic in the park')).toBeHidden();
    await expect.poll(titles).toEqual([]);

    await expect.poll(() => query(`SELECT action_type, actor_id FROM history_events WHERE domain = 'calendar' ORDER BY occurred_at`)).toEqual([
        { action_type: 'calendar_event_created', actor_id: DANA },
        { action_type: 'calendar_event_updated', actor_id: DANA },
        { action_type: 'calendar_event_deleted', actor_id: DANA },
    ]);
});

test('a kid sees the family\'s events, on the days they fall', async ({ page }) => {
    const today = new Date();
    const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const next = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    const dayAfter = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
    await query(`INSERT INTO calendar_items (id, title, start_date, end_date) VALUES (gen_random_uuid(), 'Swimming', $1, $2)`, [day, dayAfter]);

    await openAs(page, 'Eli');
    await expect(event(page, 'Swimming')).toBeVisible();
});
