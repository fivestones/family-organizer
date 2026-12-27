import { createHash } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { APP_URL, DANA, DEVICE_KEY, DISHES, ELI, FAY, LAUNDRY, query, resetFamily } from './support/family';
import { expectSynced, signInAs, signOut } from './support/session';

// A kitchen tablet nobody is logged in on, in a real browser, against the real sync service: a name is picked and
// chores are checked off, and everything else asks for a login
// (docs/chore-walkthroughs/large-families/implementation-plan.md, section 9).

test.beforeEach(async () => {
    await resetFamily();
});

async function openChores(page: Page) {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: APP_URL }]);
    await page.goto('/chores');
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await expectSynced(page);
    await expect(chore(page, DISHES)).toBeVisible();
}

const ORDER: Record<string, number> = { [ELI]: 0, [FAY]: 1 };
const chore = (page: Page, choreId: string) => page.locator(`#chore-${choreId}`);
const person = (page: Page, choreId: string, memberId: string) => chore(page, choreId).locator('button[aria-pressed]:visible').nth(ORDER[memberId]);
const strip = (page: Page) => page.getByTestId('checking-off');
const asking = (page: Page) => page.getByTestId('ask-who');
const chip = (within: Locator, memberId: string) => within.locator(`[data-member-id="${memberId}"]`);
const checkoffs = () => query(`SELECT chore_id, completed_by, marked_by FROM chore_completions WHERE completed_at IS NOT NULL ORDER BY chore_id, completed_by`);
const history = () => query(`SELECT action_type, actor_id FROM history_events ORDER BY occurred_at`);
const loggedIn = (page: Page, name: string) => expect(page.getByTestId('person-button')).toHaveAttribute('data-member-name', name, { timeout: 30_000 });

test('a name is asked for once, beside the first chore, and then each chore is one tap', async ({ page, context }) => {
    await openChores(page);
    await expect(strip(page)).toContainText('Who’s checking off chores?');
    await person(page, DISHES, ELI).click();
    await expect(asking(page)).toContainText('Dishes is Eli’s chore.');
    await expect(chip(asking(page), ELI)).toHaveAttribute('data-owner', 'true');
    expect(await checkoffs()).toEqual([]);

    // Fay does it for him. She has a PIN, and is not asked for it.
    await chip(asking(page), FAY).click();
    await expect(asking(page)).toHaveCount(0);
    await expect(person(page, DISHES, ELI)).toHaveAttribute('aria-pressed', 'true');
    await expect(strip(page)).toContainText('Fay is checking off chores');
    await expect.poll(checkoffs).toEqual([{ chore_id: DISHES, completed_by: ELI, marked_by: FAY }]);
    await expect.poll(history).toEqual([{ action_type: 'chore_marked_done', actor_id: FAY }]);

    // A wrong tap is taken back on the spot, with nobody logged in.
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(person(page, DISHES, ELI)).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(checkoffs).toEqual([]);
    await person(page, DISHES, ELI).click();
    await expect.poll(checkoffs).toEqual([{ chore_id: DISHES, completed_by: ELI, marked_by: FAY }]);

    // Her own is one tap, and nobody else's name goes on it.
    await person(page, DISHES, FAY).click();
    await expect(asking(page)).toHaveCount(0);
    await expect.poll(checkoffs).toEqual([{ chore_id: DISHES, completed_by: ELI, marked_by: FAY }, { chore_id: DISHES, completed_by: FAY, marked_by: null }]);

    // Another tab of the same browser has the same person picked, and either can say she is done.
    const second = await context.newPage();
    await second.goto('/chores');
    await expect(strip(second)).toContainText('Fay is checking off chores');
    await strip(second).getByRole('button', { name: 'Done' }).click();
    await expect(strip(page)).toContainText('Who’s checking off chores?');

    // Unchecking says who did it too.
    await person(page, DISHES, FAY).click();
    await chip(asking(page), ELI).click();
    await expect.poll(checkoffs).toEqual([{ chore_id: DISHES, completed_by: ELI, marked_by: FAY }]);
    await expect.poll(async () => (await history()).at(-1)).toEqual({ action_type: 'chore_marked_undone', actor_id: ELI });
    expect(await query(`SELECT 1 FROM auth_sessions WHERE family_member_id IS NOT NULL`)).toEqual([]);
});

