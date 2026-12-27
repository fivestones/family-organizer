// @vitest-environment jsdom

import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Guard, outliveErrors } from '../../../mobile/src/powersync/Guard';

// What the phone's app does about an error in it: the page it happened on says so, and the app goes on.

const written = vi.hoisted(() => vi.fn());
vi.mock('react-native', () => import('@/test/utils/react-native'));
vi.mock('../../../mobile/src/lib/diagnostics', () => ({ recordDiagnostic: written }));
vi.mock('../../../mobile/src/theme/ThemeProvider', async () => {
    const { getThemeColors } = await import('../../../mobile/src/theme/tokens');
    return { useAppTheme: () => ({ colors: getThemeColors('classic'), themeName: 'classic' }) };
});

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined));
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    written.mockClear();
});

describe('an error on a page', () => {
    it('is said there, with the others as they were, until someone tries again', async () => {
        let isBroken = true;
        const Calendar = () => {
            if (isBroken) throw new Error('Maximum update depth exceeded');
            return <p>The calendar</p>;
        };
        render(<><Guard name="calendar"><Calendar /></Guard><Guard name="finance"><p>The money</p></Guard></>);
        expect(screen.getByText(/^Something went wrong on this page/)).toBeInTheDocument();
        expect(screen.getByText('The money')).toBeInTheDocument();
        expect(written).toHaveBeenCalledWith('page_failed', 'error', expect.objectContaining({ page: 'calendar', message: 'Maximum update depth exceeded' }));
        // Still broken, and then not.
        await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Try again' })));
        expect(screen.getByText(/^Something went wrong/)).toBeInTheDocument();
        isBroken = false;
        await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Try again' })));
        expect(screen.getByText('The calendar')).toBeInTheDocument();
    });
});

describe('an error in a tap or a timer', () => {
    const handled = vi.fn();
    const stand = (isDevelopment: boolean) => {
        let handler = handled as (error: Error, isFatal: boolean) => void;
        vi.stubGlobal('__DEV__', isDevelopment);
        vi.stubGlobal('ErrorUtils', { getGlobalHandler: () => handler, setGlobalHandler: (next: typeof handler) => void (handler = next) });
        return (error: Error) => handler(error, true);
    };

    it('does not close the app, which is told of it', () => {
        const fail = stand(false);
        const putBack = outliveErrors();
        const error = new Error('Not now');
        fail(error);
        expect(handled).toHaveBeenLastCalledWith(error, false);
        expect(written).toHaveBeenCalledWith('error_outlived', 'error', expect.objectContaining({ message: 'Not now' }));
        putBack();
        fail(error);
        expect(handled).toHaveBeenLastCalledWith(error, true);
    });

    it('is shown in full to whoever is working on the app', () => {
        const fail = stand(true);
        outliveErrors();
        fail(new Error('Not now'));
        expect(handled).toHaveBeenLastCalledWith(expect.any(Error), true);
    });
});
