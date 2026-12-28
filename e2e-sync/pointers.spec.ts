import { createHash } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { APP_URL, DANA, DEVICE_KEY, DISHES, ELI, FAY, query, resetFamily } from './support/family';
import { expectSynced, signInAs, signOut } from './support/session';

// Messages that point at something in the app, against the real sync service and message routes: written in a
// conversation or on the thing, and the way there and back.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SERIES = id(70);
const [CHAPTER_ONE, CHAPTER_TWO] = [id(71), id(72)];
const THREAD = id(80);
const message = (n: number) => id(1000 + n);

test.beforeEach(async () => {
    await resetFamily();
    await query(`INSERT INTO task_series (id, name, family_member_id, chore_id, start_date) VALUES ($1, 'Reading', $2, $3, '2026-01-01')`, [SERIES, ELI, DISHES]);
    const rest = Array.from({ length: 18 }, (_, index) => `('${id(200 + index)}', $3, 'Chapter ${index + 3}', ${index + 2}, 'not_started', 'not_started')`);
    await query(
        `INSERT INTO tasks (id, task_series_id, title, sort_order, workflow_state, last_active_state) VALUES
            ($1, $3, 'Chapter one', 0, 'in_progress', 'in_progress'), ($2, $3, 'Chapter two', 1, 'not_started', 'not_started'), ${rest.join(', ')}`,
        [CHAPTER_ONE, CHAPTER_TWO, SERIES]
    );
    await query(`INSERT INTO message_threads (id, thread_type, visibility, thread_key, title, created_by, latest_message_at, latest_message_author_id, latest_message_preview) VALUES ($1, 'direct', 'members', $2, 'Dana & Eli', $3, now(), $4, 'Line 60')`, [THREAD, `direct:${DANA}:${ELI}`, DANA, ELI]);
    for (const member of [DANA, ELI]) await query(`INSERT INTO message_thread_members (thread_id, family_member_id, last_read_at) VALUES ($1, $2, now())`, [THREAD, member]);
});

/** Sixty messages between Dana and Eli over the last two days, of which the twentieth is about a task. */
async function seedMessages() {
    const values = Array.from({ length: 60 }, (_, index) => `('${message(index + 1)}', '${THREAD}', '${index % 2 ? ELI : DANA}', 'Line ${index + 1}', now() - interval '${(60 - index) * 45} minutes')`);
    await query(`INSERT INTO messages (id, thread_id, author_id, body, created_at) VALUES ${values.join(',')}`);
    await query(`UPDATE messages SET about = $1, about_name = 'Chapter two', about_within = $2 WHERE id = $3`, [`task:${CHAPTER_TWO}`, [`series:${SERIES}`], message(20)]);
}

async function openAs(page: Page, name: string, pin?: string, path = `/messages?threadId=${THREAD}`) {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: APP_URL }]);
    await page.goto('/');
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await signInAs(page, name, pin);
    await expectSynced(page, { timeout: 30_000 });
    await page.goto(path);
}

const field = (page: Page) => page.getByRole('textbox', { name: 'Message', exact: true });
const said = (page: Page, text: string) => page.getByTestId('messages').getByTestId('message').filter({ hasText: text });
const aboutNext = (page: Page) => page.getByRole('group', { name: 'What it is about' });
const panel = (page: Page) => page.getByTestId('thing-panel');
const onThing = (page: Page) => panel(page).getByTestId('thing-messages').getByTestId('message');
/** Where the next message about the open thing is written. */
const thingField = (page: Page) => panel(page).getByRole('textbox', { name: 'Message about Chapter two' });
const abouts = () => query(`SELECT body, about, about_name FROM messages ORDER BY created_at`);

