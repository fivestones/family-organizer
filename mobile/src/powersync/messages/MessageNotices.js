import { useEffect, useMemo, useRef } from 'react';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { digestText, stillStanding, whatIsNew } from '../../../../lib/message-notices';
import { nextDigestAt, shouldQueueDigest } from '../../../../lib/message-notification-preferences';
import { threadInWords, threadPreview, useMessageThreads } from '../../lib/data';
import { useSession } from '../session';
import { isBeingLookedAt } from './front';
import { namesOf } from './people';

// Tells whoever is logged in of new messages, by a notice of the phone's own. It hears of them while the app is running:
// nothing is sent to a phone whose app is closed. Those kept back are given to the phone as one notice for later, which
// comes even if the app has been closed by then.

/** Shows a notice while the app is in front too, which the phone does not do by itself. */
const SHOWN = {
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
};

/** Asks the person whose phone it is, the first time only. */
export async function askToNotify() {
  try {
    const { granted, canAskAgain } = await Notifications.getPermissionsAsync();
    if (!granted && canAskAgain) await Notifications.requestPermissionsAsync();
  } catch {
    // Without notices there is still the count on the tab.
  }
}

const digestOf = (memberId) => `family-messages-${memberId}`;

const tell = ({ id, title, isUrgent, latestMessagePreview }, memberId) =>
  Notifications.scheduleNotificationAsync({
    content: { title: isUrgent ? `Urgent: ${title}` : title, body: latestMessagePreview || 'New message', sound: 'default', data: { memberId, threadId: id } },
    trigger: null,
  });

/** The notice waiting to tell of several messages together is where they are kept. */
async function heldFor(memberId) {
  const waiting = await Notifications.getAllScheduledNotificationsAsync();
  return waiting.find(({ identifier }) => identifier === digestOf(memberId))?.content.data?.held ?? [];
}

async function hold(memberId, held) {
  const identifier = digestOf(memberId);
  await Notifications.cancelScheduledNotificationAsync(identifier);
  if (held.length === 0) return;
  await Notifications.scheduleNotificationAsync({
    identifier,
    content: { title: held.length === 1 ? held[0].title : 'Family messages', body: digestText(held), sound: 'default', data: { memberId, threadId: held.length === 1 ? held[0].threadId : null, held } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(held[0].dueAt) },
  });
}

export function MessageNotices() {
  const { family, member } = useSession();
  const { data } = useMessageThreads({ enabled: Boolean(member) });
  const memberId = member?.id;
  const seen = useRef({});
  // One change to what is kept back at a time, since each reads it and writes it again.
  const turn = useRef(Promise.resolve());

  // The threads they are in and have not quieted.
  const threads = useMemo(() => {
    const names = namesOf(family);
    return data
      .filter(({ membership }) => membership && membership.notificationLevel !== 'mute')
      .map((thread) => ({
        id: thread.id,
        title: threadInWords(thread, names, memberId).name,
        latestMessageAt: thread.latestMessageAt || '',
        latestMessageAuthorId: thread.latestMessageAuthorId,
        latestIsEvent: thread.latestIsEvent,
        latestUrgentAt: thread.latestUrgentAt,
        latestMessagePreview: thread.latestMessagePreview ? threadPreview(thread, names, memberId) : '',
        readAt: thread.membership.lastReadAt || '',
      }));
  }, [data, family, memberId]);

  const preferences = useRef(member);
  preferences.current = member;

  useEffect(() => {
    if (!memberId || threads.length === 0) return;
    const { arrived, takenBack } = whatIsNew(seen.current, threads, memberId);
    const unseen = arrived.filter(({ id }) => !isBeingLookedAt(id));
    const now = new Date();
    // What is urgent gets through quiet hours, and is not gathered with the rest.
    const isHeldBack = shouldQueueDigest(preferences.current, now);
    const later = isHeldBack ? unseen.filter(({ isUrgent }) => !isUrgent) : [];
    for (const thread of unseen) if (!later.includes(thread)) tell(thread, memberId).catch(() => undefined);

    turn.current = turn.current
      .then(async () => {
        const held = await heldFor(memberId);
        const readAt = new Map(threads.map((thread) => [thread.id, thread.readAt]));
        // What was read since, here or on another device, is no longer news.
        const left = stillStanding(held, takenBack).filter(({ threadId, occurredAt }) => occurredAt > (readAt.get(threadId) || ''));
        const dueAt = left[0]?.dueAt ?? nextDigestAt(preferences.current, now).toISOString();
        const more = later.map(({ id, title, latestMessagePreview, latestMessageAt }) => ({ threadId: id, title, body: latestMessagePreview, dueAt, occurredAt: latestMessageAt }));
        if (left.length !== held.length || more.length > 0) await hold(memberId, [...left, ...more]);
      })
      .catch(() => undefined);
  }, [memberId, threads]);

  // Set here and not as this file is read, which the app on InstantDB does too: it has a way of its own.
  useEffect(() => Notifications.setNotificationHandler(SHOWN), []);

  useEffect(() => {
    if (!memberId) return undefined;
    const tapped = Notifications.addNotificationResponseReceivedListener(({ notification }) => {
      const { memberId: whose, threadId } = notification.request.content.data ?? {};
      if (whose === memberId) router.navigate({ pathname: '/sync/messages', params: threadId ? { threadId } : {} });
    });
    return () => {
      tapped.remove();
      // Whoever uses this device next is not told what was said to them.
      void Notifications.cancelScheduledNotificationAsync(digestOf(memberId)).catch(() => undefined);
    };
  }, [memberId]);

  return null;
}
