import { useEffect, useState } from 'react';
import { createMessageServerTimeAnchor, getMessageServerNowMs } from '../../../../lib/message-server-time';
import { messageServerTime } from '../../lib/data';

const TICK_MS = 15_000;
const ASK_AGAIN_MS = 5 * 60_000;

/** Live. The server's time, which says how long a message may still be changed. This device's own until it has been asked. */
export function useServerNow(isOnline) {
  const [anchor, setAnchor] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!isOnline) return undefined;
    let isCurrent = true;
    const ask = () =>
      messageServerTime().then(
        ({ serverNow }) => {
          if (isCurrent) setAnchor((was) => createMessageServerTimeAnchor(serverNow) || was);
        },
        () => undefined
      );
    void ask();
    const timer = setInterval(ask, ASK_AGAIN_MS);
    return () => {
      isCurrent = false;
      clearInterval(timer);
    };
  }, [isOnline]);
  useEffect(() => {
    const tick = () => setNow(getMessageServerNowMs(anchor));
    tick();
    const timer = setInterval(tick, TICK_MS);
    return () => clearInterval(timer);
  }, [anchor]);
  return now;
}
