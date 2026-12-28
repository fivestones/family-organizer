import { column, Schema, Table } from '@powersync/common';

// The database a device keeps: one table for each that a sync stream sends, with the columns it sends.
//
// A device holds every value as SQLite does: a boolean as 0 or 1, a day as `YYYY-MM-DD`, an instant as ISO 8601
// text, a time of day as `HH:MM:SS.mmm`, and a JSON document or a list of days as JSON text. Each area's row
// mappers turn those into the app's own types. A contract test holds this file to powersync/sync-config.yaml.

const { text, integer, real } = column;

const settings = new Table({ value: text });

const unit_definitions = new Table({
    code: text, name: text, symbol: text, is_monetary: integer, symbol_placement: text, symbol_spacing: integer, decimal_places: integer,
});

const family_members = new Table({
    name: text, role: text, email: text, color: text, photo_urls: text, sort_order: integer, has_pin: integer,
    last_display_currency: text, view_show_chore_descriptions: integer, view_show_task_details: integer,
    message_quiet_hours_enabled: integer, message_quiet_hours_start: text, message_quiet_hours_end: text,
    message_digest_mode: text, message_digest_window_minutes: integer, default_envelope_id: text, show_on_login: integer,
});

const chores = new Table({
    title: text, description: text, exdates: text, pause_state: text, hide_from_day_list: integer, sort_order: integer,
    estimated_duration_secs: integer,
    timing_mode: text, timing_window_key: text, timing_time: text, timing_start_time: text, timing_end_time: text,
    timing_marker_key: text, timing_chore_id: text, timing_event: text, timing_fallback_time: text, created_at: text,
});

// What changed about a chore from a day. An empty column is as it was the day before.
const chore_versions = new Table(
    {
        chore_id: text, effective_from: text, start_date: text, rrule: text, is_ended: integer, assignee_ids: text, rotation_type: text,
        starts_with: text, is_joint: integer, is_up_for_grabs: integer, reward_type: text, weight: real, reward_amount: real,
        reward_currency: text, changed_by: text, changed_at: text,
    },
    { indexes: { chore: ['chore_id', 'effective_from'] } }
);

// Someone away for some days, and how each of their chores is covered where it is not covered as the rest are.
const time_off = new Table({
    family_member_id: text, first_day: text, return_day: text, every_chore: integer, cover_by: text, owes_from: text,
    repeat_weeks: integer, days_here: text, last_day: text, from_afternoon: integer, created_by: text, created_at: text,
});
const time_off_jobs = new Table({ time_off_id: text, chore_id: text, cover: text, cover_by: text, days: text });

// A chore called off for a day, for everyone on it.
const chore_skips = new Table({ chore_id: text, day: text, reason: text, entered_on: text, skipped_by: text, skipped_at: text });

const chore_completions = new Table(
    { chore_id: text, completed_by: text, marked_by: text, date_due: text, completed_at: text, not_done: integer, allowance_awarded: integer },
    // A day's completions are found by the day; one chore's on a day by both together.
    { indexes: { day: ['date_due'], chore_day: ['chore_id', 'date_due'] } }
);

const routines = new Table({ name: text, on_step_overrun: text, sort_order: integer, created_at: text });

const routine_steps = new Table({ routine_id: text, chore_id: text, position: integer }, { indexes: { routine: ['routine_id'], chore: ['chore_id'] } });

const routine_marker_statuses = new Table(
    { day: text, marker_key: text, started_at: text, started_by: text, completed_at: text, completed_by: text },
    { indexes: { day: ['day'] } }
);

const countdown_runs = new Table(
    {
        family_member_id: text, day: text, routine_id: text, status: text, current_chore_id: text, skipped_chore_ids: text, started_at: text,
        step_started_at: text, step_extension_secs: integer, step_extension_count: integer, last_interaction_at: text, stopped_at: text,
        stopped_reason: text,
    },
    { indexes: { member_day: ['family_member_id', 'day'] } }
);

const history_events = new Table(
    {
        occurred_at: text, domain: text, action_type: text, summary: text, source: text, actor_id: text, chore_id: text, task_series_id: text,
        task_id: text, calendar_item_id: text, allowance_transaction_id: text, message_thread_id: text, message_id: text, scheduled_for: text,
        restore_timing: text, metadata: text,
    },
    { indexes: { occurred: ['occurred_at'] } }
);

const history_event_members = new Table(
    { history_event_id: text, family_member_id: text },
    { indexes: { event: ['history_event_id'], member: ['family_member_id'] } }
);

const grade_types = new Table({
    name: text, kind: text, low_value: real, high_value: real, low_label: text, high_label: text, steps: text, is_default: integer,
    sort_order: integer, created_at: text, updated_at: text,
});

