import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { APP_URL, DANA, DEVICE_KEY, DISHES, ELI, FAY, LAUNDRY, query, resetFamily } from './support/family';
import { expectSynced, signInAs, signOut } from './support/session';

// The app on PowerSync, in a real browser, against the real sync service.

test.beforeEach(async () => {
    await resetFamily();
});

/**
 * Opens the app on an activated device. On a PowerSync deployment every address shows the app built on it.
 *
 * The activation cookie is put in place directly. The app marks it for secure connections only when it runs a
 * production build, and this test serves one over plain http, where WebKit will not keep such a cookie.
 */
async function open(page: Page) {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: APP_URL }]);
    await page.goto('/');
    await expect(page).toHaveURL(`${APP_URL}/`);
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await expect(page.getByTestId('sync-badge')).toContainText('Synced');
}



/** Opens Settings through the navigation, which folds into one menu when the header has no room for its groups. */
async function openSettingsFromNav(page: Page) {
    const overflow = page.getByTestId('main-nav-overflow-trigger');
    const admin = page.getByTestId('main-nav-group-trigger-admin');
    await expect(overflow.or(admin).first()).toBeVisible();
    if (await overflow.isVisible()) {
        await overflow.click();
        await page.getByTestId('main-nav-overflow-item-settings').click();
    } else {
        await admin.click();
        await page.getByTestId('main-nav-group-item-settings').click();
    }
}

// The chore page is the old one, drawn the same: a row per chore, with an avatar per person it is for, in the
// order they are assigned. Eli is first on both chores, Fay second.
const ORDER: Record<string, number> = { [ELI]: 0, [FAY]: 1 };
const chore = (page: Page, choreId: string) => page.locator(`#chore-${choreId}`);
const person = (page: Page, choreId: string, memberId: string) => chore(page, choreId).locator('button[aria-pressed]:visible').nth(ORDER[memberId]);
const completions = async () => (await query<{ completed_by: string }>(`SELECT completed_by FROM chore_completions WHERE completed_at IS NOT NULL`)).map((row) => row.completed_by);

async function openChores(page: Page) {
    await page.getByTestId('main-nav-link-chores').click();
    await expect(page).toHaveURL(/\/chores$/);
    await expect(chore(page, DISHES)).toBeVisible();
}

test('a device with nobody signed in is sent the family and its chores, and asks who before one is checked off', async ({ page }) => {
    await open(page);
    await openChores(page);

    // Nobody is signed in: the menu offers to log in.
    await expect(page.getByTestId('person-button')).toHaveAttribute('data-member-name', '');
    await expect(chore(page, DISHES)).toContainText('Dishes');
    await expect(chore(page, LAUNDRY)).toContainText('Up for Grabs');
    await expect(page.getByRole('heading', { name: /^Everybody’s chores for / })).toHaveCount(1);
    await person(page, DISHES, ELI).click();
    await expect(page.getByTestId('ask-who')).toContainText('Dishes is Eli’s chore.');
    await page.keyboard.press('Escape');
    await expect(person(page, DISHES, ELI)).toHaveAttribute('aria-pressed', 'false');
    // Another day's chores are not a name's to check off.
    await page.getByRole('button', { name: 'Next day' }).click();
    await person(page, DISHES, ELI).click();
    await expect(page.getByRole('dialog', { name: 'Who are you?' })).toBeVisible();
    expect(await completions()).toEqual([]);
});

