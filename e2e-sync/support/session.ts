import { expect, type Page } from '@playwright/test';

// Signing in as a person does, through the old app's menu and dialog: the menu at the top right opens the dialog
// (Switch User when someone is signed in, Log in when nobody is), unless a parent's page has opened it already;
// then the person, their PIN if they have one, and Continue. A device is shared unless `remember` makes it theirs, and
// a login on a shared one is over after a quarter of an hour, which a test that moves the page's clock has to allow for.

/** The sign-in dialog, when it is open. */
const loginDialog = (page: Page) => page.getByRole('dialog').filter({ has: page.getByTestId('person-option') });

export async function signInAs(page: Page, name: string, pin?: string, { remember = false }: { remember?: boolean } = {}) {
    // A parent's page opens the dialog by itself, and may do so while the menu is being reached for, which covers it.
    await expect(async () => {
        if (await loginDialog(page).isVisible()) return;
        // A slow browser can open the menu and still not have finished the click in time, so it may be open already.
        const choice = page.getByTestId('switch-user').or(page.getByTestId('log-in')).first();
        if (!(await choice.isVisible())) await page.getByTestId('person-button').click({ timeout: 3_000 });
        await choice.click({ timeout: 3_000 });
        // With someone picked to check off chores, the dialog starts with them.
        const notThem = page.getByRole('button', { name: /^Not .+\?$/ });
        await expect(loginDialog(page).or(notThem)).toBeVisible({ timeout: 3_000 });
        if (await notThem.isVisible()) await notThem.click({ timeout: 3_000 });
        await expect(loginDialog(page)).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 30_000 });
    await loginDialog(page).getByTestId('person-option').filter({ hasText: name }).click();
    if (pin) await page.getByTestId('pin-input').fill(pin);
    if (remember) await page.getByRole('checkbox', { name: 'Remember me on this device' }).check();
    await page.getByTestId('pin-submit').click();
    // Signing in opens the person's own database, which Playwright's WebKit is slow to do with two browsers open.
    await expect(page.getByTestId('person-button')).toHaveAttribute('data-member-name', name, { timeout: 30_000 });
}

export async function signOut(page: Page) {
    await page.getByTestId('person-button').click();
    await page.getByTestId('sign-out').click();
}

/** The device has caught up with the server and has nothing left to send. */
export async function expectSynced(page: Page, options?: { timeout?: number }) {
    await expect(page.getByTestId('sync-badge')).toContainText('Synced', options);
}