test.describe('with someone else there', () => {
    let otherDevice: Browser;
    let eli: Page;
    test.beforeEach(async ({ playwright, browserName }) => {
        otherDevice = await playwright[browserName].launch();
        eli = await (await otherDevice.newContext({ baseURL: APP_URL })).newPage();
        await openAs(eli, 'Eli');
        await expect(eli.getByRole('heading', { name: 'Dana', level: 2 })).toBeVisible({ timeout: 45_000 });
    });
    test.afterEach(() => otherDevice.close());

    test('a question about a task is answered about it with nothing chosen, and both are on the task for the two of them and nobody else', async ({ page: dana }) => {
        await openAs(dana, 'Dana', '2468');
        await expect(dana.getByRole('heading', { name: 'Eli', level: 2 })).toBeVisible({ timeout: 45_000 });

        await eli.getByRole('button', { name: 'Add something' }).click();
        await eli.getByRole('menuitem', { name: 'Something in the app' }).click();
        const picker = eli.getByRole('dialog', { name: 'Something in the app' });
        await picker.getByRole('textbox', { name: /Search/ }).fill('chapter two');
        await picker.getByRole('button', { name: /Chapter two/ }).click();
        await expect(aboutNext(eli)).toContainText('Chapter two');
        await field(eli).fill('Is it due today?');
        await field(eli).press('Enter');

        await expect(said(dana, 'Is it due today?').getByTestId('about')).toContainText('Chapter two');
        await expect(aboutNext(dana)).toContainText('Chapter two');
        await field(dana).fill('Tomorrow');
        await field(dana).press('Enter');
        await expect(said(eli, 'Tomorrow')).toHaveCount(1);
        // Of two in a row about the same thing, the first says so.
        await expect(said(eli, 'Tomorrow').getByTestId('about')).toHaveCount(0);
        expect(await abouts()).toEqual([
            { body: 'Is it due today?', about: `task:${CHAPTER_TWO}`, about_name: 'Chapter two' },
            { body: 'Tomorrow', about: `task:${CHAPTER_TWO}`, about_name: 'Chapter two' },
        ]);

        // On the task, for each of them.
        await said(dana, 'Is it due today?').getByRole('button', { name: 'About Chapter two. Open it' }).click();
        await expect(onThing(dana)).toHaveText([/Is it due today\?/, /Tomorrow/]);
        await eli.goto(`/task-series/${SERIES}`);
        await eli.getByRole('button', { name: '2 messages about Chapter two' }).click();
        await expect(onThing(eli)).toHaveText([/Is it due today\?/, /Tomorrow/]);

        // And not for Fay, though she can open the task.
        await panel(eli).getByRole('button', { name: 'Close' }).click();
        await signOut(eli);
        await signInAs(eli, 'Fay', '1357');
        await eli.goto(`/task-series/${SERIES}`);
        await eli.getByRole('button', { name: 'Discuss this' }).click();
        await expect(panel(eli).getByText('Nobody has said anything about this yet.')).toBeVisible();
    });

    test('from the task it goes to exactly the people whose faces are on', async ({ page: dana }) => {
        await query(`INSERT INTO messages (id, thread_id, author_id, body, about, about_name, about_within) VALUES ($1, $2, $3, 'How far are you?', $4, 'Chapter two', $5)`, [message(1), THREAD, DANA, `task:${CHAPTER_TWO}`, [`series:${SERIES}`]]);
        await eli.goto(`/task-series/${SERIES}`);
        await eli.getByRole('button', { name: '1 message about Chapter two' }).click();
        const to = panel(eli).getByRole('group', { name: 'Who it goes to' });
        await expect(to.getByRole('checkbox', { name: 'Dana' })).toBeChecked();
        await expect(to.getByRole('checkbox', { name: 'Fay' })).not.toBeChecked();
        await thingField(eli).fill('Nearly done');
        await thingField(eli).press('Enter');
        await expect(onThing(eli).filter({ hasText: 'Nearly done' }).getByLabel('Sent', { exact: true })).toBeVisible();

        await to.getByRole('checkbox', { name: 'Dana' }).click();
        await to.getByRole('checkbox', { name: 'Fay' }).click();
        await thingField(eli).fill('Want to read it after me?');
        await thingField(eli).press('Enter');
        await expect(onThing(eli)).toHaveCount(3);
        await expect(panel(eli).getByText('You and Fay')).toBeVisible();
        await expect.poll(() => query(`SELECT m.body, array_agg(f.name ORDER BY f.name) AS people FROM messages m JOIN message_thread_members t ON t.thread_id = m.thread_id JOIN family_members f ON f.id = t.family_member_id GROUP BY m.id, m.body, m.created_at ORDER BY m.created_at`)).toEqual([
            { body: 'How far are you?', people: ['Dana', 'Eli'] },
            { body: 'Nearly done', people: ['Dana', 'Eli'] },
            { body: 'Want to read it after me?', people: ['Eli', 'Fay'] },
        ]);

        await openAs(dana, 'Dana', '2468');
        await expect(said(dana, 'Nearly done')).toBeVisible({ timeout: 45_000 });
        await expect(dana.getByText('Want to read it after me?')).toHaveCount(0);
    });
});

