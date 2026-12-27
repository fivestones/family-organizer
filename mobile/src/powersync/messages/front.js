import { AppState } from 'react-native';

// Which thread is being looked at, for what tells of new messages: one that comes into it is seen already.

let threadInFront = null;

/** Says a thread is the one on the screen. Answers with how to say that it no longer is. */
export function putInFront(threadId) {
  threadInFront = threadId;
  return () => {
    if (threadInFront === threadId) threadInFront = null;
  };
}

export const isBeingLookedAt = (threadId) => threadInFront === threadId && AppState.currentState === 'active';
