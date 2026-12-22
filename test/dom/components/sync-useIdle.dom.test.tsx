// @vitest-environment jsdom

import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useIdle } from '@/components/sync/auth/useIdle';

// A login, or a pick of who is checking off chores, ends when the screen has been left alone for long enough.

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Each test has a day of its own, since a page remembers when it was last touched. */
let START = new Date('2027-03-01T08:00:00Z').getTime();
let held = false;
const end = vi.fn();
const tapped = vi.fn();

function Screen({ idleMs = 3 * MINUTE, since = START, blocksTouch = false }: { idleMs?: number | null; since?: number; blocksTouch?: boolean }) {
    useIdle(idleMs === null ? null : { idleMs, since }, { held: () => held, blocksTouch, end });
    return <button onClick={tapped}>Feed the dog</button>;
}
const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
/** The device sleeps: its clock goes on, and nothing on the page runs. */
const sleep = (ms: number) => vi.setSystemTime(Date.now() + ms);
const tap = () => {
    const button = screen.getByRole('button');
    fireEvent.pointerDown(button);
    fireEvent.click(button);
};

beforeEach(() => {
    START += 2 * DAY;
    vi.useFakeTimers({ now: START });
    window.localStorage.clear();
    held = false;
    vi.clearAllMocks();
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

describe('a screen left alone', () => {
    it('ends it when its time is up, counted from the last touch, and only once', () => {
        render(<Screen />);
        pass(2 * MINUTE);
        tap();
        pass(2 * MINUTE + 59_000);
        expect(end).not.toHaveBeenCalled();
        pass(2_000);
        expect(end).toHaveBeenCalledOnce();
        pass(10 * MINUTE);
        expect(end).toHaveBeenCalledOnce();
    });

    it('never ends what has no end', () => {
        render(<Screen idleMs={null} />);
        pass(DAY);
        expect(end).not.toHaveBeenCalled();
    });

    it('waits for someone in the middle of a countdown, and ends once it is over', () => {
        held = true;
        render(<Screen />);
        pass(30 * MINUTE);
        expect(end).not.toHaveBeenCalled();
        held = false;
        pass(6_000);
        expect(end).toHaveBeenCalledOnce();
    });

    it('counts a touch in another tab', () => {
        render(<Screen />);
        pass(2 * MINUTE);
        window.localStorage.setItem('family-organizer.last-touched', String(Date.now()));
        pass(2 * MINUTE);
        expect(end).not.toHaveBeenCalled();
        pass(MINUTE + 1000);
        expect(end).toHaveBeenCalledOnce();
    });

    it('is not kept going by a clock that was put back', () => {
        window.localStorage.setItem('family-organizer.last-touched', String(START + 60 * MINUTE));
        render(<Screen />);
        pass(3 * MINUTE + 1000);
        expect(end).toHaveBeenCalledOnce();
    });
});

describe('a device that slept past the end', () => {
    it('logs out at the first touch, which goes no further', () => {
        render(<Screen blocksTouch />);
        sleep(60 * MINUTE);
        tap();
        expect(end).toHaveBeenCalledOnce();
        expect(tapped).not.toHaveBeenCalled();
    });

    it('lets the touch through where only a pick has ended, for the chore to ask who it is', () => {
        render(<Screen />);
        sleep(60 * MINUTE);
        tap();
        expect(end).toHaveBeenCalledOnce();
        expect(tapped).toHaveBeenCalledOnce();
    });

    it('ends as the page comes back, before anything is touched', () => {
        render(<Screen />);
        sleep(60 * MINUTE);
        act(() => void document.dispatchEvent(new Event('visibilitychange')));
        expect(end).toHaveBeenCalledOnce();
    });
});
