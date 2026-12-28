import { createHash } from 'node:crypto';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { APP_URL, DANA, DEVICE_KEY, ELI, FAY, query, resetFamily } from './support/family';
import { expectSynced, signInAs } from './support/session';

// Messages on PowerSync, against the real sync service and message routes, with two real browsers at once where one
// person is to see what another does.

test.beforeEach(async () => {
    await resetFamily();
});

async function openAs(page: Page, name: string, pin?: string, { path = '/messages', opens = 'Family' }: { path?: string; opens?: string } = {}) {
    await page.context().addCookies([{ name: 'activation_token', value: createHash('sha256').update(DEVICE_KEY).digest('hex'), url: APP_URL }]);
    await page.goto('/');
    await expect(page.getByTestId('powersync-app')).toHaveAttribute('data-phase', 'ready');
    await signInAs(page, name, pin);
    await page.goto(path);
    // The family thread, made when the page first opens, reaches the device and is opened. Two WebKit browsers at
    // once start their databases slowly on one machine, so this waits longer than the default.
    await expect(page.getByRole('heading', { name: opens, level: 2 })).toBeVisible({ timeout: 45_000 });
}

/** One dot. */
const PICTURE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

const field = (page: Page) => page.getByRole('textbox', { name: 'Message', exact: true });
const said = (page: Page, text: string) => page.getByTestId('message').filter({ hasText: text });
/** Presses something of a message that is beside it while it is pointed at. */
async function inMenuOf(message: Locator, item: string) {
    await message.hover();
    await message.getByRole('button', { name: 'More about this message' }).click();
    await message.page().getByRole('menuitem', { name: item, exact: true }).click();
}

test.describe('with someone else there', () => {
    let otherDevice: Browser;
    let eli: Page;
    test.beforeEach(async ({ playwright, browserName }) => {
        // Two devices are two browsers. Two pages of one WebKit share its network process and stall each other's sync.
        otherDevice = await playwright[browserName].launch();
        eli = await (await otherDevice.newContext({ baseURL: APP_URL })).newPage();
        await openAs(eli, 'Eli');
    });
    test.afterEach(() => otherDevice.close());

    test('one kid writes in the family thread while another watches it: the other sees them typing, then the message', async ({ page: fay }) => {
        await openAs(fay, 'Fay', '1357');

        await field(eli).click();
        await field(eli).pressSequentially('Dinner at six');
        await expect(fay.getByText('Eli is typing…')).toBeVisible();

        await eli.getByRole('button', { name: 'Send message' }).click();
        await expect(said(fay, 'Dinner at six')).toHaveCount(1);
        await expect(fay.getByRole('navigation', { name: 'Conversations' }).getByText('Eli: Dinner at six')).toBeVisible();
        await expect(fay.getByText('Eli is typing…')).toBeHidden();
        // Sent, and never there twice, and read by whoever has it in front of them.
        await expect(said(eli, 'Dinner at six')).toHaveCount(1);
        await expect(said(eli, 'Dinner at six').getByLabel('Read by Fay')).toBeVisible();
        expect(await query(`SELECT author_id, body FROM messages`)).toEqual([{ author_id: ELI, body: 'Dinner at six' }]);
    });

    test('a parent asks for a message to be acknowledged, and sees who has', async ({ page: dana }) => {
        await openAs(dana, 'Dana', '2468');
        // Only a parent can ask.
        await expect(eli.getByRole('button', { name: 'Ask for an acknowledgment, or mark as urgent' })).toHaveCount(0);
        await dana.getByRole('button', { name: 'Ask for an acknowledgment, or mark as urgent' }).click();
        await dana.getByRole('menuitem', { name: /Ask everyone to acknowledge/ }).click();
        await field(dana).fill('Dentist at three');
        await field(dana).press('Enter');
        await expect(field(dana)).toHaveValue('');
        await expect(said(dana, 'Dentist at three')).toContainText('0 of 2 acknowledged');

        const asked = said(eli, 'Dentist at three');
        await asked.getByRole('button', { name: 'Acknowledge', exact: true }).click();
        await expect(asked).toContainText('You acknowledged · 1 of 2 acknowledged');
        await said(dana, 'Dentist at three').getByRole('button', { name: '1 of 2 acknowledged' }).click();
        const details = dana.getByRole('dialog', { name: 'Message details' });
        await expect(details.locator('section').filter({ hasText: 'Not acknowledged yet' })).toContainText('Fay');
        await expect(details.locator('section').filter({ has: dana.getByRole('heading', { name: 'Acknowledged', exact: true }) })).toContainText('Eli');
    });
});