/** From a message to the page of the task it is about, and back to it, with an answer half written. */
async function thereAndBack(page: Page, other: string) {
    await expect(page.getByRole('heading', { name: other, level: 2 })).toBeVisible({ timeout: 45_000 });
    const asked = page.locator(`#message-${message(20)}`);
    await expect(async () => {
        await page.getByTestId('messages').evaluate((list) => list.scrollBy({ top: -600 }));
        await expect(asked).toBeInViewport({ timeout: 300 });
    }).toPass({ timeout: 30_000 });
    await field(page).fill('I was about to say');

    await asked.getByRole('button', { name: 'About Chapter two. Open it' }).click();
    await expect(onThing(page)).toHaveText([/Line 20/]);
    await panel(page).getByRole('button', { name: 'Open in Reading' }).click();
    await expect(page).toHaveURL(new RegExp(`/task-series/${SERIES}`));
    // It is scrolled to and flashed, once, and the address is the page's own again.
    await expect(page.getByTestId('pointed-out')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(`[data-thing="task:${CHAPTER_TWO}"]`)).toBeInViewport();
    await expect(page.getByTestId('pointed-out')).toHaveCount(0);
    expect(new URL(page.url()).search).toBe('');

    await page.getByRole('button', { name: `Back to ${other}` }).click();
    await expect(asked).toBeInViewport({ timeout: 30_000 });
    await expect(field(page)).toHaveValue('I was about to say');
    await expect(page.getByRole('button', { name: `Back to ${other}` })).toHaveCount(0);
}

test('from a message to its task and back, for a parent, whose page is the editor', async ({ page }) => {
    await seedMessages();
    await openAs(page, 'Dana', '2468');
    await thereAndBack(page, 'Eli');
    // What was open beside the conversation is again.
    await expect(panel(page)).toContainText('Chapter two');
});

test('from a message to its task and back, for a child on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 780 });
    await seedMessages();
    await openAs(page, 'Eli');
    await thereAndBack(page, 'Dana');
});

test('from a page to a message and back, and what a message is about is taken off, offered again and changed', async ({ page }) => {
    await seedMessages();
    await openAs(page, 'Eli', undefined, `/task-series/${SERIES}`);
    await page.getByRole('button', { name: '1 message about Chapter two' }).click();
    await onThing(page).getByText('Line 20').click();
    await expect(page.locator(`#message-${message(20)}`)).toBeInViewport({ timeout: 45_000 });
    await page.getByRole('button', { name: 'Back to Chapter two' }).click();
    await expect(onThing(page)).toHaveText([/Line 20/], { timeout: 30_000 });
    await page.goto(`/messages?threadId=${THREAD}`);

    // Long ago, so it is only offered.
    await expect(said(page, 'Line 60')).toBeVisible({ timeout: 45_000 });
    await aboutNext(page).getByRole('button', { name: /Chapter two/ }).click();
    await field(page).fill('Still on it');
    await aboutNext(page).getByRole('button', { name: 'Not about Chapter two' }).click();
    await field(page).press('Enter');
    await expect(said(page, 'Still on it').getByLabel('Sent', { exact: true })).toBeVisible();
    await expect(said(page, 'Still on it').getByTestId('about')).toHaveCount(0);

    const mine = said(page, 'Still on it');
    await mine.hover();
    await mine.getByRole('button', { name: 'More about this message' }).click();
    await page.getByRole('menuitem', { name: 'This is about…' }).click();
    await page.getByRole('dialog', { name: 'This is about…' }).getByRole('button', { name: /Chapter two/ }).click();
    await expect(mine.getByTestId('about')).toContainText('Chapter two');
    expect((await abouts()).at(-1)).toEqual({ body: 'Still on it', about: `task:${CHAPTER_TWO}`, about_name: 'Chapter two' });
});
