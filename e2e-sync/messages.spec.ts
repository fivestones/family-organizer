import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { DEVICE_KEY, ELI, query, resetFamily } from './support/family';

// Messages on PowerSync, in two real browsers at once, against the real sync service and message routes.

test.beforeEach(async () => {
    await resetFamily();
});

async function openAs(page: Page, name: string, pin?: string) {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: 'http://127.0.0.1:3210' }]);
    await page.goto('/');
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await page.getByTestId('person-button').click();
    await page.getByTestId('person-option').filter({ hasText: name }).click();
    if (pin) {
        await page.getByTestId('pin-input').fill(pin);
        await page.getByTestId('pin-submit').click();
    }
    await expect(page.getByTestId('person-button')).toContainText(name);
    await page.goto('/messages');
    // The family thread, made when the page first opens, reaches the device and is opened. Two WebKit browsers at
    // once start their databases slowly on one machine, so this waits longer than the default.
    await expect(page.getByRole('heading', { name: 'Family', level: 2 })).toBeVisible({ timeout: 45_000 });
}

test('one kid writes in the family thread while another watches it: the other sees them typing, then the message', async ({ page: fay, playwright, browserName }) => {
    // Two devices are two browsers. Two pages of one WebKit share its network process and stall each other's sync.
    const otherDevice = await playwright[browserName].launch();
    const eli = await (await otherDevice.newContext({ baseURL: 'http://127.0.0.1:3210' })).newPage();
    await openAs(eli, 'Eli');
    await openAs(fay, 'Fay', '1357');

    const composer = eli.getByPlaceholder('Write a message...');
    await composer.click();
    await composer.pressSequentially('Dinner at six');
    await expect(fay.getByText('Eli is typing...')).toBeVisible();

    await eli.getByRole('button', { name: 'Send message' }).click();
    // In the thread, and as the thread's preview in the list.
    await expect(fay.getByText('Dinner at six')).toHaveCount(2);
    await expect(fay.getByText('Eli is typing...')).toBeHidden();
    expect(await query(`SELECT author_id, body FROM messages`)).toEqual([{ author_id: ELI, body: 'Dinner at six' }]);

    await otherDevice.close();
});