test('a kid checks off their chore: it shows at once, reaches the server, and is there in a second tab', async ({ page, context }) => {
    await open(page);
    await signInAs(page, 'Eli');
    await openChores(page);

    await person(page, DISHES, ELI).click();

    await expect(person(page, DISHES, ELI)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(completions).toEqual([ELI]);
    await expect(page.getByTestId('sync-badge')).toContainText('Synced');

    const second = await context.newPage();
    await second.goto('/chores');
    await expect(second.getByTestId('person-button')).toHaveAttribute('data-member-name', 'Eli');
    await expect(person(second, DISHES, ELI)).toHaveAttribute('aria-pressed', 'true');

    // Unchecked in the second tab, it is unchecked in the first.
    await person(second, DISHES, ELI).click();
    await expect(person(page, DISHES, ELI)).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(completions).toEqual([]);
});

test('a kid checks off a sister\'s chore for her: it is hers, with his name on it', async ({ page }) => {
    await open(page);
    await signInAs(page, 'Eli');
    await openChores(page);

    await expect(page.getByRole('heading', { name: /^Eli’s chores for / })).toBeVisible();
    await expect(chore(page, DISHES).locator('button[aria-pressed]:visible')).toHaveCount(1);
    await page.getByRole('button', {name:'Family', exact:true}).click();
    await person(page, DISHES, FAY).click();

    await expect(person(page, DISHES, FAY)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => query(`SELECT completed_by, marked_by FROM chore_completions WHERE completed_at IS NOT NULL`)).toEqual([{ completed_by: FAY, marked_by: ELI }]);
    await expect(page.getByText(/Recorded for Fay/)).toBeVisible();
    await page.getByRole('button',{name:'Undo',exact:true}).click();
    await expect.poll(completions).toEqual([]);
});

test('a chore checked off with no network waits on the device and is sent when the network returns', async ({ page, context }) => {
    await open(page);
    await signInAs(page, 'Eli');
    await openChores(page);
    await expectSynced(page);
    await context.setOffline(true);

    await person(page, LAUNDRY, ELI).click();

    await expect(person(page, LAUNDRY, ELI)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('sync-badge')).toHaveAttribute('data-pending', '1');
    expect(await completions()).toEqual([]);

    await context.setOffline(false);
    await expect.poll(completions, { timeout: 30_000 }).toEqual([ELI]);
    await expect(page.getByTestId('sync-badge')).toContainText('Synced', { timeout: 30_000 });
});

test('a parent adds a chore with the old form: it is on the day at once and on the server', async ({ page }) => {
    await open(page);
    await signInAs(page, 'Dana', '2468');
    await openChores(page);

    await page.getByRole('button', { name: /add chore/i }).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('#title').fill('Water plants');
    await dialog.getByRole('button', { name: /^Eli$/ }).click();
    await dialog.getByRole('button', { name: /save chore/i }).click();

    await expect(page.locator('li[id^="chore-"]').filter({ hasText: 'Water plants' })).toBeVisible();
    await expect.poll(async () => query(`SELECT c.title, v.assignee_ids::text[] FROM chores c JOIN chore_versions v ON v.chore_id = c.id WHERE c.title = 'Water plants'`)).toEqual([{ title: 'Water plants', assignee_ids: [ELI] }]);
});

test('the app starts with no network from what it kept, and a chore checked off then is sent later', async ({ page, context, browserName }) => {
    // Playwright's WebKit cannot load or reload any page while offline: it stops with "WebKit encountered an
    // internal error" before the service worker is asked. That says nothing about Safari either way, so on WebKit
    // this is a check for a real iPad and iPhone (docs/powersync-staging.md).
    test.fixme(browserName === 'webkit', 'Playwright\'s WebKit cannot navigate while offline.');
    await open(page);
    await signInAs(page, 'Eli');
    // The page says when the service worker has kept everything it needs to start again without a server.
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-starts-offline', 'true', { timeout: 30_000 });
    await expectSynced(page);
    await context.setOffline(true);

    // Opened afresh, at the app's home address, with nothing to load it from but what was kept.
    expect((await page.goto('/chores'))?.ok()).toBe(true);
    await expect(page).toHaveURL(`${APP_URL}/chores`);
    await expect(page.getByTestId('person-button')).toHaveAttribute('data-member-name', 'Eli');
    await expect(chore(page, DISHES)).toBeVisible();

    await person(page, DISHES, ELI).click();
    await expect(person(page, DISHES, ELI)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('sync-badge')).toHaveAttribute('data-pending', '1');

    await context.setOffline(false);
    await expect.poll(completions, { timeout: 30_000 }).toEqual([ELI]);
});

test('a parent steps in with a PIN, sees the settings, and is signed out back to the kid', async ({ page }) => {
    await open(page);
    await signInAs(page, 'Eli', undefined, { remember: true });
    // Through the navigation, as a person would: the address is the old page's, and the page is the new one.
    await openSettingsFromNav(page);
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByTestId('parent-only')).toBeVisible();
    await expect(page.getByTestId('settings')).toHaveCount(0);

    await signInAs(page, 'Dana', '2468');
    await expect(page.getByTestId('settings')).toBeVisible();
    // A parent may check off for a kid, and the server records who pressed.
    await page.getByTestId('main-nav-link-chores').click();
    await expect(page).toHaveURL(/\/chores$/);
    await expect(page.getByRole('heading', { name: /^Everybody’s chores for / })).toBeVisible();
    await person(page, DISHES, FAY).click();
    await expect.poll(async () => query(`SELECT completed_by, marked_by FROM chore_completions`)).toEqual([{ completed_by: FAY, marked_by: (await query(`SELECT id FROM family_members WHERE name = 'Dana'`))[0].id }]);

    await signOut(page);
    await expect(page.getByTestId('person-button')).toHaveAttribute('data-member-name', 'Eli');
    await expect.poll(async () => (await query(`SELECT state FROM auth_sessions WHERE principal_type = 'parent'`))[0]?.state).toBe('ended');
});

