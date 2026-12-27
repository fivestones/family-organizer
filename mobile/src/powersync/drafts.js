import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

// What is still being written, a task's update or a message, kept on this device for a week so that leaving the page does
// not lose it. A draft is its writer's: on a shared device it waits for them, and the next person does not see it. Files
// picked are not in it.

const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const SAVE_AFTER_MS = 600;
const keyFor = (kind, id, writerId) => `familyOrganizer.sync.${kind}Draft.${writerId || 'nobody'}.${id}`;

const forget = (key) => AsyncStorage.removeItem(key).catch(() => undefined);

async function load(key) {
  try {
    const { draft, savedAt } = JSON.parse(await AsyncStorage.getItem(key)) || {};
    if (draft && Date.now() - savedAt <= MAX_AGE_MS) return draft;
  } catch {
    // What cannot be read is as good as gone.
  }
  return null;
}

/**
 * What is being written for one thing, a `task` or a `message` by `kind`, starting from what this writer left. Answers
 * with the draft, or `null` until it has been looked for; a way to change some of it; and a way to start over. `isEmpty`
 * says there is nothing in it to keep.
 */
export function useDraft({ kind, id, writerId, blank, isEmpty }) {
  const key = keyFor(kind, id, writerId);
  const nobodys = keyFor(kind, id, null);
  // The draft with whose it is, so that one person's is never shown to, or saved as, another's.
  const [held, setHeld] = useState({ key: null, draft: null });
  const latestKey = useRef(key);
  latestKey.current = key;

  useEffect(() => {
    // Someone who wrote first and said who they are after takes what they wrote with them.
    if (held.key === nobodys && key !== nobodys && !isEmpty(held.draft)) {
      void forget(nobodys);
      setHeld({ key, draft: held.draft });
      return undefined;
    }
    let isCurrent = true;
    void load(key).then((saved) => {
      if (isCurrent) setHeld({ key, draft: { ...blank, ...saved } });
    });
    return () => {
      isCurrent = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (held.key !== key) return undefined;
    if (isEmpty(held.draft)) {
      void forget(key);
      return undefined;
    }
    const timer = setTimeout(() => void AsyncStorage.setItem(key, JSON.stringify({ draft: held.draft, savedAt: Date.now() })).catch(() => undefined), SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [held, key]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = useCallback((changes) => setHeld(({ key: whose, draft }) => ({ key: whose, draft: { ...draft, ...(typeof changes === 'function' ? changes(draft) : changes) } })), []);
  const startOver = useCallback(() => setHeld({ key: latestKey.current, draft: blank }), [blank]);
  return [held.key === key ? held.draft : null, change, startOver];
}
