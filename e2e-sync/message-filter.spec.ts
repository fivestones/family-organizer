import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { APP_URL, DANA, DEVICE_KEY, DISHES, ELI, query, resetFamily } from './support/family';
import { expectSynced, signInAs } from './support/session';

// Narrowing a conversation down to what was said about something, against the real sync service.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [SERIES, CHAPTER_ONE, PAGE_ONE, CHAPTER_TWO, THREAD] = [70, 71, 72, 73, 80].map(id);
const message = (n: number) => id(100_000 + n);

test.beforeEach(async () => {
    await resetFamily();
    await query(`INSERT INTO task_series (id, name, family_member_id, chore_id, start_date) VALUES ($1, 'Reading', $2, $3, '2026-01-01')`, [SERIES, ELI, DISHES]);
    await query(
        `INSERT INTO tasks (id, task_series_id, parent_task_id, title, sort_order, indentation_level, workflow_state, last_active_state) VALUES
            ($1, $4, NULL, 'Chapter one', 0, 0, 'not_started', 'not_started'), ($2, $4, $1, 'Page one', 1, 1, 'not_started', 'not_started'), ($3, $4, NULL, 'Chapter two', 2, 0, 'not_started', 'not_started')`,
        [CHAPTER_ONE, PAGE_ONE, CHAPTER_TWO, SERIES]
    );
    await query(`INSERT INTO message_threads (id, thread_type, visibility, thread_key, title, created_by, latest_message_at, latest_message_author_id, latest_message_preview) VALUES ($1, 'direct', 'members', $2, 'Dana & Eli', $3, now(), $4, 'Hello')`, [THREAD, `direct:${DANA}:${ELI}`, DANA, ELI]);
    for (const member of [DANA, ELI]) await query(`INSERT INTO message_thread_members (thread_id, family_member_id, last_read_at) VALUES ($1, $2, now())`, [THREAD, member]);
});

/** So many messages, a minute apart, Dana's and Eli's in turn, and what some of them are about. */
async function say(count: number, abouts: Record<number, string>) {
    await query(
        `INSERT INTO messages (id, thread_id, author_id, body, created_at)
         SELECT ('00000000-0000-4000-8000-' || lpad((100000 + n)::text, 12, '0'))::uuid, $1, CASE WHEN n % 2 = 0 THEN $2::uuid ELSE $3::uuid END, 'Line ' || n, now() - ($4 - n) * interval '1 minute' FROM generate_series(1, $4::int) AS n`,
        [THREAD, ELI, DANA, count]
    );
    const names: Record<string, [name: string, within: string[]]> = {
        [`series:${SERIES}`]: ['Reading', ['all:tasks']],
        [`task:${CHAPTER_ONE}`]: ['Chapter one', [`series:${SERIES}`, 'all:tasks']],
        [`task:${PAGE_ONE}`]: ['Page one', [`task:${CHAPTER_ONE}`, `series:${SERIES}`, 'all:tasks']],
        [`task:${CHAPTER_TWO}`]: ['Chapter two', [`series:${SERIES}`, 'all:tasks']],
        'all:calendar': ['The calendar', []],
    };
    for (const [n, about] of Object.entries(abouts)) await query(`UPDATE messages SET about = $1, about_name = $2, about_within = $3 WHERE id = $4`, [about, ...names[about], message(Number(n))]);
}

async function openAs(page: Page, name: string, pin?: string) {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: APP_URL }]);
    await page.goto('/');
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await signInAs(page, name, pin);
    await expectSynced(page, { timeout: 45_000 });
    await page.goto(`/messages?threadId=${THREAD}`);
    await expect(page.getByTestId('messages').getByTestId('message').last()).toBeVisible({ timeout: 45_000 });
}

const shown = (page: Page) => page.getByTestId('messages').getByTestId('message');
const at = (page: Page, n: number) => page.locator(`#message-${message(n)}`);
const panel = (page: Page) => page.getByRole('region', { name: 'Show messages about' });
const bar = (page: Page) => page.getByRole('group', { name: 'Filter', exact: true });
const step = (page: Page, name: string) => panel(page).getByRole('button', { name: new RegExp(`^${name}, \\d`) });

