// @vitest-environment jsdom

import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { moveKeyboard, placed, View } from '@/test/utils/react-native';
import { useKeyboardRoom } from '../../../mobile/src/powersync/keyboard';

vi.mock('react-native', () => import('@/test/utils/react-native'));

// How much of a page the keyboard is over. The device in these is 852 points tall.

function Page() {
    const { ref, onLayout, room } = useKeyboardRoom();
    return <View ref={ref} onLayout={onLayout} testID="page">{room}</View>;
}
const room = () => Number(screen.getByTestId('page').textContent);
const move = (top: number | null) => act(async () => moveKeyboard(top));
afterEach(() => {
    cleanup();
    placed.clear();
});

it('is what the keyboard covers of the page, and none of it once it has gone', async () => {
    placed.set('page', [160, 616]); // down to 776, over the tab bar
    render(<Page />);
    expect(room()).toBe(0);
    await move(516);
    expect(room()).toBe(260);
    // Down to the row of suggestions over a keyboard that is not on the screen.
    await move(783);
    expect(room()).toBe(0);
    await move(516);
    await move(null);
    expect(room()).toBe(0);
});
