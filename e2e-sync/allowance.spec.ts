import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { choresSql } from '../test/utils/chore-seed';
import { APP_URL, DEVICE_KEY, DISHES, ELI, FAY, query, resetFamily } from './support/family';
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
    await query(`INSERT INTO allowance_terms (id, family_member_id, version, effective_from, amount, unit, rrule, start_date, payout_delay_days, created_at, request_id) SELECT gen_random_uuid(), id, 1, '2026-01-05', 10, 'USD', 'FREQ=WEEKLY;BYDAY=MO', '2026-01-05', 0, now(), gen_random_uuid() FROM family_members WHERE id = $1`, [ELI]);
    await query(`UPDATE chore_versions SET weight = 1 WHERE chore_id = $1`, [DISHES]);
    await query(`INSERT INTO chore_completions (id, chore_id, completed_by, date_due, completed_at) VALUES (gen_random_uuid(), $1, $2, $3, now())`, [DISHES, ELI, eightDaysAgo()]);
});

async function open(page: Page) {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: APP_URL }]);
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
    await query(`UPDATE allowance_terms SET effective_from = '2026-11-02', start_date = '2026-11-02', payout_delay_days = 0 WHERE family_member_id = $1`, [ELI]);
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
            // Still logged in a day later, so on a device of her own.
            await signInAs(page, 'Dana', '2468', { remember: true });
            await page.goto('/allowance-distribution');
            await expect(page.getByText('Mon, Nov 2 to Sun, Nov 8')).toBeVisible();
            await expect(page.getByText('(In Progress)')).toBeVisible();
            await expect(page.getByTestId('allowance-period-payable-on')).toHaveText('Ready to pay Sun, Nov 8');

            // Sunday evening, local time.
            await page.clock.setFixedTime(zone === 'Asia/Kathmandu' ? new Date('2026-11-08T14:15:00Z') : new Date('2026-11-09T02:00:00Z'));
            await page.reload();
            await expect(page.getByText('Mon, Nov 2 to Sun, Nov 8')).toBeVisible();
            await expect(page.getByText('(In Progress)')).toHaveCount(0);
            await page.getByRole('button', { name: 'Deposit Amount' }).click();
            await expect.poll(deposits).toEqual([{ amount: 1.43, description: 'Allowance distribution for period ending 2026-11-08' }]);
        });
    });
}

// Settlement and corrections (implementation plan, section 3): late work after payday is put right by one correction
// for the difference, a skip goes through the server, and neither is ever offered twice. The week in progress stays on
// the page throughout, as it does on the old screen.

const weekOne = (page: Page) => page.getByTestId('allowance-period').filter({ hasText: 'Mon, Nov 2 to Sun, Nov 8' });

test('a chore checked off after payday is put right with one correction for the difference, and not offered again', async ({ page }) => {
    await weekFromMonday();
    await page.clock.setFixedTime(new Date('2026-11-09T18:00:00Z'));
    await open(page);
    await signInAs(page, 'Dana', '2468');
    await page.goto('/allowance-distribution');
    await expect(page.getByText('Mon, Nov 2 to Sun, Nov 8')).toBeVisible();
    await page.getByRole('button', { name: 'Deposit Amount' }).click();
    await expect.poll(deposits).toEqual([{ amount: 1.43, description: 'Allowance distribution for period ending 2026-11-08' }]);
    await expect(weekOne(page)).toHaveCount(0);
    await expect(page.getByText('Mon, Nov 9 to Sun, Nov 15')).toBeVisible();

    // Wednesday's dishes are checked off on another device after the week was paid.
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
    await expect(page.getByText('Mon, Nov 9 to Sun, Nov 15')).toBeVisible();
    await expect(weekOne(page)).toHaveCount(0);
    await expect(page.getByTestId('allowance-correction')).toHaveCount(0);
    expect(await query(`SELECT revision, outcome FROM allowance_settlements ORDER BY revision`)).toEqual([
        { revision: 0, outcome: 'paid' },
        { revision: 1, outcome: 'paid' },
    ]);
});

