import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { DEVICE_KEY, DISHES, ELI, query, resetFamily } from './support/family';
import { signInAs } from './support/session';

// Allowance distribution on PowerSync, in a real browser, against the real sync service and finance route.

/** A day eight days back: always in a week that has ended, whatever day today is. */
function eightDaysAgo(): string {
    const date = new Date();
    date.setDate(date.getDate() - 8);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

test.beforeEach(async () => {
    await resetFamily();
    await query(`UPDATE family_members SET allowance_amount = 10, allowance_currency = 'USD', allowance_rrule = 'FREQ=WEEKLY;BYDAY=MO', allowance_start_date = '2026-01-05' WHERE id = $1`, [ELI]);
    await query(`UPDATE chores SET weight = 1 WHERE id = $1`, [DISHES]);
    await query(`INSERT INTO chore_completions (id, chore_id, completed_by, date_due, completed_at) VALUES (gen_random_uuid(), $1, $2, $3, now())`, [DISHES, ELI, eightDaysAgo()]);
});

async function open(page: Page) {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: 'http://127.0.0.1:3210' }]);
    await page.goto('/');
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await expect(page.getByTestId('sync-badge')).toContainText('Synced');
}

test('a parent pays a finished week of allowance, and the chore it paid for is marked paid', async ({ page }) => {
    await open(page);
    await signInAs(page, 'Dana', '2468');
    await page.goto('/allowance-distribution');

    await expect(page.getByText('Allowance Distribution')).toBeVisible();
    await page.getByRole('button', { name: 'Deposit Amount' }).click();

    await expect
        .poll(() => query(`SELECT t.amount, t.currency FROM allowance_transactions t JOIN allowance_envelopes e ON e.id = t.envelope_id WHERE e.family_member_id = $1 AND t.transaction_type <> 'init'`, [ELI]))
        .toEqual([{ amount: 1.43, currency: 'USD' }]);
    expect(await query(`SELECT allowance_awarded FROM chore_completions WHERE completed_by = $1`, [ELI])).toEqual([{ allowance_awarded: true }]);
});

// Paydays by the family's days. With no delay, a Monday-to-Sunday week can be paid on its Sunday in every zone; the
// walkthrough's Kathmandu family still saw it In Progress on Sunday evening, and Chicago's deposits named Saturday.

async function weekFromMonday() {
    await query(`UPDATE family_members SET allowance_start_date = '2026-11-02', allowance_payout_delay_days = 0 WHERE id = $1`, [ELI]);
    await query(`DELETE FROM chore_completions`);
    await query(`INSERT INTO chore_completions (id, chore_id, completed_by, date_due, completed_at) VALUES (gen_random_uuid(), $1, $2, '2026-11-03', now())`, [DISHES, ELI]);
}

const deposits = () =>
    query(`SELECT t.amount, t.description FROM allowance_transactions t JOIN allowance_envelopes e ON e.id = t.envelope_id WHERE e.family_member_id = $1 AND t.transaction_type <> 'init'`, [ELI]);

for (const zone of ['Asia/Kathmandu', 'America/Chicago']) {
    test.describe(`in ${zone}`, () => {
        test.use({ timezoneId: zone });

        test('a week with no delay shows its payday while it runs and can be paid on its Sunday, named for Sunday', async ({ page }) => {
            await weekFromMonday();
            // Saturday evening, local time: still running, ready on Sunday.
            await page.clock.setFixedTime(zone === 'Asia/Kathmandu' ? new Date('2026-11-07T14:15:00Z') : new Date('2026-11-08T02:00:00Z'));
            await open(page);
            await signInAs(page, 'Dana', '2468');
            await page.goto('/allowance-distribution');
            await expect(page.getByText('Nov 2 - Nov 8, 2026')).toBeVisible();
            await expect(page.getByText('(In Progress)')).toBeVisible();
            await expect(page.getByTestId('allowance-period-payable-on')).toHaveText('Ready to pay Sun, Nov 8');

            // Sunday evening, local time.
            await page.clock.setFixedTime(zone === 'Asia/Kathmandu' ? new Date('2026-11-08T14:15:00Z') : new Date('2026-11-09T02:00:00Z'));
            await page.reload();
            await expect(page.getByText('Nov 2 - Nov 8, 2026')).toBeVisible();
            await expect(page.getByText('(In Progress)')).toHaveCount(0);
            await page.getByRole('button', { name: 'Deposit Amount' }).click();
            await expect.poll(deposits).toEqual([{ amount: 1.43, description: 'Allowance distribution for period ending 2026-11-08' }]);
        });
    });
}