test('a message is changed, answered, given a reaction and deleted', async ({ page }) => {
    await openAs(page, 'Dana', '2468');
    await field(page).fill('Diner at six');
    await field(page).press('Enter');
    // What is half written waits while a message is changed.
    await field(page).fill('And after that');
    await inMenuOf(said(page, 'Diner at six'), 'Edit');
    await expect(field(page)).toHaveValue('Diner at six');
    const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
    // It can be read without being pointed at.
    expect(await cancel.evaluate((button) => getComputedStyle(button).color)).toBe('rgb(44, 107, 237)');
    await cancel.click();
    await expect(field(page)).toHaveValue('And after that');

    await inMenuOf(said(page, 'Diner at six'), 'Edit');
    await field(page).fill('Dinner at six');
    await page.getByRole('button', { name: 'Save changes' }).click();
    const dinner = said(page, 'Dinner at six');
    await expect(dinner).toContainText('Edited');
    await expect(field(page)).toHaveValue('And after that');

    await dinner.first().hover();
    await dinner.first().getByRole('button', { name: 'React' }).click();
    await page.getByRole('button', { name: 'More reactions' }).click();
    await expect(page.getByRole('button', { name: 'React with 🎉' })).toBeVisible();
    await page.getByRole('button', { name: 'React with 👍' }).click();
    await expect(dinner.getByRole('button', { name: 'Reactions: 👍 You' })).toBeVisible();

    await dinner.first().hover();
    await dinner.first().getByRole('button', { name: 'Reply' }).click();
    await field(page).press('Enter');
    const answer = said(page, 'And after that');
    await expect(answer.getByRole('button', { name: 'Go to what You said' })).toContainText('Dinner at six');
    await expect.poll(() => query(`SELECT count(*)::int AS answers FROM messages WHERE reply_to_id IS NOT NULL`)).toEqual([{ answers: 1 }]);

    await inMenuOf(answer, 'Delete');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('You deleted this message.')).toBeVisible();
    await expect(said(page, 'And after that')).toHaveCount(0);
});

test('what is written with no connection goes by itself once there is one', async ({ context, page }) => {
    await openAs(page, 'Eli');
    await expectSynced(page);
    await context.setOffline(true);
    for (const words of ['Nearly there', 'And I have the rope']) {
        await field(page).fill(words);
        await field(page).press('Enter');
        await expect(said(page, words)).toContainText('Not sent yet. It sends when you’re back online.');
    }
    await field(page).fill('Never mind');
    await field(page).press('Enter');
    await said(page, 'Never mind').getByRole('button', { name: 'Delete' }).click();
    await expect(said(page, 'Never mind')).toHaveCount(0);

    await context.setOffline(false);
    // Said one after the other, they are drawn as one, and the last says that they were sent.
    await expect(said(page, 'And I have the rope').getByLabel('Sent', { exact: true })).toBeVisible();
    for (const words of ['Nearly there', 'And I have the rope']) {
        await expect(said(page, words)).toHaveCount(1);
        await expect(said(page, words)).not.toContainText('Not sent yet');
    }
    expect(await query(`SELECT body FROM messages ORDER BY created_at`)).toEqual([{ body: 'Nearly there' }, { body: 'And I have the rope' }]);
});

test('a message still on its way when the page is closed is sent when it is opened again, with its photo', async ({ context, page }) => {
    // Nothing sent gets through while `cut` is set, in any page. Playwright's own blocking misses it in WebKit.
    await context.addInitScript(() => {
        const real = window.fetch;
        window.fetch = (...asked: Parameters<typeof fetch>) => (localStorage.getItem('cut') && String(asked[0] instanceof Request ? asked[0].url : asked[0]).endsWith('/api/messages/messages') ? Promise.reject(new TypeError('No connection')) : real(...asked));
    });
    await openAs(page, 'Eli');
    await expectSynced(page);
    await page.evaluate(() => localStorage.setItem('cut', 'yes'));
    await page.locator('input[type="file"]').setInputFiles({ name: 'rope.png', mimeType: 'image/png', buffer: PICTURE });
    await field(page).fill('Found it');
    await field(page).press('Enter');
    await expect(said(page, 'Found it')).toContainText('Not sent yet');
    await page.close();

    const again = await context.newPage();
    // Any page of the app will do: it goes from wherever its writer is.
    await again.goto('/chores');
    await expect(again.getByRole('button', { name: /Eli/ }).first()).toBeVisible();
    expect(await query(`SELECT body FROM messages`)).toEqual([]);
    await again.evaluate(() => localStorage.removeItem('cut'));
    await expect.poll(() => query(`SELECT messages.body, message_attachments.name FROM messages JOIN message_attachments ON message_id = messages.id`), { timeout: 30_000 }).toEqual([{ body: 'Found it', name: 'rope.png' }]);
});

