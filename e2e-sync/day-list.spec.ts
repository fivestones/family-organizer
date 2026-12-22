import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { choresSql } from '../test/utils/chore-seed';
import { APP_URL, DEVICE_KEY, DISHES, ELI, LAUNDRY, query, resetFamily } from './support/family';
import { signInAs } from './support/session';

// The day list on a phone and in a big family: the large-family fixes to the header, the rows and lateness.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const DAY = '2026-11-06';
const NAMES = ['Philomena', 'Francis', 'Grace', 'Thomas', 'Lucy', 'Dominic', 'Anna', 'Patrick'];

test.beforeEach(async () => {
    await resetFamily();
});

/** Eight more children, and 64 more jobs on the day: seven of each child's own and eight they share in pairs. */
async function bigFamily() {
    await query(`DELETE FROM chores WHERE id = '${LAUNDRY}'`);
    await query(`INSERT INTO family_members (id, name, role, sort_order, color) VALUES ${NAMES.map((name, index) => `('${id(100 + index)}', '${name}', 'child', ${index + 3}, '#2563eb')`).join(', ')}`);
    const titles = ['Wipe the bathroom sinks and put out the clean towels', 'Vacuum the landing', 'Feed the hens', 'Practice', 'Lay the table for breakfast', 'Bins', 'Read to the little ones before their nap'];
    const own = NAMES.flatMap((_, child) => titles.map((title, job) => ({ n: 200 + child * 10 + job, title, people: [child] })));
    const shared = NAMES.map((_, child) => ({ n: 300 + child, title: 'Change the beds and carry the washing down together', people: [child, (child + 1) % NAMES.length] }));
    const jobs = [...own, ...shared];
    await query(
        choresSql(
            jobs.map(({ n, title, people }, index) => ({
                id: id(n),
                title,
                startDate: '2026-10-01',
                rrule: 'FREQ=DAILY',
                people: people.map((child) => id(100 + child)),
                joint: people.length > 1,
                weight: 1,
                columns: { sort_order: index + 10, estimated_duration_secs: index % 2 ? 600 : null, timing_mode: 'between_times', timing_start_time: '06:15', timing_end_time: '07:15' },
            }))
        )
    );
    // Francis has done three of his nine.
    await query(`INSERT INTO chore_completions (id, chore_id, completed_by, date_due, completed_at) VALUES ${[210, 211, 212].map((n) => `(gen_random_uuid(), '${id(n)}', '${id(101)}', '${DAY}', now())`).join(', ')}`);
}

async function openChores(page: Page) {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: APP_URL }]);
    await page.goto('/chores');
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await signInAs(page, 'Dana', '2468');
    await expect(page.getByRole('heading', { name: /^Everybody’s chores for / })).toBeVisible();
}

/** What reaches past the right edge of the screen, leaving out what is only there for screen readers and the names, whose line scrolls sideways. */
const pastTheEdge = (page: Page) =>
    page.evaluate(() => {
        const width = document.documentElement.clientWidth;
        const wide = Array.from(document.querySelectorAll<HTMLElement>('main *, [data-testid="powersync-app"] *'))
            .filter((element) => !element.closest('[aria-hidden="true"], .sr-only, [data-testid="names"] *') && element.getBoundingClientRect().width > 1 && element.getBoundingClientRect().right > width + 1)
            .map((element) => `${element.tagName} ${element.textContent?.trim().slice(0, 40)}`);
        return { page: document.documentElement.scrollWidth - width, wide: wide.slice(0, 5) };
    });

const unnamedButtons = (page: Page) =>
    page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLElement>('button, a[href], [role="button"]'))
            .filter((element) => element.offsetParent && !element.closest('[aria-hidden="true"]') && !(element.getAttribute('aria-label') || element.textContent?.trim() || element.title || element.querySelector('img[alt]:not([alt=""])')))
            .map((element) => element.outerHTML.slice(0, 160))
    );

