import { currentDevice } from '../powersync/current';
import type { Device } from '../powersync/device';
import { useLiveRead } from '../powersync/live';
import { mutate } from '../powersync/mutate';
import { deleteRow, insertRow, readRow, updateRow } from '../powersync/rows';
import type { ClientDatabase } from '../powersync/schema';
import { all, asRecord, flag, fromJson, sqlFor, type Reader, type Writer } from '../powersync/sql';
import type { QueryResult, ReadOptions } from '../query-result';

// The dashboards: the family's, laid out once for each width of screen with widgets placed freely on it, a
// parent's to arrange; and each person's own, which keeps the order of its widgets, which are off, and their
// settings.

export interface FamilyDashboardWidget {
    id: string;
    layoutId: string;
    widgetType: string;
    x: number;
    y: number;
    w: number;
    h: number;
    /** Which is in front: the highest. */
    z: number;
    /** The widget's own settings, which only it reads. */
    config: Record<string, unknown> | null;
    createdAt: string;
    updatedAt: string;
}

export interface FamilyDashboardLayout {
    id: string;
    breakpointKey: string;
    label: string;
    minWidth: number;
    maxWidth: number;
    /** One of the widths the app sets up for itself, as against one a parent added. */
    isDefault: boolean;
    sortOrder: number;
    createdAt: string;
    updatedAt: string;
    widgets: FamilyDashboardWidget[];
}

/** How one person has arranged their own dashboard. Absent until they change anything. */
export interface DashboardConfigRecord {
    familyMemberId: string;
    widgetOrder: string[] | null;
    disabledWidgets: string[] | null;
    widgetSettings: Record<string, Record<string, unknown>> | null;
    updatedAt: string;
}

type LayoutRow = ClientDatabase['family_dashboard_layouts'];
type WidgetRow = ClientDatabase['family_dashboard_widgets'];
type ConfigRow = ClientDatabase['dashboard_configs'];

// ---- The family dashboard ----

export interface RawFamilyDashboard {
    layouts: LayoutRow[];
    widgets: WidgetRow[];
}

export async function readFamilyDashboard(reader: Reader): Promise<RawFamilyDashboard> {
    return {
        layouts: await all<LayoutRow>(reader, sqlFor.selectFrom('family_dashboard_layouts').selectAll().orderBy('sort_order').orderBy('id')),
        widgets: await all<WidgetRow>(reader, sqlFor.selectFrom('family_dashboard_widgets').selectAll().orderBy('z').orderBy('id')),
    };
}

export function toFamilyDashboard(raw: RawFamilyDashboard): FamilyDashboardLayout[] {
    const widgetsOf = new Map<string, FamilyDashboardWidget[]>();
    for (const row of raw.widgets) {
        if (!row.layout_id) continue;
        const widget: FamilyDashboardWidget = {
            id: row.id,
            layoutId: row.layout_id,
            widgetType: row.widget_type ?? '',
            x: row.x ?? 0,
            y: row.y ?? 0,
            w: row.w ?? 0,
            h: row.h ?? 0,
            z: row.z ?? 0,
            config: asRecord(fromJson(row.config)),
            createdAt: row.created_at ?? '',
            updatedAt: row.updated_at ?? '',
        };
        widgetsOf.set(row.layout_id, [...(widgetsOf.get(row.layout_id) ?? []), widget]);
    }
    return raw.layouts.map((row) => ({
        id: row.id,
        breakpointKey: row.breakpoint_key ?? '',
        label: row.label ?? '',
        minWidth: row.min_width ?? 0,
        maxWidth: row.max_width ?? 0,
        isDefault: flag(row.is_default),
        sortOrder: row.sort_order ?? 0,
        createdAt: row.created_at ?? '',
        updatedAt: row.updated_at ?? '',
        widgets: widgetsOf.get(row.id) ?? [],
    }));
}

const NO_LAYOUTS: FamilyDashboardLayout[] = [];