const task_series = new Table(
    {
        name: text, description: text, family_member_id: text, chore_id: text, depends_on_series_id: text, start_date: text, target_end_date: text,
        planned_end_date: text, baseline_day_break_count: integer, work_ahead_allowed: integer, pull_forward_count: integer, pulled_forward_on: text,
        break_type: text, break_start_date: text, break_delay_value: real, break_delay_unit: text, created_at: text, updated_at: text,
    },
    { indexes: { chore: ['chore_id'], member: ['family_member_id'] } }
);

const tasks = new Table(
    {
        task_series_id: text, parent_task_id: text, title: text, notes: text, sort_order: integer, indentation_level: integer, is_day_break: integer,
        weight: real, specific_time: text, override_work_ahead: integer, workflow_state: text, last_active_state: text, child_tasks_complete: integer,
        completed_at: text, completed_on: text, deferred_until: text, noted_until: text, is_noted_indefinitely: integer, created_at: text,
        updated_at: text,
    },
    { indexes: { series: ['task_series_id', 'sort_order'], parent: ['parent_task_id'] } }
);

const task_attachments = new Table(
    {
        task_id: text, name: text, type: text, url: text, kind: text, size_bytes: integer, width: integer, height: integer, duration_sec: real,
        thumbnail_url: text, thumbnail_width: integer, thumbnail_height: integer, blurhash: text, waveform_peaks: text, created_at: text, updated_at: text,
    },
    { indexes: { task: ['task_id'] } }
);

const task_response_fields = new Table(
    {
        task_id: text, type: text, label: text, description: text, weight: real, required: integer, sort_order: integer, created_at: text,
        updated_at: text,
    },
    { indexes: { task: ['task_id'] } }
);

const task_updates = new Table(
    {
        task_id: text, actor_id: text, affected_person_id: text, reply_to_id: text, from_state: text, to_state: text, note: text, is_draft: integer,
        scheduled_for: text, restore_timing: text, grade_type_id: text, grade_numeric_value: real, grade_display_value: text,
        grade_is_provisional: integer, created_at: text, updated_at: text,
    },
    { indexes: { task: ['task_id', 'created_at'], reply: ['reply_to_id'] } }
);

const task_update_attachments = new Table(
    {
        update_id: text, name: text, type: text, url: text, kind: text, size_bytes: integer, width: integer, height: integer, duration_sec: real,
        thumbnail_url: text, thumbnail_width: integer, thumbnail_height: integer, blurhash: text, waveform_peaks: text, created_at: text, updated_at: text,
    },
    { indexes: { update: ['update_id'] } }
);

const task_response_field_values = new Table(
    {
        update_id: text, field_id: text, rich_text_content: text, file_url: text, file_name: text, file_type: text, file_size_bytes: integer,
        thumbnail_url: text, created_at: text, updated_at: text,
    },
    { indexes: { update: ['update_id'], field: ['field_id'] } }
);

const allowance_envelopes = new Table(
    {
        family_member_id: text, name: text, description: text, goal_amount: real, goal_currency: text, archived_at: text,
    },
    { indexes: { member: ['family_member_id'] } }
);

const envelope_balances = new Table({ envelope_id: text, currency: text, amount: real }, { indexes: { envelope: ['envelope_id'] } });

const allowance_transactions = new Table(
    {
        envelope_id: text, source_envelope_id: text, destination_envelope_id: text, transaction_type: text, amount: real, currency: text,
        description: text, created_by: text, distribution_key: text, created_at: text,
    },
    { indexes: { envelope: ['envelope_id', 'created_at'] } }
);

// What a parent said to a withdrawal that a kid made. Its id is the withdrawal's own.
const withdrawal_approvals = new Table({ outcome: text, decided_by: text, decided_at: text, note: text, returned_transaction_id: text });

const exchange_rates = new Table({ base_currency: text, target_currency: text, rate: real, fetched_at: text });

// What each paid or skipped allowance period covered, and who each fixed reward went to. Written by the server.
const allowance_settlements = new Table(
    {
        family_member_id: text, period_start: text, period_end: text, revision: integer, outcome: text, unit: text,
        allowance_rrule: text, allowance_start_date: text, payout_delay_days: integer, total_weight: real, completed_weight: real, entitlement: text,
        paid: text, edited: integer, created_by: text, created_at: text, request_id: text, base_parts: text, assigned_weights: text,
    },
    { indexes: { period: ['family_member_id', 'period_start', 'revision'] } }
);

const allowance_settlement_items = new Table(
    { settlement_id: text, completion_id: text, chore_id: text, date_due: text, done: integer, weight: real, reward_amount: real, reward_unit: text, reward_paid: integer },
    { indexes: { settlement: ['settlement_id'], completion: ['completion_id'] } }
);

