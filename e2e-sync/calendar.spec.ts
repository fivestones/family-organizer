import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { APP_URL, DANA, DEVICE_KEY, query, resetFamily } from './support/family';
import { signInAs } from './support/session';

// The calendar on PowerSync, in a real browser, against the real sync service.

test.beforeEach(async () => {
    await resetFamily();
});

async function openAs(page: Page, name: string, pin?: string) {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: APP_URL }]);
    await page.goto('/');
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await expect(page.getByTestId('sync-badge')).toContainText('Synced');
    await signInAs(page, name, pin);
    await page.goto('/calendar');
    await expect(page.locator('table').first()).toBeVisible();
}

/** From an event's details to its form, once that has finished opening: WebKit puts one that is still growing back at its top. */
async function openForm(page: Page) {
    await page.getByRole('dialog').getByRole('button', { name: /^edit/i }).click();
    await page.getByRole('dialog', { name: 'Edit calendar event' }).evaluate((form) => Promise.all(form.getAnimations().map(({ finished }) => finished)));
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
    await openForm(page);
    await page.getByRole('dialog').getByLabel('Title').fill('Picnic in the park');
    await page.getByRole('dialog').getByRole('button', { name: /update event/i }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(event(page, 'Picnic in the park')).toBeVisible();
    await expect.poll(titles).toEqual(['Picnic in the park']);

    await event(page, 'Picnic in the park').dblclick();
    await openForm(page);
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

// West of UTC the calendar drew each date of a repeating all-day event a day early, and Home knew only its first.
test.describe('in Chicago', () => {
    test.use({ timezoneId: 'America/Chicago' });

    test('a repeating event is on each of its dates, on the calendar and coming up on Home', async ({ page }) => {
        // Tuesday, November 10. The lesson is at 4 PM, which was 21:00 in UTC until the clocks went back on November 1.
        await page.clock.setFixedTime(new Date('2026-11-10T18:00:00Z'));
        await query(`INSERT INTO calendar_items (id, title, start_date, end_date, rrule) VALUES (gen_random_uuid(), 'Trash day', '2026-10-05', '2026-10-06', 'FREQ=WEEKLY;BYDAY=MO')`);
        await query(`INSERT INTO calendar_items (id, title, starts_at, ends_at, time_zone, rrule, exdates)
            VALUES (gen_random_uuid(), 'Piano', '2026-10-08T21:00:00Z', '2026-10-08T22:00:00Z', 'America/Chicago', 'FREQ=WEEKLY', ARRAY['2026-11-19T16:00:00'])`);

        await openAs(page, 'Eli');
        const on = (day: string) => page.locator(`[data-calendar-cell-date="${day}"]`);
        await expect(on('2026-11-16').getByText('Trash day', { exact: true })).toBeVisible();
        await expect(on('2026-11-15').getByText('Trash day', { exact: true })).toHaveCount(0);
        await expect(on('2026-11-12').getByText('Piano', { exact: true })).toBeVisible();
        await expect(on('2026-11-19').getByText('Piano', { exact: true })).toHaveCount(0);

        await page.goto('/');
        await expect(page.getByText('Thu, Nov 12, 4:00 PM')).toBeVisible();
        await expect(page.getByText('Mon, Nov 16 · All day')).toBeVisible();
    });

    /** A lesson each Thursday from October 8 at 4 PM, which was 21:00 in UTC until the clocks went back on November 1. */
    const addPiano = () => query(`INSERT INTO calendar_items (id, title, starts_at, ends_at, time_zone, rrule) VALUES (gen_random_uuid(), 'Piano', '2026-10-08T21:00:00Z', '2026-10-08T22:00:00Z', 'America/Chicago', 'FREQ=WEEKLY')`);
    const lessons = () => query(`SELECT title, to_char(starts_at AT TIME ZONE 'America/Chicago', 'YYYY-MM-DD HH24:MI') AS starts, rrule FROM calendar_items ORDER BY starts_at`);
    const on = (page: Page, day: string, title: string) => page.locator(`[data-calendar-cell-date="${day}"]`).getByText(title, { exact: true });
    const edit = async (page: Page, day: string, title: string) => {
        await on(page, day, title).dblclick();
        await openForm(page);
    };
    const choices = (page: Page) => page.getByRole('dialog', { name: /Repeating Event$/ });

    test('a repeating event is changed on the dates that are chosen', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-11-10T18:00:00Z'));
        await addPiano();
        await openAs(page, 'Dana', '2468');

        // From one date on: the dates before it keep what they were, and those after it their time through the change of clocks.
        await edit(page, '2026-11-19', 'Piano');
        await page.getByLabel('Title').fill('Violin');
        await page.getByRole('button', { name: /update event/i }).click();
        await expect(choices(page).getByRole('button')).toContainText([/^Only this event/, /^This and following events/, /^All events/, /^Cancel/]);
        await choices(page).getByRole('button', { name: 'This and following events' }).click();
        await expect(on(page, '2026-11-26', 'Violin')).toBeVisible();
        await expect(on(page, '2026-11-12', 'Piano')).toBeVisible();
        await expect.poll(lessons).toEqual([
            { title: 'Piano', starts: '2026-10-08 16:00', rrule: expect.stringMatching(/^FREQ=WEEKLY;UNTIL=2026111[2-9]/) },
            { title: 'Violin', starts: '2026-11-19 16:00', rrule: 'FREQ=WEEKLY' },
        ]);

        // One date alone, with the Delete key.
        await on(page, '2026-11-26', 'Violin').click();
        await page.keyboard.press('Delete');
        await choices(page).getByRole('button', { name: 'Only this event' }).click();
        await expect(on(page, '2026-11-26', 'Violin')).toHaveCount(0);
        await expect(on(page, '2026-12-03', 'Violin')).toBeVisible();

        // How it repeats is never for one date alone.
        await edit(page, '2026-11-19', 'Violin');
        await page.locator('#repeatMode').selectOption('never');
        await page.getByRole('button', { name: /update event/i }).click();
        await expect(on(page, '2026-12-03', 'Violin')).toHaveCount(0);
        await expect(on(page, '2026-11-19', 'Violin')).toBeVisible();
        await expect.poll(async () => (await lessons()).map((row) => row.rrule)).toEqual([expect.stringContaining('UNTIL='), null]);
    });

    test('a repeating event is dragged to another day', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-11-10T18:00:00Z'));
        await addPiano();
        await openAs(page, 'Dana', '2468');

        await on(page, '2026-11-12', 'Piano').dragTo(page.locator('[data-calendar-cell-date="2026-11-13"]'));
        await expect(choices(page)).toBeVisible();
        await choices(page).getByRole('button', { name: 'Only this event' }).click();
        await expect(on(page, '2026-11-13', 'Piano')).toBeVisible();
        await expect(on(page, '2026-11-12', 'Piano')).toHaveCount(0);
        await expect(on(page, '2026-11-19', 'Piano')).toBeVisible();
        await expect.poll(lessons).toEqual([
            { title: 'Piano', starts: '2026-10-08 16:00', rrule: 'FREQ=WEEKLY' },
            { title: 'Piano', starts: '2026-11-13 16:00', rrule: null },
        ]);

        // The date changed by itself moves without a question.
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await on(page, '2026-11-13', 'Piano').dragTo(page.locator('[data-calendar-cell-date="2026-11-14"]'));
        await expect(on(page, '2026-11-14', 'Piano')).toBeVisible();
        await expect.poll(async () => (await lessons())[1].starts).toBe('2026-11-14 16:00');
    });

    test('an event is added in plain words', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-11-10T18:00:00Z'));
        await openAs(page, 'Dana', '2468');
        await page.getByRole('button', { name: 'Add event' }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel('Describe the event').fill('Friday club for Eli every thu 4-5:30pm #Music');
        await dialog.getByRole('button', { name: 'Leave “Friday” as words' }).click();
        await expect(dialog.getByRole('list', { name: 'Read from your words' }).getByRole('button')).toHaveText(['for Eli', 'every thu', '4-5:30pm', '#Music']);
        await expect(dialog.getByLabel('Title')).toHaveValue('Friday club');
        await expect(dialog.getByLabel('Start Date')).toHaveValue('2026-11-12');
        await expect(dialog.getByLabel('Start Time')).toHaveValue('16:00');
        await expect(dialog.getByLabel('End Time')).toHaveValue('17:30');
        await expect(dialog.locator('#repeatMode')).toHaveValue('weekly');
        await expect(dialog.getByRole('checkbox', { name: 'Eli' })).toBeChecked();

        // What is changed by hand stays while the words say the same of it.
        await dialog.getByLabel('End Time').fill('18:00');
        await dialog.getByLabel('Describe the event').press('End');
        await dialog.getByLabel('Describe the event').pressSequentially(' #Fun');
        await expect(dialog.getByLabel('End Time')).toHaveValue('18:00');
        await dialog.getByLabel('Describe the event').press('Enter');
        await expect(page.getByRole('dialog')).toBeHidden();
        await expect(on(page, '2026-11-19', 'Friday club')).toBeVisible();
        await expect.poll(lessons).toEqual([{ title: 'Friday club', starts: '2026-11-12 16:00', rrule: 'FREQ=WEEKLY;BYDAY=TH' }]);
        await expect.poll(() => query(`SELECT name FROM calendar_tags ORDER BY name`)).toEqual([{ name: 'Fun' }, { name: 'Music' }]);

        // Two of the days of the week that its fields cannot say, and a date it is not on.
        await page.getByRole('button', { name: 'Add event' }).click();
        await expect(dialog.getByLabel('Describe the event')).toHaveAttribute('placeholder', /\w/);
        await dialog.getByLabel('Describe the event').fill('Eli has practice every 3 days at 5pm but not on sunday');
        await expect(dialog.getByLabel('Title')).toHaveValue('Practice');
        await expect(dialog.getByRole('checkbox', { name: 'Eli' })).toBeChecked();
        await expect(dialog.locator('#repeatMode').locator('option:checked')).toHaveText('Every 3 days, but not on Sunday');
        await dialog.getByLabel('Describe the event').fill('Eli has practice every thursday at 5pm except nov 19');
        await dialog.getByLabel('Describe the event').press('Enter');
        await expect(page.getByRole('dialog')).toBeHidden();
        await expect(on(page, '2026-11-26', 'Practice')).toBeVisible();
        await expect(on(page, '2026-11-12', 'Practice')).toBeVisible();
        await expect(on(page, '2026-11-19', 'Practice')).toHaveCount(0);
    });
});