/** Live. Every layout of the family dashboard, narrowest first, with its widgets. */
export function useFamilyDashboard(options?: ReadOptions): QueryResult<FamilyDashboardLayout[]> {
    return useLiveRead(currentDevice().db, ['family_dashboard_layouts', 'family_dashboard_widgets'], readFamilyDashboard, toFamilyDashboard, NO_LAYOUTS, [], options);
}

export interface NewFamilyDashboardLayout {
    breakpointKey: string;
    label: string;
    minWidth: number;
    maxWidth: number;
    isDefault: boolean;
    sortOrder: number;
}

/** Adds a layout for a width of screen. Answers with its id. */
export async function addFamilyDashboardLayout(layout: NewFamilyDashboardLayout): Promise<string> {
    const device = currentDevice();
    return mutate(device, 'addFamilyDashboardLayout', async (writer) => {
        const now = device.now().toISOString();
        return insertRow(device, writer, 'family_dashboard_layouts', {
            id: device.createId(),
            breakpoint_key: layout.breakpointKey,
            label: layout.label,
            min_width: Math.round(layout.minWidth),
            max_width: Math.round(layout.maxWidth),
            is_default: layout.isDefault,
            sort_order: layout.sortOrder,
            created_at: now,
            updated_at: now,
        });
    });
}

/** Removes a layout with its widgets. */
export async function removeFamilyDashboardLayout(layoutId: string): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'removeFamilyDashboardLayout', async (writer) => {
        const widgets = await all(writer, sqlFor.selectFrom('family_dashboard_widgets').select('id').where('layout_id', '=', layoutId));
        for (const widget of widgets) await deleteRow(device, writer, 'family_dashboard_widgets', widget.id);
        await deleteRow(device, writer, 'family_dashboard_layouts', layoutId);
    });
}

export interface WidgetPlacement {
    x: number;
    y: number;
    w: number;
    h: number;
    z: number;
}

/** Puts a widget on a layout. Answers with its id. */
export async function addFamilyDashboardWidget(layoutId: string, widget: NewFamilyDashboardWidget): Promise<string> {
    const device = currentDevice();
    return mutate(device, 'addFamilyDashboardWidget', async (writer) => insertRow(device, writer, 'family_dashboard_widgets', widgetRow(device, layoutId, widget, device.now().toISOString())));
}

export interface WidgetChange {
    id: string;
    changes: Partial<WidgetPlacement> & { config?: Record<string, unknown> | null };
}

async function applyWidgetChange(device: Device, writer: Writer, change: WidgetChange, now: string): Promise<void> {
    const columns: Record<string, unknown> = { updated_at: now };
    for (const key of ['x', 'y', 'w', 'h'] as const) if (change.changes[key] !== undefined) columns[key] = change.changes[key];
    if (change.changes.z !== undefined) columns.z = Math.round(change.changes.z);
    if (change.changes.config !== undefined) columns.config = change.changes.config;
    await updateRow(device, writer, 'family_dashboard_widgets', change.id, columns);
}

/** Moves, resizes or reconfigures widgets, together. */
export async function updateFamilyDashboardWidgets(changes: readonly WidgetChange[]): Promise<void> {
    if (changes.length === 0) return;
    const device = currentDevice();
    return mutate(device, 'updateFamilyDashboardWidgets', async (writer) => {
        const now = device.now().toISOString();
        for (const change of changes) await applyWidgetChange(device, writer, change, now);
    });
}

export type NewFamilyDashboardWidget = WidgetPlacement & { widgetType: string; config?: Record<string, unknown> | null };

function widgetRow(device: Device, layoutId: string, widget: NewFamilyDashboardWidget, now: string) {
    return {
        id: device.createId(),
        layout_id: layoutId,
        widget_type: widget.widgetType,
        x: widget.x,
        y: widget.y,
        w: widget.w,
        h: widget.h,
        z: Math.round(widget.z),
        config: widget.config ?? null,
        created_at: now,
        updated_at: now,
    };
}