test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('a parent steps back through a week, every row fits, every button has a name, and being offline shows', async ({ page, context }) => {
        await page.clock.setFixedTime(new Date(`${DAY}T18:00:00Z`));
        await bigFamily();
        await openChores(page);
        await expect(page.getByTestId('shown-day')).toHaveText('Fri, Nov 6');
        await expect(page.getByTestId('names').getByRole('button')).toHaveCount(NAMES.length + 3);
        expect(await pastTheEdge(page)).toEqual({ page: 0, wide: [] });
        expect(await unnamedButtons(page)).toEqual([]);

        // The last seven days, without the strip.
        for (const day of ['Thu, Nov 5', 'Wed, Nov 4', 'Tue, Nov 3', 'Mon, Nov 2', 'Sun, Nov 1', 'Sat, Oct 31', 'Fri, Oct 30']) {
            await page.getByRole('button', { name: 'Previous day' }).click();
            await expect(page.getByTestId('shown-day')).toHaveText(day);
        }
        await expect(page.locator('#day-strip')).toBeHidden();
        await page.getByRole('button', { name: 'Next day' }).click();
        await expect(page.getByTestId('shown-day')).toHaveText('Sat, Oct 31');

        // The strip is still there for a day further off, and fits.
        await page.getByRole('button', { name: 'Choose a day' }).click();
        await page.locator('#day-strip').getByRole('button', { name: 'Sunday, November 1' }).click();
        await expect(page.getByTestId('shown-day')).toHaveText('Sun, Nov 1');
        expect((await pastTheEdge(page)).page).toBe(0);

        await expect(page.getByRole('status', { name: 'Synced' })).toBeVisible();
        await context.setOffline(true);
        await expect(page.getByRole('status', { name: 'Offline' })).toBeVisible();
        await context.setOffline(false);
    });

    test('a routine’s steps keep their names beside everyone they are for', async ({ page }) => {
        await page.clock.setFixedTime(new Date(`${DAY}T18:00:00Z`));
        await bigFamily();
        const routine = id(900);
        const step = id(901);
        await query(`INSERT INTO routines (id, name, sort_order) VALUES ('${routine}', 'Bedtime for everyone', 0)`);
        await query(
            choresSql([
                {
                    id: step, title: 'Clothes in the hamper', startDate: '2026-10-01', rrule: 'FREQ=DAILY', people: NAMES.map((_, child) => id(100 + child)), joint: true, weight: 1,
                    columns: { sort_order: 1, hide_from_day_list: true },
                },
            ])
        );
        await query(`INSERT INTO routine_steps (routine_id, chore_id, position) VALUES ('${routine}', '${step}', 0)`);
        await openChores(page);

        const row = page.getByTestId('routine-day-row');
        await row.getByRole('button', { name: /Bedtime for everyone/ }).click();
        // On a tablet and a laptop as well, where the family's names stand beside the list.
        for (const width of [1280, 1024, 820, 390]) {
            await page.setViewportSize({ width, height: 1000 });
            for (const name of ['Bedtime for everyone', 'Clothes in the hamper']) {
                // All of the name is on the screen: nothing of it is cut off. A step's is not squeezed by its people either.
                const text = row.getByText(name, { exact: true });
                const { cut, lines } = await text.evaluate((element) => ({
                    cut: element.scrollWidth - element.clientWidth,
                    lines: Math.round(element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight)),
                }));
                expect({ width, name, cut: cut > 1 }).toEqual({ width, name, cut: false });
                if (name === 'Clothes in the hamper') expect({ width, lines }).toEqual({ width, lines: 1 });
                await expect(text).toBeVisible();
            }
        }
        await row.getByRole('checkbox', { name: 'Clothes in the hamper for Patrick' }).click();
        await expect(row.getByRole('checkbox', { name: 'Clothes in the hamper for Patrick' })).toBeChecked();
        expect((await pastTheEdge(page)).page).toBe(0);
    });
});

test('a big family’s day a person at a time: open jobs under each, done ones put away, and the device remembers', async ({ page }) => {
    await page.clock.setFixedTime(new Date(`${DAY}T18:00:00Z`));
    await bigFamily();
    await openChores(page);
    // Nothing done is under Late.
    await expect(page.getByText('Late', { exact: true }).first()).toBeVisible();

    await page.getByRole('button', { name: 'View options' }).click();
    await page.getByRole('switch', { name: 'Group by person' }).click();
    await page.keyboard.press('Escape');

    const francis = page.getByRole('region', { name: /Francis/ });
    await expect(francis.getByRole('heading')).toHaveText('Francis·6 of 9 left');
    await expect(francis.getByRole('listitem')).toHaveCount(6);
    // Its time went hours ago, so it says so once and counts nothing.
    await expect(francis.getByText('Late', { exact: true }).filter({ visible: true })).toHaveCount(6);
    await expect(page.getByText(/^in \d|over$/)).toHaveCount(0);

    await francis.getByRole('button', { name: 'Done (3)' }).click();
    await expect(francis.getByRole('listitem')).toHaveCount(9);
    // A shared job is done for him and still to do for Grace.
    await francis.getByRole('listitem').filter({ hasText: 'Change the beds' }).filter({ hasText: 'with Grace' }).locator('label').first().click();
    await expect(francis.getByRole('heading')).toHaveText('Francis·5 of 9 left');
    await expect(page.getByRole('region', { name: /Grace/ }).getByRole('heading')).toHaveText('Grace·9 of 9 left');

    await page.reload();
    await expect(page.getByRole('region', { name: /Francis/ }).getByRole('heading')).toHaveText('Francis·5 of 9 left');
});

test('checking off a chore on a day already paid says what will happen', async ({ page }) => {
    await page.clock.setFixedTime(new Date(`${DAY}T18:00:00Z`));
    await query(`UPDATE chore_versions SET weight = 1 WHERE chore_id = '${DISHES}'`);
    await query(`INSERT INTO allowance_settlements (id, family_member_id, period_start, period_end, revision, outcome, unit, total_weight, completed_weight, entitlement, paid, base_parts, allowance_rrule, allowance_start_date, payout_delay_days, created_at, request_id)
        VALUES (gen_random_uuid(), '${ELI}', '2026-10-26', '2026-11-01', 0, 'paid', 'USD', 7, 3, '{"USD": 3}', '{"USD": 3}', '[]', 'FREQ=WEEKLY;BYDAY=MO', '2026-10-26', 0, now(), gen_random_uuid())`);
    await openChores(page);
    const notice = page.getByText(/is already paid/);
    const eli = page.locator(`#chore-${DISHES} label:visible`).filter({ hasText: 'Eli' });

    for (let back = 0; back < 5; back += 1) await page.getByRole('button', { name: 'Previous day' }).click();
    await expect(page.locator('[data-day="2026-11-01"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(notice).toHaveCount(0);
    await eli.click();
    await expect(notice).toHaveText('Sunday, November 1 is already paid. This will show as a correction at the next payday.');

    // A day not yet paid says nothing.
    await page.locator('[data-day="2026-11-03"]').click();
    await expect(notice).toHaveCount(0);
    await eli.click();
    await expect.poll(() => query(`SELECT date_due::text FROM chore_completions ORDER BY date_due`)).toEqual([{ date_due: '2026-11-01' }, { date_due: '2026-11-03' }]);
    await expect(notice).toHaveCount(0);
});
