import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { DEVICE_KEY, DISHES, ELI, query, resetFamily } from './support/family';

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
    await expect(page.getByTestId('sync-badge')).toContainText('Up to date');
}

test('a parent pays a finished week of allowance, and the chore it paid for is marked paid', async ({ page }) => {
    await open(page);
    await page.getByTestId('person-button').click();
    await page.getByTestId('person-option').filter({ hasText: 'Dana' }).click();
    await page.getByTestId('pin-input').fill('2468');
    await page.getByTestId('pin-submit').click();
    await expect(page.getByTestId('person-button')).toContainText('Dana');
    await page.goto('/allowance-distribution');

    await expect(page.getByText('Allowance Distribution')).toBeVisible();
    await page.getByRole('button', { name: 'Deposit Amount' }).click();

    await expect
        .poll(() => query(`SELECT t.amount, t.currency FROM allowance_transactions t JOIN allowance_envelopes e ON e.id = t.envelope_id WHERE e.family_member_id = $1 AND t.transaction_type <> 'init'`, [ELI]))
        .toEqual([{ amount: 1.43, currency: 'USD' }]);
    expect(await query(`SELECT allowance_awarded FROM chore_completions WHERE completed_by = $1`, [ELI])).toEqual([{ allowance_awarded: true }]);
});