test('one button starts a conversation with one person or a group, whose people are named once', async ({ page }) => {
    await openAs(page, 'Dana', '2468');
    const list = page.getByRole('navigation', { name: 'Conversations' });

    await page.getByRole('button', { name: 'New message' }).click();
    await page.getByRole('checkbox', { name: 'Eli' }).click();
    await page.getByRole('button', { name: 'Message Eli' }).click();
    await expect(page.getByRole('heading', { name: 'Eli', level: 2 })).toBeVisible();

    await page.getByRole('button', { name: 'New message' }).click();
    await page.getByRole('checkbox', { name: 'Eli' }).click();
    await page.getByRole('checkbox', { name: 'Fay' }).click();
    await page.getByRole('button', { name: 'Start a group of 3' }).click();
    await expect(page.getByRole('heading', { name: 'Eli, Fay', level: 2 })).toBeVisible();
    await expect.poll(() => query(`SELECT thread_type FROM message_threads WHERE thread_type IN ('direct', 'group') ORDER BY 1`)).toEqual([{ thread_type: 'direct' }, { thread_type: 'group' }]);
    // Once the server's own name for it, made of everyone in it, has arrived.
    await field(page).fill('Hello both');
    await field(page).press('Enter');
    await expect(list.getByText('You: Hello both')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Eli, Fay', level: 2 })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Conversation' }).getByText(/Dana/)).toHaveCount(0);

    // Put away, it waits in the archive, and is taken out again there.
    await page.getByRole('button', { name: 'More about this conversation' }).click();
    await page.getByRole('menuitem', { name: 'Archive' }).click();
    await expect(list.getByRole('button', { name: /Eli, Fay/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Archived conversations' }).click();
    await list.getByRole('button', { name: /Eli, Fay/ }).click();
    await page.getByRole('button', { name: 'More about this conversation' }).click();
    await page.getByRole('menuitem', { name: 'Unarchive' }).click();
    await page.getByRole('button', { name: 'Back to all messages' }).first().click();
    await expect(list.getByRole('button', { name: /Eli, Fay/ })).toBeVisible();
});

test('a group is named and added to by anyone in it, and the one added has all that was said', async ({ browserName, page, playwright }) => {
    await openAs(page, 'Eli');
    await page.getByRole('button', { name: 'New message' }).click();
    await page.getByRole('checkbox', { name: 'Dana' }).click();
    await page.getByRole('checkbox', { name: 'Fay' }).click();
    await page.getByRole('button', { name: 'Start a group of 3' }).click();
    await expect(page.getByRole('heading', { name: 'Dana, Fay', level: 2 })).toBeVisible();
    // As groups were kept before: called by everyone in it, one of whom has since left the family.
    await query(`UPDATE message_threads SET title = 'Dana, Eli, Fay, Hal' WHERE thread_type = 'group'`);
    await query(`DELETE FROM message_thread_members WHERE family_member_id = $1 AND thread_id IN (SELECT id FROM message_threads WHERE thread_type = 'group')`, [FAY]);
    await expect(page.getByRole('heading', { name: 'Dana', level: 2 })).toBeVisible();
    await field(page).fill('Tent or cabin?');
    await field(page).press('Enter');
    await expect(said(page, 'Tent or cabin?').getByLabel('Sent', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'More about this conversation' }).click();
    await page.getByRole('menuitem', { name: 'Name and people' }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: 'Add people' }).click();
    await sheet.getByRole('checkbox', { name: 'Fay' }).click();
    await sheet.getByRole('button', { name: 'Add Fay' }).click();
    await expect(sheet.getByText('3 people')).toBeVisible();
    await sheet.getByRole('button', { name: 'Name the group' }).click();
    await sheet.getByRole('textbox', { name: 'Group name' }).fill('Camping trip');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet.getByRole('heading', { name: 'Camping trip' })).toBeVisible();
    await page.keyboard.press('Escape');
    const conversation = page.getByRole('region', { name: 'Conversation' });
    await expect(conversation.getByText('You added Fay')).toBeVisible();
    await expect(conversation.getByText('You named the group “Camping trip”')).toBeVisible();

    const other = await playwright[browserName].launch();
    try {
        const fay = await (await other.newContext({ baseURL: APP_URL })).newPage();
        await openAs(fay, 'Fay', '1357', { opens: 'Camping trip' });
        await expect(said(fay, 'Tent or cabin?')).toBeVisible();
        await expect(fay.getByText('Eli added Fay')).toBeVisible();
    } finally {
        await other.close();
    }
});