test('each step shows as many messages as it says, with what is in it and without', async ({ page }) => {
    await say(24, { 3: `series:${SERIES}`, 5: `task:${CHAPTER_ONE}`, 8: `task:${PAGE_ONE}`, 11: `task:${PAGE_ONE}`, 14: `task:${CHAPTER_TWO}`, 17: 'all:calendar' });
    await openAs(page, 'Eli');

    // A label that is held opens it on what that message is about.
    await at(page, 11).getByTestId('about').click({ button: 'right' });
    await expect(step(page, 'Page one')).toHaveAttribute('aria-pressed', 'true');
    await expect(shown(page)).toHaveCount(2);

    const steps = ['Page one', 'Chapter one', 'Reading', 'All task series', 'Anything in the app', 'All messages'];
    for (const [isOn, counts] of [[true, [2, 3, 5, 5, 6, 24]], [false, [2, 1, 1, 0, 6, 24]]] as const) {
        await panel(page).getByRole('checkbox', { name: 'Include everything in it' }).setChecked(isOn);
        for (const name of steps) {
            const count = counts[steps.indexOf(name)];
            const each = step(page, name);
            await expect(each).toHaveAccessibleName(`${name}, ${count} message${count === 1 ? '' : 's'}`);
            await each.click();
            await expect(shown(page)).toHaveCount(count);
        }
    }
    // One person's, and then from the beginning with nothing chosen.
    await panel(page).getByRole('checkbox', { name: 'Include everything in it' }).check();
    await step(page, 'Reading').click();
    await panel(page).getByRole('combobox', { name: 'From' }).selectOption({ label: 'Dana' });
    await expect(shown(page)).toHaveCount(3);
    await panel(page).getByRole('button', { name: 'Something else' }).click();
    await step(page, 'Calendar').click();
    await expect(shown(page)).toHaveText([/Line 17/]);
    await panel(page).getByRole('button', { name: 'Show 1 message' }).click();
    await expect(panel(page)).toHaveCount(0);

    // What is sent about something else is not lost behind it.
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Nothing to do with it');
    await page.getByRole('textbox', { name: 'Message', exact: true }).press('Enter');
    await expect(bar(page)).toHaveCount(0);
    await expect(shown(page).filter({ hasText: 'Nothing to do with it' })).toBeVisible();
});

test('it is the same after going to a task and coming back', async ({ page }) => {
    await say(40, { 5: `task:${CHAPTER_ONE}`, 20: `task:${CHAPTER_TWO}` });
    await openAs(page, 'Eli');
    await page.getByRole('button', { name: 'Filter this conversation' }).click();
    await step(page, 'Task series').click();
    await panel(page).getByRole('button', { name: 'Show 2 messages' }).click();
    await at(page, 5).getByRole('button', { name: 'About Chapter one. Open it' }).click();
    await page.getByTestId('thing-panel').getByRole('button', { name: 'Open in Reading' }).click();
    await expect(page).toHaveURL(new RegExp(`/task-series/${SERIES}`));
    await page.getByRole('button', { name: 'Back to Dana' }).click();
    await expect(bar(page)).toContainText('All task series · 2 messages', { timeout: 30_000 });
    await expect(shown(page)).toHaveCount(2);
});

test('in a conversation of 5,000 it is quick, and goes to each match, however far back', async ({ page, browserName }) => {
    test.setTimeout(150_000);
    await say(5000, { 40: `task:${CHAPTER_ONE}`, 2500: `task:${CHAPTER_TWO}`, 4100: `task:${PAGE_ONE}`, 4990: `series:${SERIES}` });
    await openAs(page, 'Dana', '2468');
    const timed = async (what: string, act: () => Promise<void>) => {
        const from = Date.now();
        await act();
        test.info().annotations.push({ type: 'took', description: `${browserName}: ${what} ${Date.now() - from} ms` });
    };
    await timed('opening it with its counts', async () => {
        await page.getByRole('button', { name: 'Filter this conversation' }).click();
        await expect(step(page, 'All messages')).toHaveAccessibleName('All messages, 5,000 messages');
    });
    await timed('showing only the matches', async () => {
        await step(page, 'Task series').click();
        await expect(shown(page)).toHaveCount(4);
    });

    // Among everything else that was said, the latest first and then back through them.
    await panel(page).getByRole('button', { name: 'In the conversation' }).click();
    await panel(page).getByRole('button', { name: 'Show 4 messages' }).click();
    for (const [place, n] of [[4, 4990], [3, 4100], [2, 2500], [1, 40]]) {
        await expect(bar(page)).toContainText(`${place} of 4`);
        await timed(`to the match ${5000 - n} back`, () => expect(at(page, n)).toBeInViewport({ timeout: 60_000 }));
        await expect(page.getByTestId('messages').getByText(`Line ${n - 1}`, { exact: true })).toHaveCount(1);
        if (place > 1) await bar(page).getByRole('button', { name: 'The match before' }).click();
    }
    await expect(bar(page).getByRole('button', { name: 'The match before' })).toBeDisabled();
    await bar(page).getByRole('button', { name: 'The match after' }).click();
    await expect(at(page, 2500)).toBeInViewport({ timeout: 30_000 });
    for (const { description } of test.info().annotations) console.log(description);
});