/** Sets up layouts with their widgets, together: the family dashboard as it first appears. */
export async function addFamilyDashboardLayouts(entries: ReadonlyArray<{ layout: NewFamilyDashboardLayout; widgets: readonly NewFamilyDashboardWidget[] }>): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'addFamilyDashboardLayouts', async (writer) => {
        const now = device.now().toISOString();
        for (const { layout, widgets } of entries) {
            const layoutId = await insertRow(device, writer, 'family_dashboard_layouts', {
                id: device.createId(),
                breakpoint_key: layout.breakpointKey,
                label: layout.label,
                min_width: Math.round(layout.minWidth),
                max_width: Math.round(layout.maxWidth),
                is_default: layout.isDefault,
                sort_order: layout.sortOrder,
                created_at: now,
                updated_at: now,
            });
            for (const widget of widgets) await insertRow(device, writer, 'family_dashboard_widgets', widgetRow(device, layoutId, widget, now));
        }
    });
}

/** Replaces every widget on a layout with these, in one change. */
export async function replaceFamilyDashboardWidgets(layoutId: string, widgets: readonly NewFamilyDashboardWidget[]): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'replaceFamilyDashboardWidgets', async (writer) => {
        const now = device.now().toISOString();
        const held = await all(writer, sqlFor.selectFrom('family_dashboard_widgets').select('id').where('layout_id', '=', layoutId));
        for (const widget of held) await deleteRow(device, writer, 'family_dashboard_widgets', widget.id);
        for (const widget of widgets) await insertRow(device, writer, 'family_dashboard_widgets', widgetRow(device, layoutId, widget, now));
    });
}

export async function removeFamilyDashboardWidget(widgetId: string): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'removeFamilyDashboardWidget', async (writer) => {
        await deleteRow(device, writer, 'family_dashboard_widgets', widgetId);
    });
}

// ---- Each person's own dashboard ----

const textList = (value: unknown): string[] | null => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : null);

export function toDashboardConfig(row: ConfigRow): DashboardConfigRecord {
    const settings = asRecord(fromJson(row.widget_settings));
    return {
        // A device knows the row by its key alone, the person's id.
        familyMemberId: row.id,
        widgetOrder: textList(fromJson(row.widget_order)),
        disabledWidgets: textList(fromJson(row.disabled_widgets)),
        widgetSettings: settings ? (Object.fromEntries(Object.entries(settings).map(([key, value]) => [key, asRecord(value) ?? {}])) as Record<string, Record<string, unknown>>) : null,
        updatedAt: row.updated_at ?? '',
    };
}

/** Live. How a person has arranged their dashboard, or `null` when they have changed nothing. */
export function useDashboardConfig(familyMemberId: string | null, options?: ReadOptions): QueryResult<DashboardConfigRecord | null> {
    return useLiveRead(
        currentDevice().db,
        ['dashboard_configs'],
        async (reader) => (familyMemberId ? await all<ConfigRow>(reader, sqlFor.selectFrom('dashboard_configs').selectAll().where('id', '=', familyMemberId)) : []),
        (rows) => (rows[0] ? toDashboardConfig(rows[0]) : null),
        null,
        [familyMemberId],
        { ...options, enabled: options?.enabled !== false && familyMemberId !== null }
    );
}

/** Keeps how a person has arranged their dashboard. */
export async function saveDashboardConfig(
    familyMemberId: string,
    config: { widgetOrder: readonly string[]; disabledWidgets: readonly string[]; widgetSettings: Record<string, Record<string, unknown>> }
): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'saveDashboardConfig', async (writer) => {
        const columns = { widget_order: [...config.widgetOrder], disabled_widgets: [...config.disabledWidgets], widget_settings: config.widgetSettings, updated_at: device.now().toISOString() };
        if (await readRow(writer, 'dashboard_configs', familyMemberId)) await updateRow(device, writer, 'dashboard_configs', familyMemberId, columns);
        else await insertRow(device, writer, 'dashboard_configs', { family_member_id: familyMemberId, ...columns });
    });
}