test('a job moved to someone else from a day in a paid week says so while it is edited, and is put right at payday', async ({ page }) => {
    await weekFromMonday();
    await page.clock.setFixedTime(new Date('2026-11-09T18:00:00Z'));
    await open(page);
    await signInAs(page, 'Dana', '2468');
    await page.goto('/allowance-distribution');
    await page.getByRole('button', { name: 'Deposit Amount' }).click();
    await expect.poll(async () => (await deposits()).map((row) => row.amount)).toEqual([1.43]);

    // Eli did Tuesday's dishes, one day of his seven. From Wednesday they are Fay's, so it was one of his two.
    await page.goto('/chores/all');
    await page.getByRole('button', { name: /Dishes.*Open details/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Edit Chore' }).click();
    const form = page.getByRole('dialog');
    await form.getByRole('button', { name: /^Eli$/ }).click();
    await form.getByLabel('Applies from').fill('2026-11-04');
    const past = form.getByRole('region', { name: 'Past days that change' });
    await expect(past.getByRole('heading')).toHaveText('5 past days change');
    await expect(past).toContainText('Eli · Monday, November 2 to Sunday, November 8 is paid. A correction will be offered at payday.');
    await form.getByRole('button', { name: 'Update Chore' }).click();
    await expect(form).toHaveCount(0);

    await page.goto('/allowance-distribution');
    const correction = page.getByTestId('allowance-correction');
    await expect(correction.getByRole('list', { name: 'What changed' }).getByRole('listitem')).toHaveText(['Dishes changed from Wed, Nov 4−5 weight to do']);
    await expect(page.getByTestId('settled-period-difference')).toHaveText('$3.57');
    await correction.getByRole('button', { name: 'Deposit Correction' }).click();
    await expect.poll(async () => (await deposits()).map((row) => row.amount)).toEqual([1.43, 3.57]);
    await expect(correction).toHaveCount(0);
});

test('a parent skips a week through the server, and nothing is paid for it', async ({ page }) => {
    await weekFromMonday();
    await page.clock.setFixedTime(new Date('2026-11-09T18:00:00Z'));
    await open(page);
    await signInAs(page, 'Dana', '2468');
    await page.goto('/allowance-distribution');
    await expect(page.getByText('Mon, Nov 2 to Sun, Nov 8')).toBeVisible();
    await weekOne(page).getByRole('button', { name: 'Skip' }).click();

    await expect.poll(() => query(`SELECT outcome, paid FROM allowance_settlements`)).toEqual([{ outcome: 'skipped', paid: {} }]);
    await expect(weekOne(page)).toHaveCount(0);
    expect(await deposits()).toEqual([]);
    expect(await query(`SELECT allowance_awarded FROM chore_completions WHERE completed_by = $1`, [ELI])).toEqual([{ allowance_awarded: true }]);
});

test('a rewards-only child receives NPR 20 on Monday and only NPR 35 more after a backdated base', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await query('DELETE FROM allowance_terms');
    await query('DELETE FROM chore_completions');
    await query("UPDATE chore_versions SET reward_type='fixed', reward_amount=20, reward_currency='NPR', weight=0 WHERE is_up_for_grabs");
    await query(
        "INSERT INTO chore_completions (id,chore_id,completed_by,date_due,completed_at) SELECT gen_random_uuid(),chore_id,$1,'2026-11-08',now() FROM chore_versions WHERE is_up_for_grabs",
        [ELI]
    );
    await query(
        "INSERT INTO chore_completions (id,chore_id,completed_by,date_due,completed_at) SELECT gen_random_uuid(),$1,$2,d,now() FROM generate_series('2026-11-02'::date,'2026-11-08'::date,'1 day') d",
        [DISHES, ELI]
    );
    await page.clock.setFixedTime(new Date('2026-11-08T12:00:00Z'));
    await open(page);
    await signInAs(page, 'Dana', '2468', { remember: true });
    const distribution = async () => {
        await page.getByTestId('main-nav-group-trigger-money').click();
        await page.getByTestId('main-nav-group-item-allowance-distribution').click();
    };
    const admin = page.getByTestId('main-nav-group-trigger-admin');
    const overflow = page.getByTestId('main-nav-overflow-trigger');
    await expect(overflow.or(admin).first()).toBeVisible();
    if (await admin.isVisible()) {
        await admin.click();
        await page.getByTestId('main-nav-group-item-settings').click();
    } else {
        await overflow.click();
        await page.getByTestId('main-nav-overflow-item-settings').click();
    }
    const settings = page.locator('#family-payday');
    await expect(settings).toContainText('Mon, Nov 9');
    await settings.getByRole('button', { name: 'Save family payday' }).click();
    await expect.poll(() => query('SELECT version FROM allowance_paydays')).toEqual([{ version: 1 }]);
    await distribution();
    await expect(weekOne(page)).toContainText('Ready to pay Mon, Nov 9');
    await expect(weekOne(page)).toContainText('20');
    await page.clock.setFixedTime(new Date('2026-11-09T12:00:00Z'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.getByRole('button', { name: 'Deposit Amount' }).click();
    await expect.poll(async () => (await deposits()).map((t) => t.amount)).toEqual([20]);
    await expect(weekOne(page)).toHaveCount(0);
    await page.getByTestId('main-nav-link-money').click();
    await page.getByTestId('money-page').getByRole('button', { name: 'Eli' }).click();
    const editor = page.locator('#personal-payday');
    await editor.getByLabel('Amount per period').fill('35');
    await editor.getByLabel('Currency or unit').fill('NPR');
    await editor.getByLabel('Effective from').fill('2026-11-02');
    await editor.getByRole('button', { name: 'Save allowance' }).click();
    await expect.poll(() => query('SELECT amount FROM allowance_terms')).toEqual([{ amount: 35 }]);
    await distribution();
    await page.getByRole('button', { name: 'Deposit Correction' }).click();
    await expect.poll(() => query("SELECT amount FROM envelope_balances WHERE currency='NPR'")).toEqual([{ amount: 55 }]);
    await expect(page.getByTestId('allowance-correction')).toHaveCount(0);
});

test('a ten-person household pays five children and retries only the unpaid one', async ({ page }) => {
    await weekFromMonday();
    await query("INSERT INTO family_members (id,name,role,sort_order) SELECT gen_random_uuid(),'Child '||n,'child',n FROM generate_series(3,9) n");
    await query('UPDATE chore_versions SET assignee_ids = assignee_ids || ARRAY(SELECT id FROM family_members WHERE sort_order BETWEEN 3 AND 5 ORDER BY sort_order) WHERE chore_id = $1', [DISHES]);
    await query(
        "INSERT INTO allowance_terms (id,family_member_id,version,effective_from,amount,unit,rrule,start_date,payout_delay_days,created_at,request_id) SELECT gen_random_uuid(),id,1,'2026-11-02',7,'USD','FREQ=WEEKLY;BYDAY=MO','2026-11-02',0,now(),gen_random_uuid() FROM family_members WHERE sort_order BETWEEN 2 AND 5"
    );
    await query(
        "INSERT INTO chore_completions(id,chore_id,completed_by,date_due,completed_at) SELECT gen_random_uuid(),$1,id,'2026-11-03',now() FROM family_members WHERE sort_order BETWEEN 2 AND 5",
        [DISHES]
    );
    await page.clock.setFixedTime(new Date('2026-11-09T12:00:00Z'));
    await open(page);
    await signInAs(page, 'Dana', '2468');
    await page.goto('/allowance-distribution');
    const review = page.getByRole('region', { name: 'Payday review' });
    await expect(review).toContainText('Ready to deposit · 5');
    await page
        .locator('#pay-' + FAY)
        .getByLabel('Period amount for the period ending Sunday, November 8')
        .fill('2');
    await review.getByRole('button', { name: 'Select all' }).click();
    await review.getByRole('button', { name: /Review payments/ }).click();
    // A late checkoff on a second device changes just Eli's amount after the parent opens the confirmation.
    // The server must refuse his old preview, let the others through, and require the new total on retry.
    await query("INSERT INTO chore_completions (id, chore_id, completed_by, date_due, completed_at) VALUES (gen_random_uuid(),$1,$2,'2026-11-04',now())", [
        DISHES,
        ELI,
    ]);
    await page.getByRole('button', { name: 'Pay selected' }).click();
    const count = async () => query('SELECT count(*)::int AS n FROM allowance_settlements');
    await expect.poll(count).toEqual([{ n: 4 }]);
    await expect(review.getByRole('checkbox')).toHaveCount(1);
    await expect(review.getByLabel('Pay Eli')).toBeChecked();
    await expect(review.getByRole('button', { name: /Review retry/ })).toContainText('2.86');
    const prior = await query('SELECT id FROM allowance_settlements ORDER BY id');
    await review.getByRole('button', { name: /Review retry/ }).click();
    await page.getByRole('button', { name: 'Pay selected' }).click();
    await expect.poll(count).toEqual([{ n: 5 }]);
    expect(await query('SELECT id FROM allowance_settlements WHERE family_member_id<>$1 ORDER BY id', [ELI])).toEqual(prior);
    expect(await query("SELECT amount FROM envelope_balances WHERE currency='USD' ORDER BY amount")).toEqual([1, 1, 1, 2, 2.86].map((amount) => ({ amount })));
});

test('a raise partway through a paid month is shown by days, and paid once as a correction', async ({ page }) => {
    // Lucy's April, from the Brennans' walkthrough: £12 a month, £14 from the 10th, and 208 of 246 weight done. Set in
    // 2026, because only the page's clock is moved and the server pays nothing for a month still to come.
    await query(`UPDATE allowance_terms SET amount = 12, unit = 'GBP', effective_from = '2026-04-01', start_date = '2026-04-01', rrule = 'FREQ=MONTHLY;BYMONTHDAY=1' WHERE family_member_id = $1`, [ELI]);
    await query(`DELETE FROM chore_completions`);
    await query(`DELETE FROM chores WHERE id = $1`, [DISHES]);
    await query(
        choresSql([
            { id: DISHES, title: 'Dishes', startDate: '2026-04-05', people: [ELI], weight: 208 },
            { id: '00000000-0000-4000-8000-000000000012', title: 'Pans', startDate: '2026-04-06', people: [ELI], weight: 38, columns: { sort_order: 3 } },
        ])
    );
    await query(`INSERT INTO chore_completions (id, chore_id, completed_by, date_due, completed_at) VALUES (gen_random_uuid(), $1, $2, '2026-04-05', now())`, [DISHES, ELI]);
    await page.clock.setFixedTime(new Date('2026-05-02T12:00:00Z'));
    await open(page);
    await signInAs(page, 'Dana', '2468');
    await page.goto('/allowance-distribution');
    await page.getByRole('button', { name: 'Deposit Amount' }).click();
    await expect.poll(async () => (await deposits()).map((row) => row.amount)).toEqual([10.15]);

    await page.goto('/familyMemberDetail');
    await page.getByTestId('money-page').getByRole('button', { name: 'Eli' }).click();
    const editor = page.locator('#personal-payday');
    await editor.getByLabel('Amount per period').fill('14');
    // In the month that is running, the form says what the change would do to it.
    await editor.getByLabel('Effective from').fill('2026-05-11');
    await expect(editor).toContainText('10 days at £12.00 · 21 days at £14.00 · £13.35 base');
    await editor.getByLabel('Effective from').fill('2026-04-10');
    await editor.getByRole('button', { name: 'Save allowance' }).click();
    await expect.poll(() => query('SELECT version FROM allowance_terms ORDER BY version')).toEqual([{ version: 1 }, { version: 2 }]);

    await page.goto('/allowance-distribution');
    const correction = page.getByTestId('allowance-correction');
    await expect(correction).toContainText('Allowance changed from Fri, Apr 10 · £12.00 to £13.40 for this period');
    await expect(correction).toContainText('9 days at £12.00 · 21 days at £14.00');
    await expect(correction).not.toContainText('Review time off');
    await expect(page.getByTestId('settled-period-difference')).toHaveText('£1.18');
    await correction.getByRole('button', { name: 'Deposit Correction' }).click();
    await expect.poll(() => query("SELECT amount FROM envelope_balances WHERE currency = 'GBP'")).toEqual([{ amount: 11.33 }]);
    await expect(correction).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('Fri, May 1 to Sun, May 31')).toBeVisible();
    await expect(page.getByTestId('allowance-correction')).toHaveCount(0);
});
