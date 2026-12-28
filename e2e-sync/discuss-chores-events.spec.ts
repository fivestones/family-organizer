import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { addDays, dayName } from '@family-organizer/data/chores/family-day';
import type { Day } from '@family-organizer/data';
import { choresSql } from '../test/utils/chore-seed';
import { APP_URL, DANA, DEVICE_KEY, DISHES, ELI, FAY, query, resetFamily } from './support/family';
import { expectSynced, signInAs } from './support/session';

// Talking about a chore or an event from the chore or the event itself, one time of it or every time, and the way from
// a message to it and back.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const THREAD = id(80);
const [TEETH, ROUTINE, SOCCER, FINAL] = [id(60), id(61), id(62), id(63)];
const now = new Date();
const TODAY: Day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

test.beforeEach(async () => {
    await resetFamily();
    await query(`INSERT INTO message_threads (id, thread_type, visibility, thread_key, title, created_by, latest_message_at, latest_message_author_id, latest_message_preview) VALUES ($1, 'direct', 'members', $2, 'Dana & Eli', $3, now(), $4, 'Hello')`, [THREAD, `direct:${DANA}:${ELI}`, DANA, ELI]);
    for (const member of [DANA, ELI]) await query(`INSERT INTO message_thread_members (thread_id, family_member_id, last_read_at) VALUES ($1, $2, now())`, [THREAD, member]);
});

async function openAs(page: Page, name: string, pin: string | undefined, path: string) {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: APP_URL }]);
    await page.goto('/');
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await signInAs(page, name, pin);
    await expectSynced(page, { timeout: 30_000 });
    await page.goto(path);
}
const say = (body: string, about: string, name: string, within: string[]) =>
    query(`INSERT INTO messages (id, thread_id, author_id, body, about, about_name, about_within) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6)`, [THREAD, ELI, body, about, name, within]);
const abouts = () => query(`SELECT body, about, about_name FROM messages ORDER BY created_at`);

const panel = (page: Page) => page.getByTestId('thing-panel');
const onThing = (page: Page) => panel(page).getByTestId('thing-messages').getByTestId('message');
const said = (page: Page, text: string) => page.getByTestId('messages').getByTestId('message').filter({ hasText: text });
const lightOn = async (page: Page, address: string) => {
    await expect(page.getByTestId('pointed-out')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(`[data-thing="${address}"]:visible`).first()).toBeInViewport();
    await expect(page.getByTestId('pointed-out')).toHaveCount(0);
    expect(new URL(page.url()).search).toBe('');
};

test('a chore is talked about from its own details, for the day or for every time, and led back to from the message', async ({ page }) => {
    await openAs(page, 'Dana', '2468', '/chores');
    await page.getByRole('button', { name: 'Dishes', exact: true }).locator('visible=true').first().click();
    await page.getByRole('dialog', { name: 'Dishes' }).getByRole('button', { name: 'Discuss this' }).click();
    await expect(panel(page)).toContainText('Eli and Fay');
    await expect(panel(page).getByTestId('chore-view')).toContainText('Not completed yet');
    await expect(panel(page).getByRole('radio', { name: 'This time' })).toBeChecked();
    await panel(page).getByRole('checkbox', { name: 'Eli' }).click();
    const field = panel(page).getByRole('textbox', { name: 'Message about Dishes' });
    await field.fill('Can you do them before dinner?');
    await field.press('Enter');
    await expect(onThing(page)).toHaveText([/Can you do them before dinner\?/]);

    // Every time shows what was said about each day, with which day that was. What is written there is about the chore.
    await panel(page).getByRole('radio', { name: /Every time/ }).click();
    await expect(onThing(page).filter({ hasText: 'before dinner' }).getByTestId('about')).toContainText(dayName(TODAY, 'short'));
    await expect(panel(page).getByRole('checkbox', { name: 'Eli' })).toBeChecked();
    await field.fill('The pans too, always');
    await field.press('Enter');
    await expect(onThing(page)).toHaveCount(2);
    await expect.poll(abouts).toEqual([
        { body: 'Can you do them before dinner?', about: `chore_on:${DISHES}.${TODAY}`, about_name: 'Dishes' },
        { body: 'The pans too, always', about: `chore:${DISHES}`, about_name: 'Dishes' },
    ]);
    await panel(page).getByRole('button', { name: 'Close' }).click();
    await page.keyboard.press('Escape');
    // The row counts what is about this day.
    await expect(page.getByRole('button', { name: '1 message about Dishes' }).locator('visible=true')).toBeVisible();

    await page.goto(`/messages?threadId=${THREAD}`);
    await expect(said(page, 'before dinner').getByTestId('about')).toContainText(`${dayName(TODAY, 'short')} · Eli and Fay`, { timeout: 45_000 });
    await expect(said(page, 'The pans too').getByTestId('about')).toContainText('Every time');
    await said(page, 'before dinner').getByRole('button', { name: 'About Dishes. Open it' }).click();
    await panel(page).getByRole('button', { name: 'Open in Chores' }).click();
    await lightOn(page, `chore_on:${DISHES}.${TODAY}`);
    await page.getByRole('button', { name: 'Back to Eli' }).click();
    await expect(said(page, 'before dinner')).toBeVisible({ timeout: 30_000 });
});