test('the wrong PIN signs nobody in', async ({ page }) => {
    await open(page);
    await page.getByTestId('person-button').click();
    await page.getByTestId('log-in').click();
    await page.getByTestId('person-option').filter({ hasText: 'Fay' }).click();
    await page.getByTestId('pin-input').fill('0000');
    await page.getByTestId('pin-submit').click();

    await expect(page.getByText('That PIN is not right.').first()).toBeVisible();
    await expect(page.getByTestId('person-button')).toHaveAttribute('data-member-name', '');
    expect(await query(`SELECT 1 FROM auth_sessions WHERE family_member_id = $1`, [FAY])).toEqual([]);
});

test('a parent adds someone on the settings page: they are in the family at once and on the server, with a first envelope', async ({ page }) => {
    await open(page);
    await signInAs(page, 'Dana', '2468');
    await openSettingsFromNav(page);
    await expect(page.getByTestId('settings')).toBeVisible();
    // Every section of the old page that has been moved is here.
    for (const heading of ['Dashboard Widgets', 'Household Scheduling', 'Grade Types']) await expect(page.getByText(heading, { exact: false }).first()).toBeVisible();

    await page.getByRole('button', { name: 'Add Family Member' }).click();
    await page.locator('#name').fill('Gus');
    await page.getByRole('button', { name: 'Add Member' }).click();

    await expect.poll(async () => (await query<{ name: string }>(`SELECT name FROM family_members ORDER BY sort_order`)).map((row) => row.name)).toEqual(['Dana', 'Eli', 'Fay', 'Gus']);
    // The envelope is the server's to make, and is made once the member has reached it.
    await expect.poll(async () => query(`SELECT e.name FROM allowance_envelopes e JOIN family_members m ON m.id = e.family_member_id AND m.default_envelope_id = e.id WHERE m.name = 'Gus'`), { timeout: 20_000 }).toEqual([{ name: 'Savings' }]);
    // The sign-in dialog reads the same roster.
    await page.getByTestId('person-button').click();
    await page.getByTestId('switch-user').click();
    await expect(page.getByTestId('person-option').filter({ hasText: 'Gus' })).toBeVisible();
});

test('money: a kid\'s first envelope is made by the server, a deposit shows in its balance, and the history lists it', async ({ page }) => {
    await open(page);
    await signInAs(page, 'Dana', '2468');
    await page.getByTestId('main-nav-link-money').click();
    await expect(page).toHaveURL(/\/familyMemberDetail$/);

    const money = page.getByTestId('money-page');
    await money.getByRole('button', { name: 'Eli' }).click();
    // Nobody made this on the device: the page asked, the server made it, and it arrived by sync.
    await expect(money.getByTestId('envelope')).toHaveCount(1);
    await expect(money.getByTestId('envelope')).toContainText('Savings');
    await expect(money.getByTestId('envelope')).toContainText('Default');

    await page.locator('#deposit-amount').fill('12.50');
    await page.getByRole('button', { name: 'Deposit Funds' }).click();
    await expect(money.getByTestId('envelope-balance')).toContainText('12.50');
    expect(await query(`SELECT transaction_type, amount, currency FROM allowance_transactions WHERE transaction_type <> 'init'`)).toEqual([{ transaction_type: 'deposit', amount: 12.5, currency: 'USD' }]);

    // The list beside it shows what each member holds in all.
    await expect(money.getByRole('button', { name: /Eli/ })).toContainText('12.50');
});


