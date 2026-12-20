import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { databaseUrl, DEVICE_KEY, query, resetFamily } from './support/family';
import { signInAs, signOut } from './support/session';

const issueCode = () => execFileSync(process.execPath, ['scripts/powersync/first-parent-code.mjs'], {
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
}).trim();

test.use({ timezoneId: 'UTC' });
test.beforeEach(async () => resetFamily({ empty: true }));

test('activate a blank installation, create the first parent, add a child and assign a chore', async ({ page, context, browserName }) => {
    const expired = issueCode();
    const code = issueCode();
    if (browserName === 'webkit') {
        // The production activation cookie is secure. WebKit refuses it on this test stack's HTTP origin.
        await context.addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: 'http://127.0.0.1:3210' }]);
        await page.goto('/');
    } else {
        await page.goto('/activate');
        await page.getByPlaceholder('Paste key').fill(DEVICE_KEY);
        await page.locator('form').getByRole('button', { name: /activate/i }).click();
    }
    await expect(page.getByRole('heading', { name: 'Create first parent' })).toBeVisible();
    await page.getByLabel('Your name').fill('Morgan');
    await page.getByLabel('One-time setup code').fill(expired);
    await page.getByLabel('Parent PIN').fill('0426');
    await page.getByLabel('Confirm PIN').fill('0427');
    const submit = page.getByRole('button', { name: 'Create parent and continue' });
    await submit.click();
    await expect(page.locator('form').getByRole('alert')).toContainText('same PIN');
    await page.getByLabel('Confirm PIN').fill('0426');
    await submit.click();
    await expect(page.locator('form').getByRole('alert')).toContainText('incorrect or expired');
    await page.getByLabel('One-time setup code').fill(code);
    if (browserName === 'chromium') {
        await context.setOffline(true);
        await expect(submit).toBeDisabled();
        await context.setOffline(false);
        await expect(submit).toBeEnabled();
    }
    await submit.click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByTestId('person-button')).toHaveAttribute('data-member-name', 'Morgan');
    await page.getByRole('button', { name: 'Add Family Member' }).click();
    await page.locator('#name').fill('Sam');
    await page.getByRole('button', { name: 'Add Member' }).click();
    await expect.poll(async () => query('SELECT name FROM family_members ORDER BY sort_order')).toEqual([{ name: 'Morgan' }, { name: 'Sam' }]);
    await page.getByTestId('main-nav-link-chores').click();
    await page.getByRole('button', { name: 'Add Chore', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('#title').fill('Water herbs');
    await dialog.getByRole('button', { name: 'Sam', exact: true }).click();
    await dialog.getByRole('button', { name: 'Save Chore' }).click();
    await expect.poll(async () => query(`SELECT title, name FROM chores JOIN chore_assignees ON chores.id = chore_id
        JOIN family_members ON family_members.id = family_member_id`)).toEqual([{ title: 'Water herbs', name: 'Sam' }]);
    await page.reload();
    await expect(page.getByTestId('person-button')).toHaveAttribute('data-member-name', 'Morgan');
    await signOut(page);
    await expect(page.getByTestId('person-button')).toHaveAttribute('data-member-name', '');
    await signInAs(page, 'Morgan', '0426');
    await expect(page.getByText('Water herbs', { exact: true }).first()).toBeVisible();
});

test('two devices submit the same fresh code and only one parent and envelope are created', async ({ request }) => {
    const headers = { cookie: 'activation_token=' + createHash('sha256').update(DEVICE_KEY).digest('hex') };
    const endpoint = '/api/sync/first-parent';
    const code = issueCode();
    const responses = await Promise.all(['Morgan', 'Chris'].map((name) => request.post(endpoint, { headers, data: { name, code, pin: '0426' } })));
    expect(responses.map((r) => r.status()).sort()).toEqual([200, 409]);
    expect(await query('SELECT role FROM family_members')).toEqual([{ role: 'parent' }]);
    expect(await query('SELECT name FROM allowance_envelopes')).toEqual([{ name: 'Savings' }]);
    expect(await (await request.get(endpoint, { headers })).json()).toEqual({ status: 'initialized' });
    expect(() => issueCode()).toThrow();
});

test('an empty device waiting on sync cannot offer setup for an existing family', async ({ page, context }) => {
    await resetFamily();
    await context.addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: 'http://127.0.0.1:3210' }]);
    // No token means the device cannot have learned the roster from PowerSync.
    await page.route('**/api/sync/token', (route) => route.abort());
    const status = page.waitForResponse('**/api/sync/first-parent');
    await page.goto('/');
    expect(await (await status).json()).toEqual({ status: 'initialized' });
    await expect(page.getByTestId('person-button')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Create first parent' })).toHaveCount(0);
});