test('a link to a chore opens the day it is about, and the routine or the list of what is done that has it put away', async ({ page }) => {
    const day = addDays(TODAY, -3);
    await query(choresSql([{ id: TEETH, title: 'Brush teeth', startDate: '2026-01-01', rrule: 'FREQ=DAILY', people: [ELI], columns: { hide_from_day_list: true, sort_order: 3 } }]));
    await query(`INSERT INTO routines (id, name) VALUES ($1, 'Morning')`, [ROUTINE]);
    await query(`INSERT INTO routine_steps (routine_id, chore_id, position) VALUES ($1, $2, 0)`, [ROUTINE, TEETH]);
    for (const member of [ELI, FAY]) await query(`INSERT INTO chore_completions (id, chore_id, completed_by, date_due, completed_at) VALUES (gen_random_uuid(), $1, $2, $3, now())`, [DISHES, member, day]);
    await say('I was sick', `chore_on:${TEETH}.${day}`, 'Brush teeth', [`chore:${TEETH}`, 'all:chores']);
    await say('We did these', `chore_on:${DISHES}.${day}`, 'Dishes', [`chore:${DISHES}`, 'all:chores']);

    for (const [text, name, chore] of [['I was sick', 'Brush teeth', TEETH], ['We did these', 'Dishes', DISHES]]) {
        if (chore === TEETH) await openAs(page, 'Dana', '2468', `/messages?threadId=${THREAD}`);
        else await page.goto(`/messages?threadId=${THREAD}`);
        await expect(said(page, text!).getByTestId('about')).toContainText(`${dayName(day, 'short')}`, { timeout: 45_000 });
        await said(page, text!).getByRole('button', { name: `About ${name}. Open it` }).click();
        await panel(page).getByRole('button', { name: 'Open in Chores' }).click();
        await lightOn(page, `chore_on:${chore}.${day}`);
    }
    // A step's name opens it, with what was said on it.
    await page.getByRole('button', { name: /^Morning/ }).click();
    await page.getByRole('button', { name: 'Brush teeth', exact: true }).click();
    await expect(onThing(page)).toHaveText([/I was sick/]);
});

test('one date of an event is talked about by a child, and changed by a parent beside the conversation', async ({ page, browser }) => {
    const date = addDays(TODAY, 1);
    const start = addDays(date, -14);
    await query(`INSERT INTO calendar_items (id, title, start_date, end_date, rrule) VALUES ($1, 'Soccer', $2, $3, 'FREQ=WEEKLY')`, [SOCCER, start, addDays(start, 1)]);
    await openAs(page, 'Eli', undefined, '/calendar');
    await page.locator(`[data-thing="event_on:${SOCCER}.${date}"]`).dblclick();
    await page.getByRole('dialog', { name: 'Soccer' }).getByRole('button', { name: 'Discuss this' }).click();
    await expect(panel(page).getByTestId('event-view')).toBeVisible();
    await expect(panel(page).getByRole('button', { name: 'Edit Event' })).toHaveCount(0);
    await panel(page).getByRole('checkbox', { name: 'Dana' }).click();
    const field = panel(page).getByRole('textbox', { name: 'Message about Soccer' });
    await field.fill('Can Gus come to this one?');
    await field.press('Enter');
    await expect.poll(abouts).toEqual([{ body: 'Can Gus come to this one?', about: `event_on:${SOCCER}.${date}`, about_name: 'Soccer' }]);

    const dana = await (await browser.newContext({ baseURL: APP_URL })).newPage();
    await openAs(dana, 'Dana', '2468', `/messages?threadId=${THREAD}`);
    const label = said(dana, 'Can Gus come').getByTestId('about');
    await expect(label).toContainText(dayName(date, 'short'), { timeout: 45_000 });
    await label.getByRole('button').click();
    await panel(dana).getByRole('button', { name: 'Edit Event' }).click();
    const form = dana.getByRole('dialog', { name: 'Edit calendar event' });
    await form.evaluate((element) => Promise.all(element.getAnimations().map(({ finished }) => finished)));
    await form.getByLabel('Title').fill('Soccer with Gus');
    await form.getByRole('button', { name: /update event/i }).click();
    await dana.getByRole('button', { name: 'Only this event' }).click();
    // The date has an event of its own now, and is still what the message is about.
    await expect(label).toContainText('Soccer with Gus');
    await expect(panel(dana).getByRole('heading', { name: 'Soccer with Gus' })).toBeVisible();
    await expect(onThing(dana)).toHaveCount(1);
    await expect.poll(() => query(`SELECT title FROM calendar_items ORDER BY title`)).toEqual([{ title: 'Soccer' }, { title: 'Soccer with Gus' }]);

    await panel(dana).getByRole('button', { name: 'Show on the calendar' }).click();
    await expect(dana).toHaveURL(/\/calendar/);
    await lightOn(dana, `event_on:${SOCCER}.${date}`);
    await dana.getByRole('button', { name: 'Back to Eli' }).click();
    await expect(said(dana, 'Can Gus come')).toBeVisible({ timeout: 30_000 });
    await dana.context().close();
});

test('a link to an event months away takes the calendar there', async ({ page }) => {
    const date = addDays(TODAY, 200);
    await query(`INSERT INTO calendar_items (id, title, start_date, end_date) VALUES ($1, 'Camp', $2, $3)`, [FINAL, date, addDays(date, 3)]);
    await say('What do I pack?', `event:${FINAL}`, 'Camp', ['all:calendar']);
    await openAs(page, 'Eli', undefined, `/messages?threadId=${THREAD}`);
    await expect(said(page, 'What do I pack?')).toBeVisible({ timeout: 45_000 });
    await said(page, 'What do I pack?').getByRole('button', { name: 'About Camp. Open it' }).click();
    await expect(panel(page).getByRole('radio')).toHaveCount(0);
    await panel(page).getByRole('button', { name: 'Show on the calendar' }).click();
    await lightOn(page, `event:${FINAL}`);
});
