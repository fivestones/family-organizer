'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useSearchParams } from 'next/navigation';
import { cn } from '@/lib/utils';
import { findPlace } from './places';

/** How long a page may take to draw what it was opened for. */
const PATIENCE_MS = 15_000;
/** How long the thing stands out, and how long it takes to stop. */
const FLASH_MS = 1500;
const FADE_MS = 500;
/** For how long after it was found the page may still move it. After that, whoever scrolls away means to. */
const SETTLING_MS = 700;
/** How far the light stands off from what it is around. */
const AROUND = 4;

/**
 * Takes whoever followed a link to a thing to where it is on its page, and flashes it once. The light is laid over the
 * page and changes nothing in it, so it works for anything a page can draw, an editor's rows too.
 */
export function Arrival() {
    const at = useSearchParams()?.get('at') ?? null;
    const pathname = usePathname();
    const [found, setFound] = useState<HTMLElement | null>(null);
    const [isFading, setFading] = useState(false);
    const light = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!at) return undefined;
        const until = Date.now() + PATIENCE_MS;
        const look = () => {
            const place = findPlace(at);
            if (!place && Date.now() < until) return;
            window.clearInterval(timer);
            // Once only: coming back to this page later, or loading it again, is not arriving.
            const address = new URL(window.location.href);
            address.searchParams.delete('at');
            window.history.replaceState(null, '', `${address.pathname}${address.search}${address.hash}`);
            setFading(false);
            setFound(place);
        };
        const timer = window.setInterval(look, 60);
        return () => window.clearInterval(timer);
    }, [at, pathname]);

    useEffect(() => {
        if (!found) return undefined;
        const isInView = () => {
            const { top, bottom } = found.getBoundingClientRect();
            return bottom > 0 && top < window.innerHeight;
        };
        found.scrollIntoView({ block: 'center' });
        const settled = Date.now() + SETTLING_MS;
        let frame = 0;
        const follow = () => {
            // What is above it may still be coming in and push it away.
            if (Date.now() < settled && !isInView()) found.scrollIntoView({ block: 'center' });
            const { top, left, width, height } = found.getBoundingClientRect();
            if (light.current) Object.assign(light.current.style, { top: `${top - AROUND}px`, left: `${left - AROUND}px`, width: `${width + 2 * AROUND}px`, height: `${height + 2 * AROUND}px` });
            frame = requestAnimationFrame(follow);
        };
        follow();
        const fade = window.setTimeout(() => setFading(true), FLASH_MS);
        const end = window.setTimeout(() => setFound(null), FLASH_MS + FADE_MS);
        return () => {
            cancelAnimationFrame(frame);
            window.clearTimeout(fade);
            window.clearTimeout(end);
        };
    }, [found]);

    if (!found) return null;
    return createPortal(
        <div
            ref={light}
            data-testid="pointed-out"
            aria-hidden
            className={cn('pointer-events-none fixed z-[45] rounded-2xl bg-[#F5C343]/15 ring-4 ring-[#F5C343] transition-opacity', isFading && 'opacity-0')}
            style={{ transitionDuration: `${FADE_MS}ms` }}
        />,
        document.body
    );
}
