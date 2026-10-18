import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { DEVICE_KEY, DISHES, ELI, query, resetFamily } from './support/family';

// The task-series pages on PowerSync, in a real browser, against the real sync service: the manager, the review
// bins and a kid's own series.

const SERIES = '00000000-0000-4000-8000-000000000070';
const HANDED_IN = '00000000-0000-4000-8000-000000000071';
const NEXT = '00000000-0000-4000-8000-000000000072';

test.beforeEach(async () => {
    await resetFamily();
    await query(`INSERT INTO task_series (id, name, family_member_id, chore_id, start_date) VALUES ($1, 'Reading', $2, $3, '2026-01-01')`, [SERIES, ELI, DISHES]);
    await query(
        `INSERT INTO tasks (id, task_series_id, title, sort_order, workflow_state, last_active_state) VALUES
            ($1, $3, 'Chapter one', 0, 'needs_review', 'in_progress'), ($2, $3, 'Chapter two', 1, 'not_started', 'not_started')`,
        [HANDED_IN, NEXT, SERIES]
    );
    await query(`INSERT INTO task_updates (id, task_id, actor_id, affected_person_id, from_state, to_state, scheduled_for) VALUES (gen_random_uuid(), $1, $2, $2, 'in_progress', 'needs_review', '2026-01-01')`, [HANDED_IN, ELI]);
});

async function open(page: Page) {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: 'http://127.0.0.1:3210' }]);
    await page.goto('/');
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await expect(page.getByTestId('sync-badge')).toContainText('Up to date');
}

async function signInAs(page: Page, name: string, pin?: string) {
    await page.getByTestId('person-button').click();
    await page.getByTestId('person-option').filter({ hasText: name }).click();
    if (pin) {
        await page.getByTestId('pin-input').fill(pin);
        await page.getByTestId('pin-submit').click();
    }
    await expect(page.getByTestId('person-button')).toContainText(name);
}

const seriesNames = async () => (await query<{ name: string }>(`SELECT name FROM task_series ORDER BY name`)).map((row) => row.name);

test('a parent copies a series from the manager, opens the copy, and deletes it', async ({ page }) => {
    await open(page);
    await signInAs(page, 'Dana', '2468');
    await page.goto('/task-series');

    const card = page.getByRole('heading', { name: 'Reading', exact: true }).locator('xpath=ancestor::div[contains(@class, "border rounded-lg")][1]');
    await expect(card).toContainText('Assignee: Eli');
    await expect(card).toContainText('Activity: Dishes');
    await card.getByRole('button', { name: 'Duplicate' }).click();
    await expect(page).toHaveURL(/\/task-series\/[0-9a-f-]{36}$/);
    await expect.poll(seriesNames).toEqual(['Reading', 'Reading (copy)']);
    expect(await query(`SELECT t.title, t.workflow_state FROM tasks t JOIN task_series s ON s.id = t.task_series_id WHERE s.name = 'Reading (copy)' ORDER BY t.sort_order`)).toEqual([
        { title: 'Chapter one', workflow_state: 'not_started' },
        { title: 'Chapter two', workflow_state: 'not_started' },
    ]);

    await page.goto('/task-series');
    const copy = page.getByRole('heading', { name: 'Reading (copy)' }).locator('xpath=ancestor::div[contains(@class, "border rounded-lg")][1]');
    // The bin is an icon alone, as on the old page.
    await copy.locator('button:has(svg[class*="lucide-trash"])').click();
    await page.getByRole('button', { name: 'Delete', exact: true }).last().click();
    await expect.poll(seriesNames).toEqual(['Reading']);
});

test('a parent approves a hand-in from the review bins', async ({ page }) => {
    await open(page);
    await signInAs(page, 'Dana', '2468');
    await page.goto('/task-series/review?view=review');

    await expect(page.getByTestId(`quick-review-${HANDED_IN}`)).toBeVisible();
    await page.getByTestId(`quick-review-${HANDED_IN}`).getByRole('button', { name: 'Approve' }).click();
    await expect.poll(async () => (await query(`SELECT workflow_state FROM tasks WHERE id = $1`, [HANDED_IN]))[0]?.workflow_state).toBe('done');
    await expect(page.getByText('Nothing is waiting for you')).toBeVisible();
});

test('a kid sees their own series on My Task Series', async ({ page }) => {
    await open(page);
    await signInAs(page, 'Eli');
    await page.goto('/my-tasks');

    await expect(page.getByRole('heading', { name: "Eli's Task Series" })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Reading' })).toBeVisible();
});