test('a new device is let in from the activation page, which is the app on PowerSync\'s, and then opens the app', async ({ page, browserName }) => {
    // The production build marks the activation cookie secure, and Playwright's WebKit keeps no secure cookie over
    // plain http; every other test sets the cookie itself for the same reason.
    test.fixme(browserName === 'webkit', 'Playwright\'s WebKit keeps no secure cookie over plain http.');
    await page.goto('/activate');
    await page.getByPlaceholder('Paste key').fill(DEVICE_KEY);
    await page.locator('form').getByRole('button', { name: /activate/i }).click();

    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await expect(page.getByTestId('sync-badge')).toContainText('Synced');
});

test('an address with no page is not found, as in the old app', async ({ page }) => {
    await open(page);
    const response = await page.goto('/no-such-page');
    expect(response?.status()).toBe(404);
});

// The family's days, west and east of UTC. The walkthroughs ran these dates in Chicago and Kathmandu and found a
// chore missing on its first day, a Saturday chore missing on Saturday, Nov 1 missing from the date strip and the
// heading a day behind the strip. The browser's clock and zone are set; the server keeps its own.

const dueDays = () => query<{ date_due: string }>(`SELECT date_due::text FROM chore_completions WHERE completed_at IS NOT NULL ORDER BY date_due`);

/** The days on the strip, in order. */
const stripDays = (page: Page) => page.locator('[data-day]').evaluateAll((cards) => cards.map((card) => (card as HTMLElement).dataset.day));

test.describe('in Chicago, where the clocks go back on Nov 1', () => {
    test.use({ timezoneId: 'America/Chicago' });

    test('a daily chore is on its first day, a Saturday chore on Saturday, and each day once on the strip', async ({ page }) => {
        await query(`UPDATE chore_versions SET effective_from = '2026-11-02', start_date = '2026-11-02' WHERE chore_id = $1`, [DISHES]);
        await query(`UPDATE chore_versions SET effective_from = '2026-11-07', start_date = '2026-11-07', rrule = 'FREQ=WEEKLY;BYDAY=SA' WHERE chore_id = $1`, [LAUNDRY]);
        // Monday Nov 2, 6:30 pm in Chicago: already Tuesday in UTC.
        await page.clock.setFixedTime(new Date('2026-11-03T00:30:00Z'));
        await open(page);
        await signInAs(page, 'Eli');
        await openChores(page);

        await expect(page.getByRole('heading', { name: 'Eli’s chores for Monday, November 2' })).toBeVisible();
        const days = await stripDays(page);
        expect(days).toContain('2026-11-01');
        expect(new Set(days).size).toBe(days.length);
        await expect(page.locator('[data-day="2026-11-02"]')).toHaveAttribute('aria-pressed', 'true');
        await expect(chore(page, LAUNDRY)).toHaveCount(0);

        await person(page, DISHES, ELI).click();
        await expect.poll(dueDays).toEqual([{ date_due: '2026-11-02' }]);

        // Saturday is five days on, one civil day at a time.
        for (let step = 0; step < 5; step += 1) await page.getByRole('button', { name: 'Next day' }).click();
        await expect(page.getByRole('heading', { name: 'Eli’s chores for Saturday, November 7' })).toBeVisible();
        await expect(chore(page, LAUNDRY)).toBeVisible();
        await page.getByRole('button', { name: 'Next day' }).click();
        await expect(page.getByRole('heading', { name: 'Eli’s chores for Sunday, November 8' })).toBeVisible();
        await expect(chore(page, LAUNDRY)).toHaveCount(0);
    });
});

test.describe('on a device in Kathmandu, in a family that keeps Chicago time', () => {
    test.use({ timezoneId: 'Asia/Kathmandu' });

    test("the day is the family's, not the device's", async ({ page }) => {
        await query(`INSERT INTO settings (name, value) VALUES ('householdTimeZone', to_jsonb('America/Chicago'::text))`);
        // Saturday Nov 7, 9 pm in Chicago; Sunday morning in Kathmandu.
        await page.clock.setFixedTime(new Date('2026-11-08T03:00:00Z'));
        await open(page);
        await signInAs(page, 'Eli');
        await openChores(page);

        await expect(page.getByRole('heading', { name: 'Eli’s chores for Saturday, November 7' })).toBeVisible();
        await person(page, DISHES, ELI).click();
        await expect.poll(dueDays).toEqual([{ date_due: '2026-11-07' }]);
    });
});