test('a voice message is recorded while the microphone is held, and plays with its length', async ({ page }) => {
    // Stands in for a microphone with a steady tone. All after that is what the browser does itself.
    await page.addInitScript(() => {
        const hum = async () => {
            const context = new AudioContext();
            await context.resume();
            const tone = context.createOscillator();
            const out = context.createMediaStreamDestination();
            tone.connect(out);
            tone.start();
            return out.stream;
        };
        // On the class: WebKit can drop `navigator.mediaDevices` with what was put on it, and make another.
        if (navigator.mediaDevices) MediaDevices.prototype.getUserMedia = hum;
        else Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: hum } });
    });
    await openAs(page, 'Eli');
    const microphone = page.getByRole('button', { name: 'Record a voice message' });
    const hold = async () => {
        const { x, y, width, height } = (await microphone.boundingBox())!;
        const at = [x + width / 2, y + height / 2] as const;
        await page.mouse.move(...at);
        await page.mouse.down();
        await expect(page.getByText('Slide to cancel')).toBeVisible();
        return at;
    };

    // Slid away, it is not sent.
    const [x, y] = await hold();
    await page.mouse.move(x - 140, y, { steps: 5 });
    await expect(page.getByTestId('voice-bar')).toHaveCount(0);
    await page.mouse.up();

    await hold();
    // On a busy machine the time shown can go from none to several seconds at once.
    await expect(page.getByRole('timer', { name: 'Recording' })).toHaveText(/^0:(0[2-9]|[1-5]\d)$/, { timeout: 15_000 });
    await page.mouse.up();
    const recording = page.getByTestId('message').filter({ has: page.getByRole('button', { name: 'Play Voice message.wav' }) });
    await expect(recording).toHaveCount(1);
    await expect.poll(() => query(`SELECT type, kind, duration_sec > 1.5 AND duration_sec < 60 AS lasts, waveform_peaks IS NOT NULL AS drawn FROM message_attachments`)).toEqual([{ type: 'audio/wav', kind: 'audio', lasts: true, drawn: true }]);
    const [{ duration_sec: lasts }] = await query(`SELECT duration_sec FROM message_attachments`);
    const near = [Math.floor(lasts), Math.ceil(lasts)].map((seconds) => String(seconds).padStart(2, '0'));
    await expect(recording.getByText(new RegExp(`^0:(${near.join('|')})$`))).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Conversations' }).getByText('You: 🎤 Voice message')).toBeVisible();
});

/** A long conversation with a photo and a recording in it, put straight into the server. */
async function seedConversation() {
    const thread = '00000000-0000-4000-8000-0000000000f1';
    const message = (n: number) => `00000000-0000-4000-8000-${String(1000 + n).padStart(12, '0')}`;
    await query(`INSERT INTO message_threads (id, thread_type, visibility, thread_key, title, created_by, latest_message_at, latest_message_author_id, latest_message_preview) VALUES ($1, 'group', 'members', 'seeded', 'Den', $2, now(), $3, 'Line 130')`, [thread, DANA, ELI]);
    for (const member of [DANA, ELI, FAY]) await query(`INSERT INTO message_thread_members (thread_id, family_member_id) VALUES ($1, $2)`, [thread, member]);
    const values = Array.from({ length: 130 }, (_, index) => `('${message(index + 1)}', '${thread}', '${index % 7 < 4 ? ELI : FAY}', 'Line ${index + 1}', now() - interval '${(130 - index) * 2} minutes')`);
    await query(`INSERT INTO messages (id, thread_id, author_id, body, created_at) VALUES ${values.join(',')}`);
    await query(
        `INSERT INTO message_attachments (id, message_id, name, type, url, kind, size_bytes, width, height, duration_sec) VALUES
            (gen_random_uuid(), $1, 'den.jpeg', 'image/jpeg', 'seeded/den.jpeg', 'image', 1000, 400, 300, NULL),
            (gen_random_uuid(), $2, 'song.m4a', 'audio/mp4', 'seeded/song.m4a', 'audio', 1000, NULL, NULL, 65)`,
        [message(130), message(129)]
    );
    return thread;
}

