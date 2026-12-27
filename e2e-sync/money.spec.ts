import { createHash } from 'node:crypto';
import { expect, test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import { APP_URL, DEVICE_KEY, ELI, query, resetFamily } from './support/family';
import { expectSynced, signInAs, signOut } from './support/session';
import { withSyncHeld } from './support/sync-service';

// The family's money in its own currency, in a real browser, against the real sync service and finance route. The
// rules behind the forms have tests of their own (test/unit/lib/money, test/dom/components/sync-money); these are
// what only a browser shows: its locale, two devices, and a connection that drops.

test.beforeEach(async () => {
    await resetFamily();
});

async function openAsDana(page: Page, address: string) {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: APP_URL }]);
    await page.goto('/');
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await expectSynced(page);
    await signInAs(page, 'Dana', '2468');
    await page.goto(address);
}

async function openElisMoney(page: Page) {
    await openAsDana(page, '/familyMemberDetail');
    await page.getByTestId('money-page').getByRole('button', { name: 'Eli' }).click();
    await expect(page.getByTestId('envelope').first()).toBeVisible();
}

async function deposit(page: Page, amount: string, into?: string) {
    await page.locator('#deposit-amount').fill(amount);
    if (into) await choose(page, '#deposit-envelope', into);
    const answered = page.waitForResponse((response) => response.url().endsWith('/api/finance/mutations') && response.request().postData()!.includes('"deposit"'));
    await page.getByRole('button', { name: 'Deposit Funds' }).click();
    await answered;
}

async function choose(page: Page, field: string, option: string | RegExp) {
    await page.locator(field).click();
    await page.getByRole('option', { name: option }).click();
}

const balances = () => query(`SELECT e.name, b.currency, b.amount FROM envelope_balances b JOIN allowance_envelopes e ON e.id = b.envelope_id ORDER BY 1, 2`);
const envelope = (name: string) => query(`INSERT INTO allowance_envelopes (id, family_member_id, name) VALUES (gen_random_uuid(), $1, $2)`, [ELI, name]);

for (const [locale, currency] of [
    ['en-GB', 'GBP'],
    ['en-AU', 'AUD'],
    ['en-US', 'USD'],
] as const) {
    test.describe(`a new household on a device set to ${locale}`, () => {
        test.use({ locale });

        test(`starts every money form from ${currency}`, async ({ page }) => {
            await openElisMoney(page);
            await expect(page.locator('#deposit-currency')).toContainText(currency);

            await page.getByRole('button', { name: '+ Add Envelope' }).click();
            await page.locator('#goal-amount').fill('100');
            await expect(page.locator('#goal-currency')).toContainText(currency);
            await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

            await page.goto('/settings');
            await expect(page.locator('#main-currency')).toContainText(currency);

            await page.goto('/chores');
            await page.getByRole('button', { name: /Add Chore/ }).first().click();
            const form = page.getByRole('dialog');
            await form.getByLabel(/Up for Grabs/i).first().click();
            await form.locator('#reward-fixed').click();
            await expect(form.locator('#reward-currency')).toContainText(currency);
            await form.locator('#reward-currency').click();
            await expect(page.getByRole('option', { name: new RegExp(`^${currency} `) })).toBeVisible();
        });
    });
}

test('a parent chooses the main currency, and another device starts from it', async ({ page, browser }) => {
    test.slow();
    await openAsDana(page, '/settings');
    await page.locator('#main-currency').click();
    await page.getByPlaceholder('Type or select...').fill('pound');
    await page.getByRole('option', { name: 'GBP (British Pound)' }).click();
    await expect(page.locator('#main-currency')).toContainText('GBP');
    await expect.poll(() => query(`SELECT value FROM settings WHERE name = 'mainCurrency'`)).toEqual([{ value: 'GBP' }]);

    const other = await secondDevice(browser);
    await openElisMoney(other);
    await expect(other.locator('#deposit-currency')).toContainText('GBP');
    await other.context().close();
});

async function secondDevice(browser: Browser, options: BrowserContextOptions = {}): Promise<Page> {
    const context = await browser.newContext({ baseURL: APP_URL, ...options });
    return context.newPage();
}

test('someone who logs in again has their money on the screen at once, with the same person\'s page open', async ({ page }) => {
    await openElisMoney(page);
    await expect(page).toHaveURL(/\?member=/);
    await deposit(page, '12.50');
    await expect(page.getByTestId('envelope-balance').first()).toContainText('12.50');
    await signOut(page);
    await expect(page.getByTestId('person-button')).toHaveAttribute('data-member-name', '');

    // The sync service answers nothing now, so what is on the screen is what this browser kept.
    await withSyncHeld(async () => {
        const said: string[] = [];
        await page.exposeFunction('noteStatus', (text: string) => void said.push(text));
        await page.evaluate(() => {
            new MutationObserver(() => {
                for (const each of Array.from(document.querySelectorAll('[role=status]'))) (window as any).noteStatus(each.textContent);
            }).observe(document.body, { childList: true, subtree: true });
        });
        await signInAs(page, 'Dana', '2468');
        await expect(page.getByTestId('envelope-balance').first()).toContainText('12.50', { timeout: 2_000 });
        await expect(page.getByTestId('money-page').getByRole('button', { name: 'Eli' })).toBeVisible();
        expect(said.join(' ')).not.toContain('unavailable');
    });
});