test.describe('the chore form in Chicago', () => {
    test.use({ timezoneId: 'America/Chicago' });

    test("a new weekly chore's weekday follows its start date, and a repeat that begins later is pointed out", async ({ page }) => {
        // Monday Nov 2, 6:30 pm in Chicago.
        await page.clock.setFixedTime(new Date('2026-11-03T00:30:00Z'));
        await open(page);
        await signInAs(page, 'Dana', '2468');
        await openChores(page);

        await page.getByRole('button', { name: /add chore/i }).click();
        const dialog = page.getByRole('dialog');
        await dialog.locator('#title').fill('Saturday sweep');
        await dialog.getByRole('button', { name: /^Eli$/ }).click();
        await dialog.locator('#chore-repeat-mode').selectOption('weekly');
        await expect(dialog.getByTestId('chore-first-occurrences')).toContainText('First due Mon, Nov 2');

        // The walkthrough moved the start to Saturday and kept a hidden Monday repeat.
        await dialog.locator('#startDate').fill('2026-11-07');
        const firstDue = dialog.getByTestId('chore-first-occurrences');
        await expect(firstDue).toContainText('First due Sat, Nov 7');
        await expect(firstDue).toContainText('then Sat, Nov 14');
        await expect(firstDue).not.toContainText('Check the days');

        // A repeat written out by hand that misses the start date is shown with its real first day, and questioned
        // when that is a week or more away.
        await dialog.locator('#chore-repeat-mode').selectOption('rrule');
        await dialog.locator('#chore-advanced-rrule').fill('FREQ=WEEKLY;BYDAY=MO');
        await expect(firstDue).toContainText('First due Mon, Nov 9');
        await expect(firstDue).not.toContainText('Check the days');
        await dialog.locator('#chore-advanced-rrule').fill('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO');
        await expect(firstDue).toContainText('It starts Saturday, November 7, but this repeat first falls on Monday, November 16. Check the days');

        await dialog.locator('#chore-repeat-mode').selectOption('weekly');
        await dialog.getByRole('button', { name: /save chore/i }).click();
        await expect
            .poll(async () => query<{ start_date: string; rrule: string }>(`SELECT v.start_date::text, v.rrule FROM chores c JOIN chore_versions v ON v.chore_id = c.id WHERE c.title = 'Saturday sweep'`))
            .toEqual([{ start_date: '2026-11-07', rrule: expect.stringContaining('BYDAY=SA') }]);
    });
});