const allowance_reward_payments = new Table(
    {
        chore_id: text, date_due: text, family_member_id: text, completion_id: text, amount: real, unit: text, settlement_id: text, transaction_id: text,
        created_by: text, created_at: text,
    },
    { indexes: { member: ['family_member_id'] } }
);

// The family's payday and each member's allowance terms, every version. Written by the server.
const allowance_paydays = new Table({
    version: integer, effective_from: text, rrule: text, start_date: text, payout_delay_days: integer, created_by: text, created_at: text, request_id: text,
});

const allowance_terms = new Table(
    {
        family_member_id: text, version: integer, effective_from: text, amount: real, unit: text, rrule: text, start_date: text, payout_delay_days: integer,
        created_by: text, created_at: text, request_id: text,
    },
    { indexes: { member: ['family_member_id', 'version'] } }
);

const announcements = new Table({
    title: text, rich_text_content: text, link_url: text, created_by: text, expires_at: text, archived_at: text, created_at: text, updated_at: text,
});

const content_categories = new Table({
    slug: text, name: text, default_duration_ms: integer, loop_when_empty: integer, created_at: text, updated_at: text,
});

const content_queue_items = new Table(
    {
        category_id: text, title: text, rich_text_content: text, link_url: text, status: text, sort_order: integer, duration_ms: integer, live_at: text,
        live_until: text, archived_at: text, created_by: text, created_at: text, updated_at: text,
    },
    { indexes: { category: ['category_id', 'status'] } }
);

const family_rules = new Table({
    title: text, sort_order: integer, is_archived: integer, active_version_id: text, created_at: text, updated_at: text,
});

const family_rule_versions = new Table(
    {
        rule_id: text, version_number: integer, rich_text_content: text, edit_note: text, previous_version_id: text, created_by: text, created_at: text,
    },
    { indexes: { rule: ['rule_id', 'version_number'] } }
);

const content_attachments = new Table(
    {
        announcement_id: text, queue_item_id: text, rule_version_id: text, name: text, type: text, url: text, kind: text, size_bytes: integer,
        width: integer, height: integer, duration_sec: real, thumbnail_url: text, thumbnail_width: integer, thumbnail_height: integer, blurhash: text,
        waveform_peaks: text, created_at: text, updated_at: text,
    },
    { indexes: { announcement: ['announcement_id'], queue_item: ['queue_item_id'], rule_version: ['rule_version_id'] } }
);

const family_dashboard_layouts = new Table({
    breakpoint_key: text, label: text, min_width: integer, max_width: integer, sort_order: integer, is_default: integer, created_at: text,
    updated_at: text,
});

const family_dashboard_widgets = new Table(
    {
        layout_id: text, widget_type: text, x: real, y: real, w: real, h: real, z: integer, config: text, created_at: text, updated_at: text,
    },
    { indexes: { layout: ['layout_id'] } }
);

const dashboard_configs = new Table({ widget_order: text, disabled_widgets: text, widget_settings: text, updated_at: text });

const history_event_attachments = new Table(
    {
        history_event_id: text, name: text, type: text, url: text, kind: text, size_bytes: integer, width: integer, height: integer, duration_sec: real,
        thumbnail_url: text, thumbnail_width: integer, thumbnail_height: integer, blurhash: text, waveform_peaks: text, created_at: text, updated_at: text,
    },
    { indexes: { event: ['history_event_id'] } }
);

const message_threads = new Table({
    thread_type: text, visibility: text, thread_key: text, title: text, is_closed: integer, created_by: text,
    latest_message_at: text, latest_message_author_id: text, latest_message_preview: text, created_at: text, updated_at: text,
});

const message_thread_members = new Table(
    {
        thread_id: text, family_member_id: text, member_role: text, notification_level: text, is_archived: integer, pinned_at: text, joined_at: text,
        last_read_at: text, last_read_message_id: text,
    },
    { indexes: { thread: ['thread_id'], member: ['family_member_id'] } }
);

const messages = new Table(
    {
        thread_id: text, author_id: text, body: text, importance: text, is_system: integer, reply_to_id: text, client_nonce: text, metadata: text,
        created_at: text, updated_at: text, edited_at: text, editable_until: text, deleted_at: text, removed_by: text, removed_reason: text,
        about: text, about_name: text, about_within: text,
    },
    { indexes: { thread: ['thread_id', 'created_at'], about: ['about'] } }
);

const message_attachments = new Table(
    {
        message_id: text, name: text, type: text, url: text, kind: text, size_bytes: integer, width: integer, height: integer, duration_sec: real,
        thumbnail_url: text, thumbnail_width: integer, thumbnail_height: integer, blurhash: text, waveform_peaks: text, created_at: text, updated_at: text,
    },
    { indexes: { message: ['message_id'] } }
);

