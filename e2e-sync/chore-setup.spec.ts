import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { choresSql } from '../test/utils/chore-seed';
import { APP_URL, DEVICE_KEY, ELI, FAY, query, resetFamily } from './support/family';
import { signInAs } from './support/session';

// Setting up and changing a big family's jobs on PowerSync: the large-family fixes to the chore form and the lists.

const PIANO = '00000000-0000-4000-8000-000000000020';
const CUSTODY = '00000000-0000-4000-8000-000000000021';

test.beforeEach(async () => {
    await resetFamily();
    await query(
        choresSql([
            { id: PIANO, title: 'Piano practice', startDate: '2026-11-01', rrule: 'FREQ=DAILY', people: [ELI], weight: 2, columns: { sort_order: 5 } },
            { id: CUSTODY, title: 'Clear the table', startDate: '2026-11-09', rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TU,WE,TH,FR', people: [FAY], weight: 1, columns: { sort_order: 6 } },
        ])
    );
});

/** Every chore, seen by Dana. */
async function openAllChores(page: Page) {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: APP_URL }]);
    await page.goto('/chores/all');
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await signInAs(page, 'Dana', '2468');
    await expect(page.getByRole('textbox', { name: 'Search all chores' })).toBeVisible();
}

async function openChore(page: Page, title: string) {
    await page.getByRole('textbox', { name: 'Search all chores' }).fill(title);
    await page.getByRole('button', { name: new RegExp(`${title}.*Open details`) }).click();
    return page.getByRole('dialog');
}

const skippedDays = async () => (await query<{ exdates: string[] }>(`SELECT exdates::text[] FROM chores WHERE id = '${PIANO}'`))[0]!.exdates;

test.describe('in New York', () => {
    test.use({ timezoneId: 'America/New_York' });

    test('a pause skips exactly the days between, and a two-week job reopens with the days it was saved with', async ({ page }) => {
        // Friday Nov 6, 8 pm in New York, when it is already Saturday in London.
        await page.clock.setFixedTime(new Date('2026-11-07T01:00:00Z'));
        await openAllChores(page);

        await (await openChore(page, 'Piano practice')).getByRole('button', { name: 'Edit Chore' }).click();
        await page.getByRole('button', { name: 'Pause chore' }).click();
        const pause = page.getByRole('dialog', { name: 'Pause Piano practice' });
        await expect(pause.getByLabel('Pause begins')).toHaveValue('2026-11-06');
        await pause.getByLabel('Pause begins').fill('2026-11-09');
        await pause.getByLabel('Resume automatically').click();
        await pause.getByLabel('Resume on').fill('2026-11-12');
        await pause.getByRole('button', { name: 'Save pause' }).click();
        await expect.poll(skippedDays).toEqual(['2026-11-09', '2026-11-10', '2026-11-11']);

        // It starts on Monday, so the Active filter hides it and a search finds it.
        await page.getByRole('button', { name: 'Clear search' }).click();
        await expect(page.getByRole('button', { name: /Clear the table/ })).toHaveCount(0);
        await (await openChore(page, 'Clear the table')).getByRole('button', { name: 'Edit Chore' }).click();
        const form = page.getByRole('dialog');
        await expect(form.locator('#chore-repeat-mode')).toHaveValue('custom');
        await expect(form.locator('#chore-custom-interval')).toHaveValue('2');
        await expect(form.locator('#chore-custom-unit')).toHaveValue('week');
        await expect(form).toContainText('First due Mon, Nov 9 · then Tue, Nov 10');
    });
});

const versions = () =>
    query(`SELECT effective_from::text AS "from", assignee_ids::text[] AS people, weight FROM chore_versions WHERE chore_id = '${PIANO}' ORDER BY effective_from`);