test('shared chore controls distinguish names and fit phones and a portrait tablet after handoff', async ({page})=>{
    const errors: string[]=[];
    page.on('pageerror', err=> errors.push(err.message));
    await open(page);
    await signInAs(page,'Eli');
    await openChores(page);
    await signInAs(page,'Fay','1357');
    await expect(page.getByRole('heading', { name: /^Fay’s chores for / })).toBeVisible();
    await page.getByRole('button',{name:'Family',exact:true}).click();
    await query("UPDATE family_members SET name=CASE WHEN id=$1 THEN 'Sam Lake' ELSE 'Sam Hill' END WHERE id IN ($1,$2)",[ELI,FAY]);
    for(const width of [375,390,820]){
        await page.setViewportSize({width,height:940});
        await expect(chore(page,DISHES).getByRole('button',{name:/Sam Lake, Dishes, pending/})).toBeVisible();
        await expect(chore(page,DISHES).getByText('Sam Hill',{exact:true}).filter({visible:true})).toBeVisible();
        expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    expect(errors).toEqual([]);
});

test('future credit requires confirmation, queues offline for Monday and can be reopened',async ({page,context})=>{
    await query("INSERT INTO allowance_paydays (id,version,effective_from,rrule,start_date,payout_delay_days,created_at,request_id) VALUES(gen_random_uuid(),1,'2026-11-02','FREQ=WEEKLY;BYDAY=MO','2026-11-02',1,now(),gen_random_uuid())");
    await page.clock.setFixedTime(new Date('2026-11-15T12:00:00Z'));
    await open(page);
    await signInAs(page,'Eli');
    await openChores(page);
    await page.getByRole('button',{name:'Next day'}).click();
    await expect(page.getByRole('heading',{name:'Eli’s chores for Monday, November 16'})).toBeVisible();
    const mark = person(page,DISHES,ELI);
    await mark.click();
    const dialog=page.getByRole('dialog',{name:'Mark ahead of schedule?'});
    await expect(dialog).toContainText('the allowance period Monday, November 16 to Sunday, November 22');
    await dialog.getByRole('button',{name:'Cancel'}).click();
    await expect(mark).toHaveAttribute('aria-pressed','false');
    expect(await dueDays()).toEqual([]);
    await context.setOffline(true);
    await mark.click();
    await dialog.getByRole('button',{name:'Mark early for Monday, November 16'}).click();
    await expect(mark).toHaveAttribute('aria-pressed','true');
    expect(await dueDays()).toEqual([]);
    await context.setOffline(false);
    await expect.poll(dueDays,{timeout:30000}).toEqual([{date_due:'2026-11-16'}]);
    await mark.click();
    await expect.poll(dueDays).toEqual([]);
});

test('a parent gives a child days off a chore each does for themselves, and the return date stays theirs', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-06T12:00:00Z'));
    await open(page);
    await signInAs(page, 'Dana', '2468');
    await openChores(page);
    await chore(page, DISHES).getByRole('button', { name: 'Dishes', exact: true }).click();
    await page.getByRole('button', { name: 'Time off', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Time off', exact: true });
    await dialog.getByLabel('Back on').fill('2026-11-09');
    await expect(dialog.getByRole('region', { name: 'What changes' })).toContainText('Skipped: Dishes');
    await dialog.getByRole('button', { name: 'Save time off' }).click();
    await expect(dialog).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(chore(page, DISHES).locator('button[aria-pressed]:visible')).toHaveCount(1);
    await expect.poll(() => query('SELECT family_member_id, first_day::text, return_day::text FROM time_off')).toEqual([{ family_member_id: ELI, first_day: '2026-11-06', return_day: '2026-11-09' }]);
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Next day' }).click();
    await expect(chore(page, DISHES).locator('button[aria-pressed]:visible')).toHaveCount(2);
});

test('a day with everyone away says so, and naming who covers puts the job on their list', async ({ page, context }) => {
    // Eli and Fay take turns with the dishes. November 6 is Fay's, and Eli is away already.
    await query("UPDATE chore_versions SET rotation_type = 'daily' WHERE chore_id = $1", [DISHES]);
    await query("INSERT INTO time_off (id, family_member_id, first_day, return_day, every_chore) VALUES (gen_random_uuid(), $1, '2026-11-06', '2026-11-07', true)", [ELI]);
    await page.clock.setFixedTime(new Date('2026-11-06T12:00:00Z'));
    await open(page);
    await signInAs(page, 'Dana', '2468');
    await openChores(page);
    // A turn that passes to nobody is said only where it happens.
    await expect(page.getByText(/has no one today/)).toHaveCount(0);

    await expectSynced(page);
    await context.setOffline(true);
    await chore(page, DISHES).getByRole('button', { name: 'Dishes', exact: true }).click();
    await page.getByRole('button', { name: 'Time off', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Time off', exact: true });
    await dialog.getByLabel('Who is away').selectOption({ label: 'Fay' });
    await dialog.getByLabel('Back on').fill('2026-11-08');
    await expect(dialog.getByLabel('Who takes the turns')).toHaveValue('rotation');
    await dialog.getByRole('button', { name: 'Save time off' }).click();
    // The dishes are no one's now, so they are off the list and their details have closed.
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(chore(page, DISHES)).toHaveCount(0);

    await expect(page.getByText('1 job has no one today')).toBeVisible();
    await page.getByRole('button', { name: 'Choose who covers' }).click();
    await dialog.getByLabel('Who takes the turns').selectOption({ label: 'Dana' });
    await dialog.getByRole('button', { name: 'Save time off' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('1 job has no one today')).toHaveCount(0);
    await expect(chore(page, DISHES)).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    const box = chore(page, DISHES).locator('button[aria-pressed]:visible');
    await expect(box).toHaveCount(1);
    await box.click();
    await context.setOffline(false);
    await expect.poll(completions, { timeout: 30000 }).toEqual([DANA]);
    expect(await query('SELECT j.cover, j.cover_by FROM time_off_jobs j JOIN time_off o ON o.id = j.time_off_id WHERE o.family_member_id = $1', [FAY])).toEqual([{ cover: 'person', cover_by: DANA }]);
    // The day after is Eli's again, as it would have been.
    await page.getByRole('button', { name: 'Next day' }).click();
    await expect(chore(page, DISHES)).toContainText('Eli');
});

test('a parent skips the day\'s chores with no network, the turn waits a day, and one is put back', async ({ page, context }) => {
    // Eli and Fay take turns with the dishes. November 6 is Fay's.
    await query("UPDATE chore_versions SET rotation_type = 'daily' WHERE chore_id = $1", [DISHES]);
    await page.clock.setFixedTime(new Date('2026-11-06T12:00:00Z'));
    await open(page);
    await signInAs(page, 'Dana', '2468');
    await openChores(page);

    await expectSynced(page);
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Not today' }).click();
    await page.getByRole('menuitem', { name: 'Skip chores…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Skip chores today' });
    await dialog.getByRole('checkbox', { name: 'Select all' }).click();
    await expect(dialog.getByRole('region', { name: 'What changes' })).toContainText('Dishes · Fay does it tomorrow instead.');
    await dialog.getByLabel('Reason (optional)').fill('Moving day');
    await dialog.getByRole('button', { name: 'Skip 2 chores' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(chore(page, DISHES)).toHaveCount(0);
    await expect(chore(page, LAUNDRY)).toHaveCount(0);
    const strip = page.getByRole('region', { name: 'Skipped chores' });
    await expect(strip).toContainText('2 chores are off today · Moving day');

    // The day after is hers, and the one after that Eli's: each a day later than it was.
    await page.getByRole('button', { name: 'Next day' }).click();
    await expect(chore(page, DISHES)).toContainText('Fay');
    await page.getByRole('button', { name: 'Next day' }).click();
    await expect(chore(page, DISHES)).toContainText('Eli');
    await page.getByRole('button', { name: 'Previous day' }).click();
    await page.getByRole('button', { name: 'Previous day' }).click();
    await context.setOffline(false);
    const skips = () => query('SELECT chore_id, day::text, entered_on::text, reason, skipped_by FROM chore_skips ORDER BY chore_id = $1 DESC', [DISHES]);
    const entry = { day: '2026-11-06', entered_on: '2026-11-06', reason: 'Moving day', skipped_by: DANA };
    await expect.poll(skips, { timeout: 30000 }).toEqual([{ chore_id: DISHES, ...entry }, { chore_id: LAUNDRY, ...entry }]);

    await strip.getByRole('button', { name: 'Show' }).click();
    await strip.getByRole('button', { name: 'Put back Laundry' }).click();
    await expect(chore(page, LAUNDRY)).toBeVisible();
    await expect(strip).toContainText('Dishes is off today');
    await expect.poll(skips).toEqual([{ chore_id: DISHES, ...entry }]);

    // The rest of the family sees why the dishes are gone, and cannot bring them back.
    await signOut(page);
    await signInAs(page, 'Fay', '1357');
    await expect(strip).toContainText('Dishes is off today · Moving day');
    await strip.getByRole('button', { name: 'Show' }).click();
    await expect(strip.getByRole('button', { name: /^Put/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Not today' })).toHaveCount(0);

    // A parent gives Fay the day off from the same menu.
    await signOut(page);
    await signInAs(page, 'Dana', '2468');
    await page.getByRole('button', { name: 'Not today' }).click();
    await page.getByRole('menuitem', { name: 'Fay' }).click();
    const off = page.getByRole('dialog', { name: 'Time off', exact: true });
    await expect(off.getByLabel('Who is away')).toHaveValue(FAY);
    await expect(off.getByLabel('First day off')).toHaveValue('2026-11-06');
    await expect(off.getByLabel('Back on')).toHaveValue('2026-11-07');
});

test('time away that repeats is entered once in Settings, and says itself wherever it matters', async ({ page }) => {
    // A Friday, and Eli is at his dad's from this afternoon, every other week.
    await page.clock.setFixedTime(new Date('2026-11-06T12:00:00Z'));
    await open(page);
    await signInAs(page, 'Dana', '2468');
    await openSettingsFromNav(page);
    await page.getByTestId('settings').getByRole('button', { name: /Eli.*XP today/ }).click();
    const card = page.getByRole('region', { name: 'Time away' });
    await expect(card).toContainText('Eli has no time away planned.');
    await card.getByRole('button', { name: 'Add time away' }).click();
    const dialog = page.getByRole('dialog', { name: 'Time off', exact: true });
    await dialog.getByLabel('Repeats').selectOption({ label: 'Every other week' });
    await expect(dialog.getByLabel('Back on')).toHaveValue('2026-11-13');
    await dialog.getByRole('switch', { name: 'Eli leaves and comes back in the afternoon' }).click();
    await expect(dialog.getByRole('region', { name: 'What changes' })).toContainText('After that, the same every other week.');
    await dialog.getByRole('button', { name: 'Save time off' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(card.getByRole('button', { name: /^Fri to Thu every other week/ })).toBeVisible();
    await expect.poll(() => query('SELECT first_day::text, return_day::text, repeat_weeks, from_afternoon, every_chore FROM time_off')).toEqual([
        { first_day: '2026-11-06', return_day: '2026-11-13', repeat_weeks: 2, from_afternoon: true, every_chore: true },
    ]);

    // The day list: his part of the dishes is off it, and his row says when he is back.
    await openChores(page);
    const row = page.getByRole('button', { name: /Eli/ }).filter({ hasText: 'XP today' }).filter({ visible: true });
    await expect(row).toContainText('Away until Fri, Nov 13');
    await expect(chore(page, DISHES).locator('button[aria-pressed]:visible')).toHaveCount(1);

    // The form of a new job says it too.
    await page.getByRole('button', { name: /Add Chore/ }).filter({ visible: true }).first().click();
    const form = page.getByRole('dialog');
    await form.getByRole('button', { name: 'Eli', exact: true }).click();
    await expect(form).toContainText('Eli is away every other week from Friday. Nobody covers this then.');
    await page.keyboard.press('Escape');
    await expect(form).toHaveCount(0);

    // A week on he is home, and the week after that he is away again.
    for (let i = 0; i < 7; i += 1) await page.getByRole('button', { name: 'Next day' }).click();
    await expect(chore(page, DISHES).locator('button[aria-pressed]:visible')).toHaveCount(2);
    await expect(row).not.toContainText('Away');
    for (let i = 0; i < 7; i += 1) await page.getByRole('button', { name: 'Next day' }).click();
    await expect(chore(page, DISHES).locator('button[aria-pressed]:visible')).toHaveCount(1);
    await expect(row).toContainText('Away until Fri, Nov 27');

    // The login picker is about today.
    await page.getByTestId('person-button').click();
    await page.getByTestId('switch-user').click();
    await expect(page.getByTestId('person-option').filter({ hasText: 'Eli' })).toContainText('Away until Fri, Nov 13');
    await expect(page.getByTestId('person-option').filter({ hasText: 'Fay' })).not.toContainText('Away');
});

test('family review distinguishes missed work and records both joint participants once', async ({page})=>{
    await query("INSERT INTO chore_completions (id,chore_id,completed_by,date_due,not_done) VALUES (gen_random_uuid(),$1,$2,'2026-11-09',true)",[DISHES,ELI]);
    await page.clock.setFixedTime(new Date('2026-11-09T12:00:00Z'));
    await open(page);
    await signInAs(page,'Dana','2468');
    await openChores(page);
    const panel=page.getByRole('region',{name:'Family review'});
    await expect(panel).toContainText('1 pending');
    await expect(panel).toContainText('1 Marked not done');
    await chore(page,DISHES).getByRole('button',{name:'Mark together'}).click();
    await page.getByRole('button',{name:'Confirm checkoffs'}).click();
    await expect(panel).toContainText('2 done');
    await expect.poll(completions).toEqual(expect.arrayContaining([ELI,FAY]));
    expect(await query('SELECT count(*)::int AS count FROM chore_completions WHERE marked_by IS NOT NULL')).toEqual([{count:2}]);
    await expect(page.getByRole('button',{name:'Mark together'})).toHaveCount(0);
});