test.describe('Nepali dates', () => {
    test.use({ timezoneId: 'Asia/Kathmandu' });
    const on = (page: Page, day: string, title: string) => page.locator(`[data-calendar-cell-date="${day}"]`).getByText(title, { exact: true });
    const kept = () => query(`SELECT title, to_char(start_date, 'YYYY-MM-DD') AS start, nepali_start, rrule FROM calendar_items ORDER BY title`);

    test('an event keeps to the date of the calendar it was chosen in', async ({ page }) => {
        // Kartik 24, 2083.
        await page.clock.setFixedTime(new Date('2026-11-10T06:00:00Z'));
        await openAs(page, 'Dana', '2468');
        await page.getByRole('button', { name: 'Add event' }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel('Title').fill('Puja');
        await expect(dialog.getByLabel('Nepali month')).toHaveValue('6');
        await expect(dialog.getByRole('radio', { name: 'Nov 10' })).toBeChecked();
        await dialog.getByLabel('Nepali month').selectOption('7');
        await dialog.getByLabel('Nepali day').selectOption('1');
        await expect(dialog.getByLabel('Start Date')).toHaveValue('2026-11-17');
        await expect(dialog.getByRole('radio', { name: 'मंसिर १' })).toBeChecked();
        // Every week is the same in any calendar, and every year is not.
        await dialog.locator('#repeatMode').selectOption('weekly');
        await expect(dialog.getByRole('radio', { name: 'मंसिर १' })).toHaveCount(0);
        await dialog.locator('#repeatMode').selectOption('yearly');
        await expect(dialog.getByText('Every year on मंसिर १', { exact: true })).toBeVisible();
        await dialog.getByRole('button', { name: /add event/i }).click();
        await expect(page.getByRole('dialog')).toBeHidden();
        await expect(on(page, '2026-11-17', 'Puja')).toBeVisible();
        await expect.poll(kept).toEqual([{ title: 'Puja', start: '2026-11-17', nepali_start: '2083-08-01', rrule: 'FREQ=YEARLY' }]);

        await on(page, '2026-11-17', 'Puja').dblclick();
        await expect(page.getByRole('dialog').getByText('मंसिर १, २०८३', { exact: true })).toBeVisible();
        await openForm(page);
        await expect(dialog.getByRole('radio', { name: 'मंसिर १' })).toBeChecked();
        // A day chosen among the others is one of theirs.
        await dialog.getByLabel('Start Date').fill('2026-11-18');
        await expect(dialog.getByRole('radio', { name: 'Nov 18' })).toBeChecked();
        await dialog.getByRole('button', { name: /update event/i }).click();
        await expect(page.getByRole('dialog')).toBeHidden();
        await expect.poll(kept).toEqual([{ title: 'Puja', start: '2026-11-18', nepali_start: null, rrule: 'FREQ=YEARLY' }]);
    });

    test('an event is on the first Saturday of every Nepali month', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-11-10T06:00:00Z'));
        await openAs(page, 'Dana', '2468');
        await page.getByRole('button', { name: 'Add event' }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel('Describe the event').fill('Prayer walk the first saturday of the nepali month');
        // Mangsir begins on Tuesday, November 17.
        await expect(dialog.getByLabel('Start Date')).toHaveValue('2026-11-21');
        await expect(dialog.getByRole('radio', { name: 'First Saturday of मंसिर' })).toBeChecked();
        await expect(dialog.getByText('Every Nepali month on the first Saturday', { exact: true })).toBeVisible();
        await dialog.getByRole('button', { name: /add event/i }).click();
        await expect(page.getByRole('dialog')).toBeHidden();
        await expect(on(page, '2026-11-21', 'Prayer walk')).toBeVisible();
        await expect.poll(kept).toEqual([{ title: 'Prayer walk', start: '2026-11-21', nepali_start: '2083-08-sat-1', rrule: 'FREQ=MONTHLY' }]);
    });

    test('parents are told on every page what a corrected calendar moved, until one of them confirms', async ({ page, browser }) => {
        const [puja, rent] = ['00000000-0000-4000-8000-000000000091', '00000000-0000-4000-8000-000000000092'];
        await query(`INSERT INTO calendar_items (id, title, start_date, end_date, nepali_start) VALUES ($1, 'Puja', '2026-11-17', '2026-11-18', '2083-08-01')`, [puja]);
        await query(`INSERT INTO calendar_items (id, title, start_date, end_date, nepali_start) VALUES ($1, 'Rent', '2026-11-16', '2026-11-17', '2083-07-30')`, [rent]);
        await page.clock.setFixedTime(new Date('2026-11-10T06:00:00Z'));
        await openAs(page, 'Dana', '2468');
        await expect(on(page, '2026-11-17', 'Puja')).toBeVisible();
        await expect(page.getByTestId('nepali-dates-notice')).toHaveCount(0);

        // As the server does it: Kartik turned out a day shorter, and Mangsir a day longer.
        await query(`INSERT INTO nepali_years (year, month_lengths) VALUES (2083, ARRAY[31,31,32,31,31,31,29,30,30,29,30,30])`);
        await query(`UPDATE calendar_items SET start_date = '2026-11-16', end_date = '2026-11-17' WHERE id = $1`, [puja]);
        await query(`INSERT INTO nepali_corrections (id, changes) VALUES (gen_random_uuid(), $1)`, [
            JSON.stringify({
                months: [{ year: 2083, month: 6, was: { first: '2026-10-18', length: 30 }, now: { first: '2026-10-18', length: 29 } }, { year: 2083, month: 7, was: { first: '2026-11-17', length: 29 }, now: { first: '2026-11-16', length: 30 } }],
                settled: [],
                moved: [
                    { itemId: puja, keeps: '2083-08-01', nepaliWas: '2083-08-01', nepaliNow: '2083-08-01', was: '2026-11-17', now: '2026-11-16' },
                    { itemId: rent, keeps: '2083-07-30', nepaliWas: '2083-07-30', nepaliNow: '2083-08-01', was: '2026-11-16', now: '2026-11-16' },
                ],
                stayed: [],
            }),
        ]);
        const said = 'Nepali dates for 2083 were corrected. 2 events moved, 1 of them to another month.';
        await expect(page.getByTestId('nepali-dates-notice')).toContainText(said);
        await expect(on(page, '2026-11-16', 'Puja')).toBeVisible();
        await expect(page.locator('[data-calendar-cell-date="2026-11-16"]').getByText('मंसिर (Mangsir)')).toBeVisible();

        // It stays in sight, wherever on the page before this one the parent had scrolled to.
        await expect(page.getByTestId('nepali-dates-notice')).toBeInViewport({ ratio: 1 });
        const size = page.viewportSize()!;
        await page.setViewportSize({ width: size.width, height: 420 });
        await page.goto('/settings');
        await expect(page.getByTestId('nepali-dates-notice')).toBeInViewport({ ratio: 1 });
        await page.locator('main').hover();
        await page.mouse.wheel(0, 2000);
        await expect(page.getByTestId('nepali-dates-notice')).toBeInViewport({ ratio: 1 });
        await page.getByRole('link', { name: 'Calendar', exact: true }).first().click();
        await expect(page.locator('table').first()).toBeVisible();
        await expect(page.getByTestId('nepali-dates-notice')).toBeInViewport({ ratio: 1 });
        await page.setViewportSize(size);

        // Left to another parent, it is gone for this one alone.
        const LEE = '00000000-0000-4000-8000-000000000093';
        await query(`INSERT INTO family_members (id, name, role, sort_order, pin_hash) SELECT $1, 'Lee', 'parent', 9, pin_hash FROM family_members WHERE id = $2`, [LEE, DANA]);
        await page.getByRole('button', { name: 'See changes' }).click();
        await page.getByRole('dialog').getByRole('button', { name: 'Leave it to Lee' }).click();
        await expect(page.getByTestId('nepali-dates-notice')).toHaveCount(0);
        await expect.poll(() => query(`SELECT family_member_id FROM nepali_corrections_left`)).toEqual([{ family_member_id: DANA }]);

        // On this device too, once the other parent logs in on it, with nothing opened again; and still not for the first.
        await signInAs(page, 'Lee', '2468');
        await expect(page.getByTestId('nepali-dates-notice')).toContainText(said);
        await signInAs(page, 'Dana', '2468');
        await expect(page.locator('table').first()).toBeVisible();
        await expect(page.getByTestId('nepali-dates-notice')).toHaveCount(0);

        // The other parent's device, on another page.
        const other = await (await browser.newContext({ timezoneId: 'Asia/Kathmandu' })).newPage();
        await other.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: APP_URL }]);
        await other.goto(APP_URL);
        await expect(other.getByTestId('sync-badge')).toContainText('Synced');
        await expect(other.getByTestId('nepali-dates-notice')).toHaveCount(0);
        await signInAs(other, 'Lee', '2468');
        await expect(other.getByTestId('nepali-dates-notice')).toContainText(said);

        await other.getByRole('button', { name: 'See changes' }).click();
        const dialog = other.getByRole('dialog');
        await expect(dialog.getByText('Dana has seen this and left it to you.')).toBeVisible();
        await expect(dialog.getByRole('listitem').filter({ hasText: 'Puja' })).toContainText('मंसिर १, २०८३Mon, Nov 16 was Tue, Nov 17');
        await expect(dialog.getByRole('listitem').filter({ hasText: 'Rent' })).toContainText('Now in another month: मंसिर १कात्तिक २०८३ has only 29 days, so this is now on मंसिर १.');
        await expect(dialog.getByTestId('nepali-other-month')).toHaveCount(1);
        await dialog.getByRole('button', { name: 'Confirm' }).click();
        await expect(page.getByTestId('nepali-dates-notice')).toHaveCount(0);
        await expect(other.getByTestId('nepali-dates-notice')).toHaveCount(0);
        await expect.poll(() => query(`SELECT confirmed_by FROM nepali_corrections`)).toEqual([{ confirmed_by: LEE }]);
        await other.context().close();
    });
});
