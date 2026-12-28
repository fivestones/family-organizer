// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearSetting, saveSetting, useFamilyMember, useFamilyMembers, useSetting, useStoredSettings, useUnitDefinitions } from '@family-organizer/data';
import { DEFAULT_COUNTDOWN_SETTINGS, getDefaultScheduleSettings } from '@family-organizer/shared-core';
import type { TestDevice } from '@/test/utils/device';
import { DANA, ELI } from '@/test/utils/family-fixture';
import { openScreenDevice } from '@/test/utils/screen-device';

// The reads nearly every screen starts with: the household's settings, its people and its currencies. They read a real
// local database, and what they save lands in it.

let device: TestDevice;
beforeEach(async () => {
    device = await openScreenDevice({ type: 'parent', familyMemberId: DANA });
});
afterEach(() => device.close());

/** The hook's answer once it has read the database. */
async function read<T extends { isLoading: boolean }>(hook: () => T) {
    const rendered = renderHook(hook);
    await waitFor(() => expect(rendered.result.current.isLoading).toBe(false));
    return rendered.result;
}

describe('settings', () => {
    it('are each at their default until the family saves them', async () => {
        expect((await read(() => useSetting('enabledCurrencies'))).current.data).toEqual(['USD']);
        expect((await read(() => useSetting('familyPhoto'))).current.data).toBeNull();
        expect((await read(() => useSetting('dashboardTheme'))).current.data).toBe('light');
        expect((await read(() => useSetting('countdown'))).current.data).toEqual(DEFAULT_COUNTDOWN_SETTINGS);
        expect((await read(() => useSetting('householdSchedule'))).current.data).toEqual(getDefaultScheduleSettings());
    });

    it('fall back to the default when what is stored cannot be used', async () => {
        await device.receive('settings', [
            { id: 'enabledCurrencies', value: '{"not":"a list"}' },
            { id: 'dashboard_theme', value: '"neon"' },
            { id: 'countdownSettings', value: '{broken' },
        ]);
        expect((await read(() => useSetting('enabledCurrencies'))).current.data).toEqual(['USD']);
        expect((await read(() => useSetting('dashboardTheme'))).current.data).toBe('light');
        expect((await read(() => useSetting('countdown'))).current.data).toEqual(DEFAULT_COUNTDOWN_SETTINGS);
    });

    it('reach a screen that is showing them as they are saved and cleared', async () => {
        const photo = await read(() => useSetting('familyPhoto'));
        await act(() => saveSetting('familyPhoto', { '64': 'a.png' }));
        await waitFor(() => expect(photo.current.data).toEqual({ '64': 'a.png' }));
        await act(() => clearSetting('familyPhoto'));
        await waitFor(() => expect(photo.current.data).toBeNull());
    });

    it('keep the same value until it changes, so nothing is drawn again for it', async () => {
        const currencies = await read(() => useSetting('enabledCurrencies'));
        const first = currencies.current.data;
        await act(() => saveSetting('dashboardTheme', 'dark'));
        await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 60))));
        expect(currencies.current.data).toBe(first);
    });

    it('can be listed as they are stored', async () => {
        await device.receive('settings', [{ id: 'enabledCurrencies', value: '["USD","NPR"]' }, { id: 'dashboard_theme', value: '"dark"' }]);
        expect((await read(() => useStoredSettings())).current.data).toEqual([
            { name: 'dashboard_theme', value: 'dark' },
            { name: 'enabledCurrencies', value: ['USD', 'NPR'] },
        ]);
    });

    it('are not read while the screen holds the read back', async () => {
        await device.receive('settings', [{ id: 'enabledCurrencies', value: '["NPR"]' }]);
        const { result } = renderHook(() => useSetting('enabledCurrencies', { enabled: false }));
        await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 60))));
        expect(result.current).toMatchObject({ data: ['USD'], isLoading: true });
    });
});

describe('the family', () => {
    beforeEach(() =>
        device.receive('family_members', [
            { id: ELI, name: 'Eli', role: 'child', sort_order: 1, has_pin: 0, show_on_login: 1 },
            { id: DANA, name: 'Dana', role: 'parent', sort_order: 0, has_pin: 1, show_on_login: 1 },
        ])
    );

    it('is in its own order', async () => {
        const { data } = (await read(() => useFamilyMembers())).current;
        expect(data.map(({ name, role, hasPin }) => [name, role, hasPin])).toEqual([['Dana', 'parent', true], ['Eli', 'child', false]]);
    });

    it('gives one person by id, and nobody for no id or an unknown one', async () => {
        expect((await read(() => useFamilyMember(ELI))).current.data?.name).toBe('Eli');
        expect((await read(() => useFamilyMember('nobody'))).current.data).toBeNull();
        expect(renderHook(() => useFamilyMember(null)).result.current.data).toBeNull();
    });
});

it('gives the family’s currencies and points by code', async () => {
    await device.receive('unit_definitions', [
        { id: 'b', code: 'USD', name: 'Dollar', symbol: '$', is_monetary: 1, symbol_placement: 'before', symbol_spacing: null, decimal_places: 2 },
        { id: 'a', code: 'STARS', name: 'Stars', symbol: '★', is_monetary: 0, symbol_placement: 'after', symbol_spacing: 1, decimal_places: 0 },
    ]);
    const { data } = (await read(() => useUnitDefinitions())).current;
    expect(data.map(({ code, isMonetary, symbolSpacing }) => [code, isMonetary, symbolSpacing])).toEqual([['STARS', false, true], ['USD', true, null]]);
});
