import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { DEVICE_KEY, ELI, query, resetFamily } from './support/family';

// The history page on PowerSync, in a real browser, against the real sync service.

test.beforeEach(async () => {
    await resetFamily();
});

test('the family\'s history shows what was done and who did it', async ({ page }) => {
    await query(
        `INSERT INTO history_events (id, occurred_at, domain, action_type, summary, source, actor_id, metadata) VALUES (gen_random_uuid(), now(), 'chores', 'chore_completed', 'Marked Dishes done', 'manual', $1, '{}')`,
        [ELI]
    );
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: 'http://127.0.0.1:3210' }]);
    await page.goto('/');
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await page.getByTestId('person-button').click();
    await page.getByTestId('person-option').filter({ hasText: 'Dana' }).click();
    await page.getByTestId('pin-input').fill('2468');
    await page.getByTestId('pin-submit').click();
    await expect(page.getByTestId('person-button')).toContainText('Dana');
    await page.goto('/history');

    await expect(page.getByRole('heading', { name: 'History', level: 1 })).toBeVisible();
    await expect(page.getByText('Marked Dishes done')).toBeVisible();
    await expect(page.getByText('Actor: Eli')).toBeVisible();
});