const message_reactions = new Table({ message_id: text, family_member_id: text, emoji: text, created_at: text }, { indexes: { message: ['message_id'] } });

const message_acknowledgements = new Table({ message_id: text, family_member_id: text, kind: text, created_at: text }, { indexes: { message: ['message_id'] } });

const calendar_tags = new Table({ name: text, created_at: text, updated_at: text });

const calendar_items = new Table(
    {
        title: text, description: text, location: text, url: text, start_date: text, end_date: text, starts_at: text, ends_at: text, time_zone: text, nepali_start: text,
        status: text, event_type: text, visibility: text, transparency: text, priority: integer, uid: text, sequence: integer, dtstamp: text,
        last_modified: text, rrule: text, rdates: text, exdates: text, recurring_event_id: text, recurrence_id: text, recurrence_id_range: text,
        organizer: text, attendees: text, alarms: text, x_props: text, travel_duration_before_minutes: integer, travel_duration_after_minutes: integer,
        source_type: text, source_read_only: integer, source_sync_status: text, source_calendar_name: text, source_external_id: text,
        source_remote_url: text, created_at: text, updated_at: text,
    },
    { indexes: { days: ['start_date', 'end_date'], instants: ['starts_at', 'ends_at'], series: ['recurring_event_id'] } }
);

const calendar_item_members = new Table({ calendar_item_id: text, family_member_id: text }, { indexes: { item: ['calendar_item_id'], member: ['family_member_id'] } });

const calendar_item_tags = new Table({ calendar_item_id: text, tag_id: text }, { indexes: { item: ['calendar_item_id'], tag: ['tag_id'] } });

/** What published calendars say of a Nepali year, where it is not what the app comes with. */
const nepali_years = new Table({ year: integer, month_lengths: text });

const nepali_corrections = new Table({ found_at: text, changes: text, confirmed_by: text, confirmed_at: text });

const nepali_corrections_left = new Table({ correction_id: text, family_member_id: text, left_at: text });

const write_refusals = new Table({
    family_member_id: text, mutation: text, reason: text, table_name: text, row_id: text, refused_at: text, dismissed_at: text,
});

/**
 * Not data: the name a mutation gives its own transaction. One row is written with every local transaction and
 * travels with its upload, so the server can tell a transaction it has seen from one it has not. Nothing is kept
 * of it on the device.
 */
const local_transactions = new Table({ mutation: text }, { insertOnly: true });

export const AppSchema = new Schema({
    settings, unit_definitions, family_members, chores, chore_versions, time_off, time_off_jobs, chore_skips, chore_completions, routines, routine_steps, routine_marker_statuses,
    countdown_runs, history_events, history_event_members,
    grade_types, task_series, tasks, task_attachments, task_response_fields, task_updates, task_update_attachments, task_response_field_values,
    allowance_envelopes, envelope_balances, allowance_transactions, withdrawal_approvals, exchange_rates, allowance_settlements, allowance_settlement_items, allowance_reward_payments,
    allowance_paydays, allowance_terms,
    announcements, content_categories, content_queue_items, family_rules, family_rule_versions, content_attachments, family_dashboard_layouts, family_dashboard_widgets, dashboard_configs, history_event_attachments,
    message_threads, message_thread_members, messages, message_attachments, message_reactions, message_acknowledgements,
    calendar_tags, calendar_items, calendar_item_members, calendar_item_tags, nepali_years, nepali_corrections, nepali_corrections_left,
    write_refusals, local_transactions,
});

/** The device's tables as typed SQL sees them. */
export type ClientDatabase = (typeof AppSchema)['types'];

/** The table that names transactions. It is never sent as a write of its own. */
export const TRANSACTION_TABLE = 'local_transactions';

/**
 * When a device that has nothing yet is given a table: 1 is what every page needs and what someone's messages are, 3 is
 * what has happened, and everything else is 2. It is the `priority` of the table's stream in powersync/sync-config.yaml.
 */
export type Arrival = 1 | 2 | 3;
const FIRST: ReadonlySet<string> = new Set<keyof ClientDatabase>([
    'settings', 'unit_definitions', 'family_members', 'nepali_years',
    'message_threads', 'message_thread_members', 'messages', 'message_attachments', 'message_reactions', 'message_acknowledgements',
]);
const LAST: ReadonlySet<string> = new Set<keyof ClientDatabase>(['history_events', 'history_event_members', 'history_event_attachments']);

/** When the last of some tables is here. */
export const arrivalOf = (tables: readonly string[]): Arrival => (tables.some((table) => LAST.has(table)) ? 3 : tables.every((table) => FIRST.has(table)) ? 1 : 2);