test('a conversation opens at its newest message, with its photos and recordings in it, and goes back as it is scrolled', async ({ page }) => {
    const thread = await seedConversation();
    await openAs(page, 'Dana', '2468', { path: `/messages?threadId=${thread}`, opens: 'Den' });
    await expect(page.getByText('Eli, Fay, you')).toBeVisible();

    const newest = said(page, 'Line 130');
    await expect(newest).toBeInViewport();
    // Its place is kept whether or not the photo has come, and the recording is played where it is.
    const photo = newest.getByRole('button', { name: 'Open den.jpeg' });
    const size = (await photo.boundingBox())!;
    expect(Math.round(size.width)).toBe(300);
    expect(Math.round(size.height)).toBe(225);
    await expect(said(page, 'Line 129').getByRole('button', { name: 'Play song.m4a' })).toBeVisible();
    await expect(said(page, 'Line 129')).toContainText('1:05');
    // The time stands clear of the words.
    const [words, time] = await newest.evaluate((message) => {
        const text = document.createTreeWalker(message, NodeFilter.SHOW_TEXT);
        const boxOf = (wanted: (words: string) => boolean) => {
            text.currentNode = message;
            while (text.nextNode()) {
                if (!wanted(text.currentNode.textContent ?? '')) continue;
                const range = document.createRange();
                range.selectNodeContents(text.currentNode);
                const { left, right, top, bottom } = range.getBoundingClientRect();
                return { left, right, top, bottom };
            }
            return null;
        };
        return [boxOf((words) => words === 'Line 130'), boxOf((words) => /^(Now|\d+m)$/.test(words))];
    });
    expect(time!.left >= words!.right || time!.top >= words!.bottom).toBe(true);

    await expect(said(page, 'Line 1').filter({ hasText: /Line 1(?!\d)/ })).toHaveCount(0);
    await expect(async () => {
        await page.getByTestId('messages').evaluate((list) => list.scrollTo({ top: -list.scrollHeight }));
        await expect(said(page, 'Line 1').filter({ hasText: /Line 1(?!\d)/ })).toBeInViewport({ timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
    await page.getByRole('button', { name: 'To the newest message' }).click();
    await expect(newest).toBeInViewport();
});

test('opening the page again waits for no answer from the server: what is on the device is there', async ({ browserName, context, page }) => {
    test.skip(browserName === 'webkit', 'Playwright cannot hold a request back from WebKit once a service worker is there.');
    await openAs(page, 'Eli');
    await field(page).fill('Kept here');
    await field(page).press('Enter');
    await expect(said(page, 'Kept here').getByLabel('Sent')).toBeVisible();

    // Asked, and never answering, which is harder on an app than a server that cannot be reached.
    let asked = 0;
    await context.route('**/api/**', () => void (asked += 1));
    await page.reload();
    await expect(said(page, 'Kept here')).toHaveCount(1, { timeout: 10_000 });
    expect(asked).toBeGreaterThan(0);
});

test('on a phone the list and a conversation take the page in turn', async ({ page }) => {
    await openAs(page, 'Eli');
    await page.setViewportSize({ width: 390, height: 780 });
    await page.getByRole('button', { name: 'Back to all messages' }).click();
    await expect(page.getByRole('heading', { name: 'Messages', level: 1 })).toBeVisible();
    await expect(field(page)).toBeHidden();
    expect(new URL(page.url()).search).toBe('');
    await page.getByRole('navigation', { name: 'Conversations' }).getByRole('button', { name: /Family/ }).click();
    await expect(field(page)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Messages', level: 1 })).toBeHidden();
    // Nothing is wider than the page.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