test('a job changes hands from a day, saved with no network, and the days before keep who had it', async ({ page, context }) => {
    await page.clock.setFixedTime(new Date('2026-11-06T18:00:00Z'));
    await openAllChores(page);
    await (await openChore(page, 'Piano practice')).getByRole('button', { name: 'Edit Chore' }).click();
    const form = page.getByRole('dialog');
    const past = form.getByRole('region', { name: 'Past days that change' });
    await expect(form.getByLabel('Applies from')).toHaveValue('2026-11-06');
    await form.getByRole('button', { name: /^Eli$/ }).click();
    await form.getByRole('button', { name: /^Fay$/ }).click();
    await expect(past).toHaveCount(0);

    // Dated two days back, it says which days it would change; from today again, it changes none.
    await form.getByLabel('Applies from').fill('2026-11-04');
    await expect(past.getByRole('heading')).toHaveText('2 past days change');
    await expect(past.getByRole('listitem')).toHaveText(['Wed, Nov 4 · Eli → Fay', 'Thu, Nov 5 · Eli → Fay']);
    await form.getByLabel('Applies from').fill('2026-11-06');
    await expect(past).toHaveCount(0);

    await context.setOffline(true);
    await form.getByRole('button', { name: 'Update Chore' }).click();
    await expect(form).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Piano practice.*Fay.*Open details/ })).toBeVisible();
    expect(await versions()).toEqual([{ from: '2026-11-01', people: [ELI], weight: 2 }]);
    await context.setOffline(false);
    await expect.poll(versions, { timeout: 30_000 }).toEqual([
        { from: '2026-11-01', people: [ELI], weight: 2 },
        { from: '2026-11-06', people: [FAY], weight: null },
    ]);

    // Its worth is planned to go up on Tuesday. Until then nothing about it changes.
    await (await openChore(page, 'Piano practice')).getByRole('button', { name: 'Edit Chore' }).click();
    await form.getByLabel('Applies from').fill('2026-11-10');
    await form.getByLabel('Weight').fill('5');
    await form.getByRole('button', { name: 'Update Chore' }).click();
    await expect.poll(versions).toContainEqual({ from: '2026-11-10', people: null, weight: 5 });
    await (await openChore(page, 'Piano practice')).getByRole('button', { name: 'Edit Chore' }).click();
    await expect(form.getByLabel('Weight')).toHaveValue('2');
    await form.getByLabel('Weight').fill('3');
    await expect(form.getByText('A change from Tuesday, November 10 is already planned.')).toBeVisible();
    await form.getByRole('button', { name: 'Update Chore' }).click();
    await expect.poll(versions).toContainEqual({ from: '2026-11-06', people: [FAY], weight: 3 });

    // Thursday is still Eli's on the day list, and today is Fay's.
    await page.goto('/chores');
    await expect(page.locator(`#chore-${PIANO}`)).toContainText('Fay');
    await expect(page.locator(`#chore-${PIANO}`)).not.toContainText('Eli');
    await page.getByRole('button', { name: 'Previous day' }).click();
    await expect(page.locator(`#chore-${PIANO}`)).toContainText('Eli');
    await expect(page.locator(`#chore-${PIANO}`)).not.toContainText('Fay');
});

test('a job is copied for another child from its next turn, and the first job stays as it was', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-06T18:00:00Z'));
    await openAllChores(page);
    const before = await query(`SELECT * FROM chores JOIN chore_versions ON chore_id = id WHERE id = '${PIANO}'`);
    await (await openChore(page, 'Piano practice')).getByRole('button', { name: 'Duplicate' }).click();
    const form = page.getByRole('dialog', { name: 'New chore from Piano practice' });
    await expect(form.locator('#title')).toHaveValue('Piano practice');
    await expect(form.locator('#startDate')).toHaveValue('2026-11-06');
    await form.getByRole('button', { name: /^Eli$/ }).click();
    await form.getByRole('button', { name: /^Fay$/ }).click();
    await form.getByRole('button', { name: /save chore/i }).click();

    await expect
        .poll(() => query(`SELECT v.start_date::text, v.rrule, v.weight, v.assignee_ids::text[] FROM chores c JOIN chore_versions v ON v.chore_id = c.id WHERE c.title = 'Piano practice' ORDER BY v.start_date`))
        .toEqual([
            { start_date: '2026-11-01', rrule: 'FREQ=DAILY', weight: 2, assignee_ids: [ELI] },
            { start_date: '2026-11-06', rrule: 'FREQ=DAILY', weight: 2, assignee_ids: [FAY] },
        ]);
    expect(await query(`SELECT * FROM chores JOIN chore_versions ON chore_id = id WHERE id = '${PIANO}'`)).toEqual(before);
    // With two of the name, each says whose it is.
    await expect(page.getByRole('button', { name: /Eli · from Sun, Nov 1/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Fay · from Fri, Nov 6/ })).toBeVisible();

    // The dialog opened for a new chore starts empty again.
    await page.getByRole('button', { name: /add chore/i }).click();
    await expect(page.getByRole('dialog', { name: 'Add New Chore' }).locator('#title')).toHaveValue('');
});
