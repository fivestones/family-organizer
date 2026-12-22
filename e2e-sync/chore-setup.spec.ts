import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { DEVICE_KEY, ELI, FAY, query, resetFamily } from './support/family';
import { signInAs } from './support/session';

// Setting up and changing a big family's jobs on PowerSync: the large-family fixes to the chore form and the lists.

const PIANO = '00000000-0000-4000-8000-000000000020';
const CUSTODY = '00000000-0000-4000-8000-000000000021';

test.beforeEach(async () => {
    await resetFamily();
    await query(`INSERT INTO chores (id, title, start_date, rrule, weight, is_up_for_grabs, is_joint, sort_order) VALUES
        ('${PIANO}', 'Piano practice', '2026-11-01', 'FREQ=DAILY', 2, false, false, 5),
        ('${CUSTODY}', 'Clear the table', '2026-11-09', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TU,WE,TH,FR', 1, false, false, 6)`);
    await query(`INSERT INTO chore_assignees (chore_id, family_member_id, position) VALUES ('${PIANO}', '${ELI}', 0), ('${CUSTODY}', '${FAY}', 0)`);
});

/** Every chore, seen by Dana. */
async function openAllChores(page: Page) {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: 'http://127.0.0.1:3210' }]);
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

test('a job is copied for another child from its next turn, and the first job stays as it was', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-06T18:00:00Z'));
    await openAllChores(page);
    const before = await query(`SELECT * FROM chores WHERE id = '${PIANO}'`);
    await (await openChore(page, 'Piano practice')).getByRole('button', { name: 'Duplicate' }).click();
    const form = page.getByRole('dialog', { name: 'New chore from Piano practice' });
    await expect(form.locator('#title')).toHaveValue('Piano practice');
    await expect(form.locator('#startDate')).toHaveValue('2026-11-06');
    await form.getByRole('button', { name: /^Eli$/ }).click();
    await form.getByRole('button', { name: /^Fay$/ }).click();
    await form.getByRole('button', { name: /save chore/i }).click();

    await expect
        .poll(() => query(`SELECT c.start_date::text, c.rrule, c.weight, a.family_member_id FROM chores c JOIN chore_assignees a ON a.chore_id = c.id WHERE c.title = 'Piano practice' ORDER BY c.start_date`))
        .toEqual([
            { start_date: '2026-11-01', rrule: 'FREQ=DAILY', weight: 2, family_member_id: ELI },
            { start_date: '2026-11-06', rrule: 'FREQ=DAILY', weight: 2, family_member_id: FAY },
        ]);
    expect(await query(`SELECT * FROM chores WHERE id = '${PIANO}'`)).toEqual(before);
    // With two of the name, each says whose it is.
    await expect(page.getByRole('button', { name: /Eli · from Nov 1/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Fay · from Nov 6/ })).toBeVisible();

    // The dialog opened for a new chore starts empty again.
    await page.getByRole('button', { name: /add chore/i }).click();
    await expect(page.getByRole('dialog', { name: 'Add New Chore' }).locator('#title')).toHaveValue('');
});