test('$13.63 made of two deposits is withdrawn whole, in one currency nobody was asked about', async ({ page }) => {
    await openElisMoney(page);
    // Jack's reward and share, from the Hayes–Tran walkthrough. Added as doubles they are 13.629999999999999.
    await deposit(page, '6.06');
    await expect(page.getByTestId('envelope-balance')).toContainText('6.06');
    await deposit(page, '7.57');
    await expect(page.getByTestId('envelope-balance')).toContainText('13.63');

    await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
    const form = page.getByRole('dialog');
    await expect(form.locator('#withdraw-currency')).toHaveCount(0);
    await expect(form.getByTestId('why-not')).toHaveText('Enter an amount');
    await form.locator('#withdraw-amount').fill('13.63');
    await form.getByRole('button', { name: 'Confirm Withdraw' }).click();
    await expect(form).toHaveCount(0);
    await expect(page.getByTestId('envelope-balance')).toHaveText('Empty');
    expect(await balances()).toEqual([]);
});

test('money a kid takes out waits for a parent on another device, who declines it, and it is back', async ({ page, browser }) => {
    test.slow();
    await openElisMoney(page);
    await deposit(page, '20');
    await expect(page.getByTestId('envelope-balance')).toContainText('20.00');
    await signOut(page);
    await signInAs(page, 'Eli');

    await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
    const form = page.getByRole('dialog');
    await expect(form).toContainText('A parent has to agree to this.');
    await form.locator('#withdraw-amount').fill('5');
    await form.locator('#withdraw-description').fill('A kite');
    await form.getByRole('button', { name: 'Ask to Withdraw' }).click();
    await expect(form).toHaveCount(0);
    const waiting = page.getByRole('region', { name: 'Waiting for a Parent' });
    await expect(waiting).toContainText('$5.00A kite');
    await expect(waiting.getByRole('button', { name: /^Take Back/ })).toBeVisible();
    await expect(page.getByTestId('envelope-balance')).toContainText('15.00');
    await expect(page.getByTestId('withdrawals-notice')).toHaveCount(0);

    const other = await secondDevice(browser);
    await openAsDana(other, '/calendar');
    await expect(other.getByTestId('withdrawals-notice')).toContainText('Eli wants to withdraw $5.00.');
    await other.getByRole('button', { name: 'Review' }).click();
    await other.getByRole('button', { name: 'Decline: $5.00 for Eli' }).click();
    await other.getByLabel('Why (optional)').fill('Not today');
    await other.getByRole('dialog').getByRole('button', { name: 'Decline', exact: true }).click();
    await expect(other.getByRole('dialog')).toHaveCount(0);
    await expect(other.getByTestId('withdrawals-notice')).toHaveCount(0);
    await other.context().close();

    await expect(waiting).toHaveCount(0);
    await expect(page.getByTestId('envelope-balance')).toContainText('20.00');
    await page.getByRole('button', { name: 'View History' }).click();
    await expect(page.getByText('Declined by Dana: Not today')).toBeVisible();
    await expect(page.getByTestId(/^balance-after-/)).toHaveText(['Total $20.00', 'Total $15.00', 'Total $20.00']);
});

test('clothes money goes straight into Clothes, and a form opened before it arrives says it is waiting', async ({ page, context, browser }) => {
    test.slow();
    await openElisMoney(page);
    await envelope('Clothes');
    await expect(page.getByTestId('envelope')).toHaveCount(2);
    const other = await secondDevice(browser);
    await openElisMoney(other);
    await expect(other.getByTestId('envelope')).toHaveCount(2);

    const reason = (on: Page) => on.getByRole('dialog').getByTestId('why-not');
    const openTransfer = (on: Page) => on.getByRole('button', { name: 'Transfer funds from Clothes envelope' }).click();

    await withSyncHeld(async () => {
        await deposit(page, '25', 'Clothes');
        expect(await balances()).toEqual([{ name: 'Clothes', currency: 'USD', amount: 25 }]);
        await openTransfer(page);
        await expect(reason(page)).toHaveText('Waiting for the new balance');
        await expect(page.getByRole('dialog').getByRole('button', { name: 'Confirm Transfer' })).toBeDisabled();

        // The connection going altogether changes nothing: it is still waiting for the same thing.
        await context.setOffline(true);
        await expect(reason(page)).toHaveText('Waiting for the new balance');
        await context.setOffline(false);

        // The other device made no deposit, so as far as it knows the envelope is simply empty.
        await openTransfer(other);
        await expect(reason(other)).toHaveText('Clothes is empty');
    });

    // Both are sent the balance, and each form carries on from where it stood.
    await expect(reason(other)).toHaveText('Enter an amount', { timeout: 30_000 });
    await expect(reason(page)).toHaveText('Enter an amount', { timeout: 30_000 });
    await other.context().close();
    await page.locator('#transfer-amount').fill('5');
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm Transfer' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(balances).toEqual([
        { name: 'Clothes', currency: 'USD', amount: 20 },
        { name: 'Savings', currency: 'USD', amount: 5 },
    ]);
});

for (const width of [390, 1280]) {
    test(`the payday page has no date to simulate at ${width} px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        await openAsDana(page, '/allowance-distribution');
        await expect(page.getByRole('heading', { name: 'Allowance Distribution' })).toBeVisible();
        await expect(page.getByText('Set a family payday to include')).toBeVisible();
        await expect(page.getByText(/simulated/i)).toHaveCount(0);
        // Nor is there a debug clock on any page: this is the production build.
        await expect(page.getByRole('button', { name: 'Open Time Machine' })).toHaveCount(0);
    });
}