test('with no network, names are picked and chores checked off, and they arrive saying who', async ({ page, context }) => {
    await openChores(page);
    await expectSynced(page);
    await context.setOffline(true);
    await chip(strip(page), FAY).click();
    await person(page, DISHES, FAY).click();
    await expect(person(page, DISHES, FAY)).toHaveAttribute('aria-pressed', 'true');
    await chip(strip(page), ELI).click();
    await expect(strip(page)).toContainText('Eli is checking off chores');
    await person(page, LAUNDRY, ELI).click();
    await expect(person(page, LAUNDRY, ELI)).toHaveAttribute('aria-pressed', 'true');
    expect(await checkoffs()).toEqual([]);

    await context.setOffline(false);
    await expect.poll(checkoffs, { timeout: 30_000 }).toEqual([
        { chore_id: DISHES, completed_by: FAY, marked_by: null },
        { chore_id: LAUNDRY, completed_by: ELI, marked_by: null },
    ]);
    await expect.poll(async () => (await history()).map((event) => event.actor_id)).toEqual([FAY, ELI]);
});

test('the names never move: not for a pick, a checkoff or a reload, on a phone, a tablet or a laptop', async ({ page }) => {
    await openChores(page);
    const names = strip(page).getByTestId('names');
    const places = () => names.locator('button').evaluateAll((all) => all.map((each) => [each.textContent, Math.round((each as HTMLElement).offsetLeft), Math.round((each as HTMLElement).offsetTop), (each as HTMLElement).offsetWidth]));
    for (const width of [390, 800, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        const before = await places();
        expect(before.map(([name]) => String(name).slice(1))).toEqual(['Dana', 'Eli', 'Fay']);
        await chip(strip(page), FAY).click();
        await expect(chip(strip(page), FAY)).toHaveAttribute('aria-pressed', 'true');
        expect(await places()).toEqual(before);
        await person(page, DISHES, ELI).click();
        expect(await places()).toEqual(before);
        await page.reload();
        await expect(strip(page)).toContainText('Fay is checking off chores');
        expect(await places()).toEqual(before);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        await strip(page).getByRole('button', { name: 'Done' }).click();
        await expect(strip(page)).toContainText('Who’s checking off chores?');
        expect(await places()).toEqual(before);
    }
    // On a phone a longer family stays on one line, which scrolls far enough to show whoever is picked.
    await query(`INSERT INTO family_members (id, name, role, sort_order) SELECT gen_random_uuid(), name, 'child', 3 + place FROM unnest(ARRAY['Bernadette', 'Christopher', 'Josephine', 'Maximilian']) WITH ORDINALITY AS more (name, place)`);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(names.locator('button')).toHaveCount(7);
    expect(new Set((await places()).map(([, , top]) => top)).size).toBe(1);
    await names.locator('button').last().click();
    await expect(strip(page)).toContainText('Maximilian is checking off chores');
    await names.evaluate((line) => (line.scrollLeft = 0));
    await page.reload();
    await expect(names.locator('button').last()).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('a name clears after three minutes, a login after fifteen, and neither needs the network', async ({ page, context }) => {
    const at = (minutes: number) => page.clock.setFixedTime(new Date(Date.UTC(2026, 10, 6, 12, minutes)));
    await at(0);
    await openChores(page);
    await chip(strip(page), FAY).click();
    await at(2);
    await person(page, DISHES, FAY).click();
    await expect(person(page, DISHES, FAY)).toHaveAttribute('aria-pressed', 'true');
    await at(4);
    await person(page, LAUNDRY, FAY).click();
    await expect(asking(page)).toHaveCount(0);
    await expect(person(page, LAUNDRY, FAY)).toHaveAttribute('aria-pressed', 'true');
    // Nobody has touched it for four minutes. The next tap is somebody new's, so it asks who that is.
    await at(8);
    await person(page, DISHES, ELI).click();
    await expect(asking(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(person(page, DISHES, ELI)).toHaveAttribute('aria-pressed', 'false');

    await signInAs(page, 'Eli');
    await expect(strip(page)).toContainText('Eli is logged in');
    await expectSynced(page);
    await context.setOffline(true);
    await at(22);
    await page.mouse.move(300, 300);
    await loggedIn(page, 'Eli');
    await at(38);
    await page.mouse.move(310, 310);
    await loggedIn(page, '');
    await expect(strip(page)).toContainText('Who’s checking off chores?');
    await expect(person(page, DISHES, FAY)).toHaveAttribute('aria-pressed', 'true');
    await context.setOffline(false);
    await expectSynced(page, { timeout: 30_000 });

    // Someone who asked to be remembered is still there the next day.
    await signInAs(page, 'Eli', undefined, { remember: true });
    await expect(strip(page)).toHaveText('Logged in as EliFamily');
    await at(60 * 20);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Eli’s chores for Saturday, November 7' })).toBeVisible();
    await loggedIn(page, 'Eli');
});

test('a chore checked off just before a login is done for whoever logs in, and picking a name after it logs them out', async ({ page }) => {
    await openChores(page);
    await chip(strip(page), FAY).click();
    await person(page, DISHES, ELI).click();
    await signInAs(page, 'Eli');
    await expect(person(page, DISHES, ELI)).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Family', exact: true }).click();

    await chip(strip(page), FAY).click();
    await loggedIn(page, '');
    await expect(strip(page)).toContainText('Fay is checking off chores');
    await expect(page.getByText('Eli is logged out').first()).toBeVisible();
    await person(page, DISHES, FAY).click();
    await expect.poll(checkoffs).toEqual([{ chore_id: DISHES, completed_by: ELI, marked_by: FAY }, { chore_id: DISHES, completed_by: FAY, marked_by: null }]);
    await expect.poll(async () => (await query(`SELECT state FROM auth_sessions WHERE family_member_id = $1`, [ELI]))[0]?.state).toBe('ended');
});

test('a countdown asks who it is, and runs only for them', async ({ page }) => {
    await openChores(page);
    await page.goto('/countdown');
    const panel = (memberId: string) => page.getByTestId(`countdown-panel-${memberId}`);
    const people = page.getByRole('group', { name: 'People on screen' });
    for (const [name, id] of [['Eli', ELI], ['Fay', FAY]]) if (!(await panel(id).isVisible())) await people.getByRole('button', { name }).click();
    const runs = () => query(`SELECT family_member_id, status FROM countdown_runs`);

    // Somebody else's: she is picked, and it isn't started.
    await panel(ELI).getByRole('button', { name: 'Start', exact: true }).click();
    await expect(asking(page)).toContainText('Who’s starting this?');
    await chip(asking(page), FAY).click();
    await expect(page.getByText('This is Eli’s countdown').first()).toBeVisible();
    expect(await runs()).toEqual([]);

    // Her own starts at once, now that she is picked.
    await panel(FAY).getByRole('button', { name: 'Start', exact: true }).click();
    await expect.poll(runs).toEqual([{ family_member_id: FAY, status: 'running' }]);
    await panel(FAY).getByRole('button', { name: 'Done', exact: true }).click();
    await expect.poll(checkoffs).toEqual([{ chore_id: DISHES, completed_by: FAY, marked_by: null }]);
    await expect.poll(async () => (await history()).map((event) => event.actor_id)).toEqual([FAY]);
});

test('a task asks who is doing it, and records them', async ({ page }) => {
    await query(`WITH series AS (INSERT INTO task_series (id, name, family_member_id, chore_id, start_date) VALUES (gen_random_uuid(), 'Reading', $1, $2, '2026-01-01') RETURNING id)
        INSERT INTO tasks (id, task_series_id, title, sort_order, workflow_state, last_active_state) SELECT gen_random_uuid(), id, 'Chapter one', 0, 'not_started', 'not_started' FROM series`, [ELI, DISHES]);
    await openChores(page);
    const task = page.getByRole('listitem').filter({ hasText: 'Chapter one' }).getByRole('checkbox');
    await task.click();
    await expect(asking(page)).toContainText('Chapter one is Eli’s task.');
    await expect(task).not.toBeChecked();
    await chip(asking(page), FAY).click();
    await expect.poll(() => query(`SELECT workflow_state FROM tasks`)).toEqual([{ workflow_state: 'done' }]);
    expect(await query(`SELECT actor_id, affected_person_id FROM task_updates`)).toEqual([{ actor_id: FAY, affected_person_id: ELI }]);
});

test('anything else asks for a login, and a half-written message waits for whoever wrote it', async ({ page }) => {
    await openChores(page);
    await chip(strip(page), FAY).click();
    await page.getByRole('button', { name: 'Discuss this' }).click();
    const dialog = page.getByRole('dialog', { name: 'Fay, log in to discuss this' });
    await expect(dialog).toContainText('Leave this off on a device you share.');
    await dialog.getByTestId('pin-input').fill('1357');
    await dialog.getByRole('button', { name: 'Continue as Fay' }).click();
    // It goes on to what she asked for.
    await expect(page).toHaveURL(/\/messages\?threadId=/, { timeout: 45_000 });
    await loggedIn(page, 'Fay');
    await expect(page.getByRole('heading', { name: 'Chores Board', level: 2 })).toBeVisible({ timeout: 45_000 });
    // She writes in the family's thread, which is the one the page opens for anybody.
    await page.getByRole('navigation', { name: 'Conversations' }).getByRole('button', { name: /^Family/ }).click();
    await expect(page.getByRole('heading', { name: 'Family', level: 2 })).toBeVisible({ timeout: 45_000 });
    const composer = page.getByRole('textbox', { name: 'Message', exact: true });
    await composer.fill('Can I swap with Eli on');
    await signOut(page);

    // The page is her own, so it closes with her, and asks whoever is next.
    await expect(page.getByTestId('log-in-first')).toBeVisible();
    await signInAs(page, 'Eli');
    await expect(page.getByRole('heading', { name: 'Family', level: 2 })).toBeVisible({ timeout: 45_000 });
    await expect(composer).toHaveValue('');
    await signOut(page);
    await signInAs(page, 'Fay', '1357');
    await expect(composer).toHaveValue('Can I swap with Eli on', { timeout: 45_000 });
    expect(await query(`SELECT 1 FROM messages`)).toEqual([]);
});

test('a parent takes someone off the login screen, and cannot take off the last parent', async ({ page }) => {
    await openChores(page);
    await signInAs(page, 'Dana', '2468');
    await page.goto('/settings');
    const settings = page.getByTestId('settings');
    const onLogin = page.getByRole('switch', { name: 'Show on the login screen' });
    await settings.getByRole('button', { name: /Dana.*XP today/ }).click();
    await expect(onLogin).toBeDisabled();
    await expect(settings).toContainText('One parent always stays');
    await settings.getByRole('button', { name: /Fay.*XP today/ }).click();
    await onLogin.click();
    await page.getByRole('button', { name: 'Save Member' }).click();
    await expect.poll(() => query(`SELECT show_on_login FROM family_members WHERE id IN ($1, $2) ORDER BY sort_order`, [DANA, FAY])).toEqual([{ show_on_login: true }, { show_on_login: false }]);

    await signOut(page);
    await page.goto('/chores');
    await expect(strip(page).getByTestId('names').locator('button')).toHaveText([/Dana/, /Eli/]);
    // She still has the dishes today, so her chores can still be found and checked off.
    await expect(page.getByRole('button', { name: /Fay.*XP today/ }).filter({ visible: true })).toHaveCount(1);
    await person(page, DISHES, FAY).click();
    await chip(asking(page), ELI).click();
    await expect.poll(checkoffs).toEqual([{ chore_id: DISHES, completed_by: FAY, marked_by: ELI }]);
});