// Settlement and corrections (implementation plan, section 3): late work after payday is put right by one correction
// for the difference, a skip goes through the server, and neither is ever offered twice. The week in progress stays on
// the page throughout, as it does on the old screen.

const weekOne = (page: Page) => page.getByTestId('allowance-period').filter({ hasText: 'Nov 2 - Nov 8, 2026' });

test('a chore ticked after payday is put right with one correction for the difference, and not offered again', async ({ page }) => {
    await weekFromMonday();
    await page.clock.setFixedTime(new Date('2026-11-09T18:00:00Z'));
    await open(page);
    await signInAs(page, 'Dana', '2468');
    await page.goto('/allowance-distribution');
    await expect(page.getByText('Nov 2 - Nov 8, 2026')).toBeVisible();
    await page.getByRole('button', { name: 'Deposit Amount' }).click();
    await expect.poll(deposits).toEqual([{ amount: 1.43, description: 'Allowance distribution for period ending 2026-11-08' }]);
    await expect(weekOne(page)).toHaveCount(0);
    await expect(page.getByText('Nov 9 - Nov 15, 2026')).toBeVisible();

    // Wednesday's dishes are ticked on another device after the week was paid.
    await query(`INSERT INTO chore_completions (id, chore_id, completed_by, date_due, completed_at) VALUES (gen_random_uuid(), $1, $2, '2026-11-04', now())`, [DISHES, ELI]);
    const correction = page.getByTestId('allowance-correction');
    await expect(correction).toBeVisible();
    await expect(correction).toContainText('(Correction)');
    await expect(page.getByTestId('settled-period-difference')).toHaveText('$1.43');
    await correction.getByRole('button', { name: 'Deposit Correction' }).click();

    await expect.poll(deposits).toEqual([
        { amount: 1.43, description: 'Allowance distribution for period ending 2026-11-08' },
        { amount: 1.43, description: 'Allowance correction for period ending 2026-11-08' },
    ]);
    await expect(correction).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('Nov 9 - Nov 15, 2026')).toBeVisible();
    await expect(weekOne(page)).toHaveCount(0);
    await expect(page.getByTestId('allowance-correction')).toHaveCount(0);
    expect(await query(`SELECT revision, outcome FROM allowance_settlements ORDER BY revision`)).toEqual([
        { revision: 0, outcome: 'paid' },
        { revision: 1, outcome: 'paid' },
    ]);
});

test('a parent skips a week through the server, and nothing is paid for it', async ({ page }) => {
    await weekFromMonday();
    await page.clock.setFixedTime(new Date('2026-11-09T18:00:00Z'));
    await open(page);
    await signInAs(page, 'Dana', '2468');
    await page.goto('/allowance-distribution');
    await expect(page.getByText('Nov 2 - Nov 8, 2026')).toBeVisible();
    await weekOne(page).getByRole('button', { name: 'Skip' }).click();

    await expect.poll(() => query(`SELECT outcome, paid FROM allowance_settlements`)).toEqual([{ outcome: 'skipped', paid: {} }]);
    await expect(weekOne(page)).toHaveCount(0);
    expect(await deposits()).toEqual([]);
    expect(await query(`SELECT allowance_awarded FROM chore_completions WHERE completed_by = $1`, [ELI])).toEqual([{ allowance_awarded: true }]);
});
