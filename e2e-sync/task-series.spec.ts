import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { APP_URL, DANA, DEVICE_KEY, DISHES, ELI, query, resetFamily } from './support/family';
import { signInAs } from './support/session';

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
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: APP_URL }]);
    await page.goto('/');
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await expect(page.getByTestId('sync-badge')).toContainText('Synced');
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

test('a kid goes on from what they handed in when a parent asks for changes, and does not lose it by leaving', async ({ page }) => {
    const FIELD = '00000000-0000-4000-8000-000000000075';
    await query(`INSERT INTO task_response_fields (id, task_id, type, label, required) VALUES ($1, $2, 'rich_text', 'What happened?', true)`, [FIELD, HANDED_IN]);
    await query(`INSERT INTO task_response_field_values (id, update_id, field_id, rich_text_content) SELECT gen_random_uuid(), id, $1, '<p>A boat</p>' FROM task_updates`, [FIELD]);
    await query(
        `INSERT INTO task_updates (id, task_id, actor_id, affected_person_id, reply_to_id, from_state, to_state, note, scheduled_for, created_at)
            SELECT gen_random_uuid(), task_id, $1, $2, id, 'needs_review', 'in_progress', 'And then?', '2026-01-01', created_at + interval '1 second' FROM task_updates`,
        [DANA, ELI]
    );
    await query(`UPDATE tasks SET workflow_state = 'in_progress' WHERE id = $1`, [HANDED_IN]);
    const handedIn = async () => (await query(`SELECT v.rich_text_content FROM task_response_field_values v JOIN task_updates u ON u.id = v.update_id WHERE u.to_state = 'needs_review' ORDER BY u.created_at`)).map((row) => row.rich_text_content);

    await open(page);
    await signInAs(page, 'Eli');
    await page.goto(`/tasks?member=${ELI}`);
    const answer = page.locator('.response-editor-content').first();
    await expect(answer).toHaveText('A boat');
    await answer.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' and a storm');
    await page.reload();
    await expect(answer).toHaveText('A boat and a storm');

    await page.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect.poll(handedIn).toEqual(['<p>A boat</p>', '<p>A boat and a storm</p>']);
    expect(await query(`SELECT 1 FROM write_refusals`)).toEqual([]);
});

test('a kid sees their own series on My Task Series', async ({ page }) => {
    await open(page);
    await signInAs(page, 'Eli');
    await page.goto('/my-tasks');

    await expect(page.getByRole('heading', { name: 'My Task Series' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Reading' })).toBeVisible();
});

test('a kid who has done today’s tasks does tomorrow’s from the chore, and puts them back', async ({ page }) => {
    const [BREAK, LAST] = ['00000000-0000-4000-8000-000000000073', '00000000-0000-4000-8000-000000000074'];
    // One task to a day: Chapter one is done today, and Chapter two is tomorrow's.
    await query(`UPDATE task_series SET work_ahead_allowed = true WHERE id = $1`, [SERIES]);
    await query(`UPDATE tasks SET workflow_state = 'not_started', last_active_state = 'not_started' WHERE id = $1`, [HANDED_IN]);
    await query(`UPDATE tasks SET sort_order = 2 WHERE id = $1`, [NEXT]);
    await query(`INSERT INTO tasks (id, task_series_id, title, sort_order, is_day_break) VALUES ($1, $3, '', 1, true), ($2, $3, 'Chapter three', 4, false)`, [BREAK, LAST, SERIES]);
    const pulled = async () => (await query<{ pull_forward_count: number }>(`SELECT pull_forward_count FROM task_series WHERE id = $1`, [SERIES]))[0]!.pull_forward_count;

    await open(page);
    await signInAs(page, 'Eli');
    await page.goto('/chores');
    const chore = page.getByRole('listitem').filter({ hasText: 'Dishes' }).first();
    await expect(chore.getByRole('link', { name: 'Chapter one' })).toBeVisible();
    const offer = page.getByTestId(`pull-forward-${SERIES}`);
    await expect(offer).toHaveCount(0);

    await chore.locator('div:has(> a:text-is("Chapter one")) input[type="checkbox"]').click();
    await expect(offer).toContainText('That’s everything for today.');
    await offer.getByRole('button', { name: 'Do tomorrow’s tasks today' }).click();
    await expect(offer).toContainText('Tomorrow’s tasks are part of today now.');
    await expect(chore.getByRole('link', { name: 'Chapter two' })).toBeVisible();
    await expect.poll(pulled).toBe(1);
    // The server took it from a kid.
    expect(await query(`SELECT 1 FROM write_refusals`)).toEqual([]);
    expect(await query(`SELECT actor_id FROM history_events WHERE action_type = 'task_series_pull_forward'`)).toEqual([{ actor_id: ELI }]);

    await offer.getByRole('button', { name: 'Put them back' }).click();
    await expect.poll(pulled).toBe(0);
    await expect(chore.getByRole('link', { name: 'Chapter one' })).toBeVisible();

    // The same on the page for tasks.
    await page.goto('/tasks');
    await page.getByTestId(`pull-forward-${SERIES}`).getByRole('button', { name: 'Do tomorrow’s tasks today' }).click();
    await expect.poll(pulled).toBe(1);
});
