import { expect, type Page } from '@playwright/test';

// Signing in as a person does, through the old app's menu and dialog: the menu at the top right opens the dialog
// (Switch User when someone is signed in, Log in when nobody is), unless a parent's page has opened it already;
// then the person, their PIN if they have one, and Continue.

/** The sign-in dialog, when it is open. */
const loginDialog = (page: Page) => page.getByRole('dialog').filter({ has: page.getByTestId('person-option') });

export async function signInAs(page: Page, name: string, pin?: string) {
    // A parent's page opens the dialog by itself, and may do so while the menu is being reached for, which covers it.
    await expect(async () => {
        if (await loginDialog(page).isVisible()) return;
        await page.getByTestId('person-button').click({ timeout: 3_000 });
        await page.getByTestId('switch-user').or(page.getByTestId('log-in')).first().click({ timeout: 3_000 });
        await expect(loginDialog(page)).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 30_000 });
    await loginDialog(page).getByTestId('person-option').filter({ hasText: name }).click();
    if (pin) await page.getByTestId('pin-input').fill(pin);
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
