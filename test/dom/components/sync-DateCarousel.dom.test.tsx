// @vitest-environment jsdom

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DateCarousel from '@/components/sync/DateCarousel';

// The PowerSync day strip steps through family days. The old strip stepped through instants and, west of UTC, lost
// Nov 1 where the clocks went back, and highlighted the wrong card after it.

const ORIGINAL_TZ = process.env.TZ;

beforeEach(() => {
    vi.stubGlobal(
        'ResizeObserver',
        class {
            observe() {}
            disconnect() {}
        }
    );
});

afterEach(() => {
    process.env.TZ = ORIGINAL_TZ;
});

const cards = () => Array.from(document.querySelectorAll<HTMLElement>('[data-day]')).map((card) => card.dataset.day);

describe('the PowerSync date strip', () => {
    it('shows each day once across the clocks going back, wherever the device is', () => {
        for (const zone of ['America/Chicago', 'Europe/London', 'Asia/Kathmandu']) {
            process.env.TZ = zone;
            const { unmount } = render(<DateCarousel day="2026-11-02" today="2026-11-02" onSelect={() => {}} />);
            expect(cards()).toEqual(['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05']);
            expect(screen.getByRole('button', { name: 'Monday, November 2' })).toHaveAttribute('aria-pressed', 'true');
            expect(screen.getByRole('button', { name: 'Sunday, November 1' })).toHaveAttribute('aria-pressed', 'false');
            unmount();
        }
    });

    it('steps one civil day with its arrows and picks the day tapped', () => {
        process.env.TZ = 'America/Chicago';
        const onSelect = vi.fn();
        render(<DateCarousel day="2026-11-01" today="2026-11-02" onSelect={onSelect} />);
        fireEvent.click(screen.getByRole('button', { name: 'Next day' }));
        fireEvent.click(screen.getByRole('button', { name: 'Previous day' }));
        fireEvent.click(screen.getByRole('button', { name: 'Saturday, October 31' }));
        expect(onSelect.mock.calls.map(([day]) => day)).toEqual(['2026-11-02', '2026-10-31', '2026-10-31']);
    });

    it('marks the family day as today', () => {
        process.env.TZ = 'Asia/Kathmandu';
        render(<DateCarousel day="2026-11-08" today="2026-11-08" onSelect={() => {}} />);
        const today = screen.getByRole('button', { name: 'Sunday, November 8' });
        expect(today.querySelector('.interBold')).not.toBeNull();
        expect(screen.getByRole('button', { name: 'Saturday, November 7' }).querySelector('.interBold')).toBeNull();
    });
});
