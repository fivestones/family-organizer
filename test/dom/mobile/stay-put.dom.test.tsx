// @vitest-environment jsdom

import React, { useRef, useState } from 'react';
import { BaseNavigationContainer, createNavigationContainerRef, createNavigatorFactory, useNavigationBuilder } from '@react-navigation/core';
import { StackRouter, TabRouter } from '@react-navigation/routers';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StayPut } from '../../../mobile/src/powersync/StayPut';

// Where someone was on the phone, through a login that mounts every page afresh. The navigation is React Navigation's
// own, with navigators that draw nothing but their pages.

const held = vi.hoisted(() => ({ navigation: null as any }));
vi.mock('expo-router', () => ({ useNavigationContainerRef: () => held.navigation }));
vi.mock('react-native', () => import('@/test/utils/react-native'));
vi.mock('../../../mobile/src/theme/ThemeProvider', async () => {
    const { getThemeColors } = await import('../../../mobile/src/theme/tokens');
    return { useAppTheme: () => ({ colors: getThemeColors('classic'), themeName: 'classic' }) };
});

const drawnWith = (router: any) =>
    createNavigatorFactory(({ children, initialRouteName }: any) => {
        const { state, descriptors, NavigationContent } = useNavigationBuilder(router, { children, initialRouteName });
        const { key: on } = state.routes[state.index]!;
        // As the app's own do, it keeps every page it has been to mounted, under the one it is on.
        const visited = useRef(new Set<string>());
        visited.current.add(on);
        return (
            <NavigationContent>
                {state.routes.filter(({ key }) => visited.current.has(key)).map(({ key }) => <div key={key} hidden={key !== on}>{descriptors[key]!.render()}</div>)}
            </NavigationContent>
        );
    })() as any;
const Slot = drawnWith(StackRouter);
const Root = drawnWith(StackRouter);
const Pages = drawnWith(StackRouter);
const Tabs = drawnWith(TabRouter);

const page = (name: string) =>
    function Page({ route }: any) {
        return <p>{[name, route.params?.id].filter(Boolean).join(' ')}</p>;
    };
const [Today, Calendar, More, Countdown] = ['Today', 'Calendar', 'More', 'Countdown'].map(page) as any[];
const TabPages = () => (
    <Tabs.Navigator initialRouteName="dashboard">
        <Tabs.Screen name="dashboard" component={Today} />
        <Tabs.Screen name="calendar" component={Calendar} />
        <Tabs.Screen name="more" component={More} />
    </Tabs.Navigator>
);
const SyncPages = () => (
    <Pages.Navigator>
        <Pages.Screen name="(tabs)" component={TabPages} />
        <Pages.Screen name="countdown" component={Countdown} />
    </Pages.Navigator>
);

let logIn: (who: string | null) => Promise<void>;
/** As in PowerSyncHome: the pages are another tree for each person, with nothing in between while a profile loads. */
function Frame() {
    const [who, setWho] = useState<string | null>(null);
    const [isLoading, setLoading] = useState(false);
    const place = useRef(null);
    logIn = async (next) => {
        await act(async () => (setWho(next), setLoading(true)));
        await act(async () => setLoading(false));
    };
    if (isLoading) return null;
    return (
        <StayPut key={who} place={place} stays={who !== null}>
            <Root.Navigator><Root.Screen name="sync" component={SyncPages} /></Root.Navigator>
        </StayPut>
    );
}
/** Expo Router has a navigator of its own around the app, which a login does not mount afresh. */
const App = () => (
    <BaseNavigationContainer ref={held.navigation}>
        <Slot.Navigator><Slot.Screen name="__root" component={Frame} /></Slot.Navigator>
    </BaseNavigationContainer>
);
const start = () => {
    held.navigation = createNavigationContainerRef();
    render(<App />);
};
/** Goes to a page as Expo Router does, by telling the innermost navigator that has both it and where someone is. */
const go = (name: string, params: object) =>
    act(async () => {
        const [app] = held.navigation.getRootState().routes;
        held.navigation.dispatch({ type: 'NAVIGATE', payload: { name, params }, target: app.state.routes[0].state.key });
    });
/** The page to be seen. */
const pages = () => Array.from(document.querySelectorAll('p')).filter((found) => !found.closest('[hidden]')).map((found) => found.textContent);

afterEach(cleanup);

describe('a login on the phone', () => {
    it('leaves the tab that was open open', async () => {
        start();
        expect(pages()).toEqual(['Today']);
        await go('(tabs)', { screen: 'calendar', params: { id: 'march' } });
        await logIn('dana');
        expect(pages()).toEqual(['Calendar march']);
        // The first page is under it only as it opens, and covered.
        expect(screen.getByText('Loading your profile…')).toBeInTheDocument();
        await waitFor(() => expect(screen.queryByText('Loading your profile…')).toBeNull());
        await logIn('eli');
        expect(pages()).toEqual(['Calendar march']);
    });

    it('goes to the tab someone was on, and not to the one a link had opened', async () => {
        start();
        await go('(tabs)', { screen: 'more' });
        expect(pages()).toEqual(['More']);
        await act(async () => held.navigation.dispatch({ type: 'JUMP_TO', payload: { name: 'calendar' } }));
        expect(pages()).toEqual(['Calendar']);
        await logIn('dana');
        expect(pages()).toEqual(['Calendar']);
    });

    it('leaves a page over the tabs open, with the tabs to go back to', async () => {
        start();
        await go('(tabs)', { screen: 'calendar' });
        await go('countdown', { id: 'eli' });
        expect(pages()).toEqual(['Countdown eli']);
        await logIn('dana');
        expect(pages()).toEqual(['Countdown eli']);
        await act(async () => held.navigation.goBack());
        expect(pages()).toEqual(['Calendar']);
    });

    it('starts again from the first page after logging out', async () => {
        start();
        await logIn('dana');
        await go('(tabs)', { screen: 'calendar' });
        await logIn(null);
        expect(pages()).toEqual(['Today']);
        await logIn('dana');
        expect(pages()).toEqual(['Today']);
    });
});
