import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { DANA, DEVICE_KEY, query, resetFamily } from './support/family';

// The content page on PowerSync, in a real browser, against the real sync service.

test.beforeEach(async () => {
    await resetFamily();
});

async function openAsParent(page: Page) {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: 'http://127.0.0.1:3210' }]);
    await page.goto('/');
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await page.getByTestId('person-button').click();
    await page.getByTestId('person-option').filter({ hasText: 'Dana' }).click();
    await page.getByTestId('pin-input').fill('2468');
    await page.getByTestId('pin-submit').click();
    await expect(page.getByTestId('person-button')).toContainText('Dana');
    await page.goto('/content');
    await expect(page.getByRole('heading', { name: /Content & Culture/ })).toBeVisible();
}

test('a parent fills a queue and shows its first item, posts an announcement, and writes a rule twice', async ({ page }) => {
    await openAsParent(page);

    await page.getByRole('button', { name: 'New Category' }).click();
    await page.locator('#cat-name').fill('Word of the week');
    await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
    await page.getByRole('button', { name: 'Add Item' }).click();
    await page.locator('#item-title').fill('First word');
    await page.getByRole('dialog').getByRole('button', { name: 'Add to Queue' }).click();
    await expect(page.getByText('First word')).toBeVisible();
    await page.getByTitle('Make live now').click();
    await expect.poll(() => query(`SELECT i.title, i.status, c.slug FROM content_queue_items i JOIN content_categories c ON c.id = i.category_id`)).toEqual([
        { title: 'First word', status: 'live', slug: 'word-of-the-week' },
    ]);

    await page.getByRole('button', { name: 'Announcements' }).click();
    await page.getByRole('button', { name: 'New Announcement' }).click();
    await page.locator('#ann-title').fill('School closed Friday');
    await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
    await expect(page.getByText('School closed Friday')).toBeVisible();
    await expect.poll(() => query(`SELECT title, archived_at, created_by FROM announcements`)).toEqual([{ title: 'School closed Friday', archived_at: null, created_by: DANA }]);

    await page.getByRole('button', { name: 'Family Rules' }).click();
    await page.getByRole('button', { name: 'New Rule' }).click();
    await page.locator('#rule-title').fill('Rule A');
    await page.getByRole('dialog').locator('[contenteditable="true"]').fill('Version one');
    await page.getByRole('dialog').getByRole('button', { name: 'Create Rule' }).click();
    await expect(page.getByText('1. Rule A')).toBeVisible();
    await page.getByTitle('Edit rule').click();
    await page.getByRole('dialog').locator('[contenteditable="true"]').fill('Version two');
    await page.getByRole('dialog').getByRole('button', { name: /save/i }).click();
    await expect.poll(() => query(`SELECT v.version_number, v.rich_text_content LIKE '%Version two%' AS current FROM family_rules r JOIN family_rule_versions v ON v.id = r.active_version_id`)).toEqual([
        { version_number: 2, current: true },
    ]);
});
