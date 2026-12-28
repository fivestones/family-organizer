import { useRef, type MouseEvent, type TouchEvent } from 'react';

const HOLD_MS = 450;
/** A finger that moves further than this is scrolling. */
const STILL_PX = 10;
/** The click that some browsers send after a held finger is let go comes within this long. */
const CLICK_MS = 400;

/**
 * For something that does one thing at a press and another when it is held. Safari on an iPad says nothing of its own
 * about a held finger, so it is timed here. The press that ends it is not one.
 */
export function useHold(onHold: (() => void) | undefined) {
    const finger = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
    const wasHeld = useRef(false);
    if (!onHold) return {};
    const hold = () => {
        if (wasHeld.current) return;
        wasHeld.current = true;
        onHold();
    };
    const letGo = () => {
        if (finger.current) clearTimeout(finger.current.timer);
        finger.current = null;
    };
    const lift = () => {
        letGo();
        if (wasHeld.current) setTimeout(() => (wasHeld.current = false), CLICK_MS);
    };
    return {
        onTouchStart: ({ touches }: TouchEvent) => {
            letGo();
            wasHeld.current = false;
            const touch = touches[0];
            if (touch && touches.length === 1) finger.current = { x: touch.clientX, y: touch.clientY, timer: setTimeout(hold, HOLD_MS) };
        },
        onTouchMove: ({ touches }: TouchEvent) => {
            const [from, touch] = [finger.current, touches[0]];
            if (from && touch && Math.hypot(touch.clientX - from.x, touch.clientY - from.y) > STILL_PX) letGo();
        },
        onTouchEnd: lift,
        onTouchCancel: lift,
        onContextMenu: (event: MouseEvent) => {
            event.preventDefault();
            event.stopPropagation();
            // Android says so itself for a held finger. With no finger down it was a mouse, whose next click is a click.
            if (finger.current || wasHeld.current) {
                letGo();
                hold();
            } else onHold();
        },
        onClickCapture: (event: MouseEvent) => {
            if (!wasHeld.current) return;
            wasHeld.current = false;
            event.preventDefault();
            event.stopPropagation();
        },
    };
}
