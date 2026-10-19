import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    addFamilyDashboardLayout,
    addFamilyDashboardLayouts,
    addFamilyDashboardWidget,
    removeFamilyDashboardLayout,
    removeFamilyDashboardWidget,
    replaceFamilyDashboardWidgets,
    saveDashboardConfig,
    updateFamilyDashboardWidgets,
    type Principal,
} from '@family-organizer/data';
import { readFamilyDashboard, toDashboardConfig, toFamilyDashboard } from '@family-organizer/data/dashboards';
import { WriteRefusedError } from '@family-organizer/data/powersync/mutate';
import type { TestDevice } from '@/test/utils/device';
import { household, type Household } from '@/test/utils/data-area';
import { DANA, ELI, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// The dashboards on a device: the family's layouts and their widgets, a parent's to arrange, and each person's own
// arrangement.

const parent: Principal = { type: 'parent', familyMemberId: DANA };
const eli: Principal = { type: 'kid', familyMemberId: ELI };

let server: TestDatabase;
let home: Household;
beforeEach(async () => {
    server = await createTestDatabase();
    await seedFamily(server);
    home = household(() => server);
});
afterEach(async () => {
    await home.close();
    await server.close();
});

const onServer = async <Row = Record<string, any>>(text: string, params: unknown[] = []) => (await server.sql.query<Row>(text, params as any[])).rows;
const dashboardOn = async (device: TestDevice) => toFamilyDashboard(await readFamilyDashboard(device.device.db));

describe('the family dashboard', () => {
    it('takes a layout for a width, widgets placed on it, moved together, and removed with it', async () => {
        const device = await home.deviceFor(parent);
        const layoutId = await addFamilyDashboardLayout({ breakpointKey: 'tablet', label: 'Tablet', minWidth: 768, maxWidth: 1279, isDefault: true, sortOrder: 1 });
        const clock = await addFamilyDashboardWidget(layoutId, { widgetType: 'clock', x: 0, y: 0, w: 4.5, h: 2, z: 1, config: { showSeconds: true } });
        const rules = await addFamilyDashboardWidget(layoutId, { widgetType: 'family-rules', x: 5, y: 0, w: 4, h: 3, z: 2 });
        await updateFamilyDashboardWidgets([{ id: clock, changes: { x: 1.5, z: 3 } }, { id: rules, changes: { config: { compact: true } } }]);

        const [layout] = await dashboardOn(device);
        expect(layout).toMatchObject({ breakpointKey: 'tablet', isDefault: true, minWidth: 768 });
        expect(layout?.widgets.map((widget) => [widget.widgetType, widget.x, widget.z, widget.config])).toEqual([
            ['family-rules', 5, 2, { compact: true }],
            ['clock', 1.5, 3, { showSeconds: true }],
        ]);
        await removeFamilyDashboardWidget(rules);
        expect(await home.sync(device)).toEqual(Array(5).fill({ ok: true }));
        expect(await onServer(`SELECT widget_type, x FROM family_dashboard_widgets`)).toEqual([{ widget_type: 'clock', x: 1.5 }]);

        await removeFamilyDashboardLayout(layoutId);
        expect(await dashboardOn(device)).toEqual([]);
        await home.sync(device);
        expect(await onServer(`SELECT count(*)::int AS n FROM family_dashboard_widgets`)).toEqual([{ n: 0 }]);
    });

    it('is set up with its layouts and their widgets together, and a layout\'s widgets replaced in one change', async () => {
        const device = await home.deviceFor(parent);
        await addFamilyDashboardLayouts([
            { layout: { breakpointKey: 'phone', label: 'Phone', minWidth: 0, maxWidth: 767, isDefault: true, sortOrder: 0 }, widgets: [{ widgetType: 'clock', x: 0, y: 0, w: 2, h: 1, z: 1 }] },
            { layout: { breakpointKey: 'desktop', label: 'Desktop', minWidth: 768, maxWidth: 99999, isDefault: true, sortOrder: 1 }, widgets: [] },
        ]);
        const [phone, desktop] = await dashboardOn(device);
        expect([phone?.widgets.length, desktop?.widgets.length]).toEqual([1, 0]);

        await replaceFamilyDashboardWidgets(desktop!.id, [{ widgetType: 'agenda', x: 1, y: 1, w: 3, h: 3, z: 1, config: { days: 4 } }, { widgetType: 'rules', x: 5, y: 1, w: 2, h: 2, z: 2 }]);
        await replaceFamilyDashboardWidgets(phone!.id, []);
        expect((await dashboardOn(device)).map((layout) => layout.widgets.map((widget) => widget.widgetType))).toEqual([[], ['agenda', 'rules']]);
        expect(await home.sync(device)).toEqual(Array(3).fill({ ok: true }));
        expect(await onServer(`SELECT widget_type FROM family_dashboard_widgets ORDER BY z`)).toEqual([{ widget_type: 'agenda' }, { widget_type: 'rules' }]);
    });

    it('is a parent\'s to arrange', async () => {
        await home.deviceFor(eli);
        await expect(addFamilyDashboardLayout({ breakpointKey: 'phone', label: 'Phone', minWidth: 0, maxWidth: 767, isDefault: false, sortOrder: 0 })).rejects.toBeInstanceOf(WriteRefusedError);
    });
});

describe('a person\'s own dashboard', () => {
    it('keeps the order of its widgets, which are off, and their settings', async () => {
        const device = await home.deviceFor(eli);
        await saveDashboardConfig(ELI, { widgetOrder: ['xp', 'chores'], disabledWidgets: ['balances'], widgetSettings: { chores: { days: 3 } } });
        await saveDashboardConfig(ELI, { widgetOrder: ['chores', 'xp'], disabledWidgets: [], widgetSettings: { chores: { days: 3 } } });
        const rows = await device.device.db.getAll<any>(`SELECT * FROM dashboard_configs`);
        expect(toDashboardConfig(rows[0])).toMatchObject({ familyMemberId: ELI, widgetOrder: ['chores', 'xp'], disabledWidgets: [], widgetSettings: { chores: { days: 3 } } });
        await home.sync(device);
        expect(await onServer(`SELECT family_member_id, widget_order FROM dashboard_configs`)).toEqual([{ family_member_id: ELI, widget_order: ['chores', 'xp'] }]);
    });
});
