import { router } from 'expo-router';
import { readAddress } from '../../lib/data';
import { openSeries } from '../tasks/open';

// The ways to something in the app that a message can be about, and back to where it was talked about.

const TABS = { tasks: '/tasks', chores: '/chores', calendar: '/calendar', money: '/finance' };

/** Opens a thing over the page this is on: what it is, and everything said about it. `toDiscuss` starts at its messages. */
export const openThing = ({ address, name, within }, { toDiscuss = false } = {}) =>
  router.push({ pathname: '/about', params: { address, name, within: within.join(' '), discuss: toDiscuss ? '1' : '' } });

/** A page's params, as a pointer again. */
export const pointerIn = ({ address, name, within }) => ({ address, name, within: within ? within.split(' ') : [] });

/**
 * Leaves a thing's own page for the page of the app it is on, which scrolls to it and flashes it. `from` is what the way
 * back is called. Answers with `null` for a thing that is on no page.
 */
export function wayTo(thing, from) {
  if (!thing.opens || !thing.kind) return null;
  if (thing.kind === 'all') return () => router.dismissTo(TABS[thing.id]);
  const seriesId = thing.kind === 'series' ? thing.id : thing.within.map(readAddress).find((each) => each?.kind === 'series')?.id;
  if (!seriesId) return null;
  // A file has no place of its own there. Its task has.
  const at = thing.kind === 'series' ? '' : thing.kind === 'task' ? thing.address : thing.within[0];
  // In place of the thing's own page, so that Back is straight to the conversation.
  return () => openSeries({ seriesId, at, from, inPlace: true });
}

/** Goes to a message in its conversation. `back` is the thing whose page it was found on. */
export const showMessage = ({ threadId, messageId, back }) =>
  router.dismissTo({ pathname: '/messages', params: { threadId, messageId, backTo: back.address, backName: back.name } });
