import type { Principal } from '../session/principal';
import type { ColumnRule, Row, TablePolicy, Verdict } from './types';

// The write rules: for each table a device may write, who may insert, change and delete a row.
//
// They start from instant.perms.ts and keep every ability a person has today. docs/powersync-migration.md, "The
// write rules", lists the few places where they are deliberately stricter. A table that is not here cannot be
// written from a device at all: money, messages and everything the server keeps for itself.
//
// Each rule is a pure function of who is asking and the row, so the same file answers at once on the device and
// with authority on the server.

const text: ColumnRule = { kind: 'text' };
const uuid: ColumnRule = { kind: 'uuid' };
const boolean: ColumnRule = { kind: 'boolean' };
const integer: ColumnRule = { kind: 'integer' };
const number: ColumnRule = { kind: 'number' };
const day: ColumnRule = { kind: 'day' };
const instant: ColumnRule = { kind: 'instant' };
const time: ColumnRule = { kind: 'time' };
const json: ColumnRule = { kind: 'json' };
const oneOf = (...words: string[]): ColumnRule => ({ kind: 'text', oneOf: words });

const isParent = (principal: Principal) => principal.type === 'parent';
/**
 * The family member a kid session is signed in as. The shared kid session is nobody, and owns nothing. What it may do
 * is check off chores for whoever is picked at the screen, whom it names. The server takes its word for who that was,
 * as it does for a child who logs in without a PIN.
 */
const kidSelf = (principal: Principal) => (principal.type === 'kid' ? principal.familyMemberId : null);

const parentsOnly = (principal: Principal): Verdict => (isParent(principal) ? null : 'not_allowed');
const nobody = (): Verdict => 'not_allowed';
const only = (changed: readonly string[], allowed: readonly string[]) => changed.every((column) => allowed.includes(column));

/** Parents write it; everyone else only reads it. */
const parentsWrite = { insert: parentsOnly, update: parentsOnly, delete: parentsOnly };

const anyone = (): Verdict => null;
/** Anyone signed in writes it: a parent, a kid, or the kid session a shared device rests on. */
const familyWrites = { insert: anyone, update: anyone, delete: anyone };

/**
 * Whether a kid's completion says truthfully who made it: their own needs no one named, or names them; anyone
 * else's must name them.
 */
const markedHonestly = (self: string, row: Row) => (row.completed_by === self ? row.marked_by == null || row.marked_by === self : row.marked_by === self);

/** What a kid may change on their own row: how the app looks and behaves for them, and which envelope is their default. */
const OWN_PREFERENCES = [
    'last_display_currency', 'view_show_chore_descriptions', 'view_show_task_details', 'message_quiet_hours_enabled',
    'message_quiet_hours_start', 'message_quiet_hours_end', 'message_digest_mode', 'message_digest_window_minutes',
    'default_envelope_id',
] as const;

/** What bringing a series' next tasks forward changes, and putting them back. */
const PULLING_FORWARD = ['pull_forward_count', 'pulled_forward_on', 'updated_at'] as const;

/** What the history calls checking off a chore or moving its task on, taking that back, and going on to the next tasks. */
const CHECKING_OFF = ['chore_marked_done', 'chore_marked_undone', 'task_progress_updated', 'task_restored', 'task_series_pull_forward'];

export const POLICY = {
    settings: {
        key: ['name'],
        columns: { name: text, value: json },
        ...parentsWrite,
    },

    unit_definitions: {
        key: ['id'],
        columns: { id: uuid, code: text, name: text, symbol: text, is_monetary: boolean, symbol_placement: oneOf('before', 'after'), symbol_spacing: boolean, decimal_places: integer },
        ...parentsWrite,
    },

    family_members: {
        key: ['id'],
        // No PIN: its hash is set by the server and never comes from a device.
        columns: {
            id: uuid, name: text, role: oneOf('parent', 'child'), email: text, color: text, photo_urls: json, sort_order: integer,
            last_display_currency: text, view_show_chore_descriptions: boolean, view_show_task_details: boolean,
            message_quiet_hours_enabled: boolean, message_quiet_hours_start: time, message_quiet_hours_end: time,
            message_digest_mode: oneOf('immediate', 'digest'), message_digest_window_minutes: integer, show_on_login: boolean,
            // The database holds this to an envelope of the member's own.
            default_envelope_id: uuid,
        },
        insert: parentsOnly,
        update(principal, current, _next, changed) {
            if (isParent(principal)) return null;
            if (kidSelf(principal) === null) return 'not_allowed';
            if (current.id !== kidSelf(principal)) return 'not_yours';
            return only(changed, OWN_PREFERENCES) ? null : 'column_not_allowed';
        },
        delete: parentsOnly,
    },

    chores: {
        key: ['id'],
        columns: {
            id: uuid, title: text, description: text, exdates: { kind: 'days' }, pause_state: json, hide_from_day_list: boolean,
            sort_order: integer, estimated_duration_secs: integer,
            timing_mode: oneOf('anytime', 'named_window', 'before_time', 'after_time', 'between_times', 'before_marker', 'after_marker', 'before_chore', 'after_chore'),
            timing_window_key: text, timing_time: time, timing_start_time: time, timing_end_time: time, timing_marker_key: text,
            timing_chore_id: uuid, timing_event: oneOf('started', 'completed'), timing_fallback_time: time, created_at: instant,
        },
        ...parentsWrite,
    },

    chore_versions: {
        // One for a chore and a day, so two devices that change the same chore from the same day write one row, and
        // each column keeps the value last given it.
        key: ['chore_id', 'effective_from'],
        columns: {
            chore_id: uuid, effective_from: day, start_date: day, rrule: text, is_ended: boolean, assignee_ids: { kind: 'uuids' },
            rotation_type: oneOf('none', 'daily', 'weekly', 'monthly'), starts_with: uuid, is_joint: boolean, is_up_for_grabs: boolean,
            reward_type: oneOf('fixed', 'weight'), weight: number, reward_amount: number, reward_currency: text, changed_by: uuid, changed_at: instant,
        },
        ...parentsWrite,
    },

    time_off: {
        key: ['id'],
        columns: {
            id: uuid, family_member_id: uuid, first_day: day, return_day: day, every_chore: boolean, cover_by: uuid, owes_from: day,
            repeat_weeks: integer, days_here: { kind: 'days' }, last_day: day, from_afternoon: boolean, created_by: uuid, created_at: instant,
        },
        ...parentsWrite,
    },

    time_off_jobs: {
        key: ['time_off_id', 'chore_id'],
        columns: { time_off_id: uuid, chore_id: uuid, cover: oneOf('rotation', 'person', 'none'), cover_by: uuid, days: json },
        ...parentsWrite,
    },

    chore_skips: {
        // One for a chore and a day, so two parents who call off the same one write one row.
        key: ['chore_id', 'day'],
        columns: { chore_id: uuid, day, reason: text, entered_on: day, skipped_by: uuid, skipped_at: instant },
        ...parentsWrite,
    },

    chore_completions: {
        key: ['id'],
        columns: { id: uuid, chore_id: uuid, completed_by: uuid, marked_by: uuid, date_due: day, completed_at: instant, not_done: boolean, allowance_awarded: boolean },
        place: ['chore_id', 'completed_by', 'date_due'],
        // A checkoff is never lost because two devices made it: the first to arrive stands, with its time and name. The
        // one thing that holds against it is a parent's "not done", whichever arrives first (David, December 25, 2026).
        settle(principal, current, sent, { isNew, notDoneByParent }) {
            // Every new row says that it has not been paid for. The one that stands may have been.
            const { allowance_awarded: awarded, ...unpaid } = sent;
            const values: Record<string, unknown> = isNew && awarded !== true ? unpaid : { ...sent };
            // A device leaves out what is empty in a new row, and what it did not change in one it had. Either way the
            // name on the row that stands may be of whoever touched it last, and not of whoever is making this change.
            if (values.marked_by === undefined) {
                const self = principal.familyMemberId;
                const makes = values.completed_at != null || values.not_done === true;
                if (isNew) values.marked_by = null;
                else if (makes && self) values.marked_by = (values.completed_by ?? current.completed_by) === self ? null : self;
            }
            // A claim on what someone else has done is for the rules on a change to answer.
            if (values.completed_by !== undefined && values.completed_by !== current.completed_by) return { values };

            const isDone = current.completed_at != null;
            if (values.completed_at != null) {
                if (isDone) {
                    const { completed_at: _at, not_done: _notDone, marked_by: _markedBy, ...rest } = values;
                    return { values: rest };
                }
                // A device that knew of the mark says that it is taking it off.
                const unseen = current.not_done === true && (isNew || values.not_done === undefined);
                if (unseen && notDoneByParent) return { refuse: 'marked_not_done' };
                return { values: unseen ? { ...values, not_done: false } : values };
            }
            if (values.not_done === true) {
                const unseen = isDone && (isNew || values.completed_at === undefined);
                if (unseen && !isParent(principal)) return { refuse: 'conflict' };
                return { values: unseen ? { ...values, completed_at: null } : values };
            }
            // Taking back a checkoff, or a mark, that has been taken back already.
            const alreadyBack = values.not_done === false ? current.not_done !== true && values.completed_at === undefined : values.completed_at === null && !isDone;
            return { values: alreadyBack ? {} : values };
        },
        // A kid checks and unchecks chores for anyone in the family, not only their own: an older child marks off a
        // younger one's chore once it is done, since the younger ones have no device to do it on. The completion
        // stays the person's whose chore it is, and `marked_by` names whoever else made the change, so there is
        // always a record of who did it. David decided this on 18 October 2026.
        insert(principal, next) {
            // Whether it has been paid for is the server's to say, when a parent settles its period.
            if (next.allowance_awarded === true) return 'column_not_allowed';
            if (isParent(principal)) return null;
            const self = kidSelf(principal);
            return self === null || markedHonestly(self, next) ? null : 'not_yours';
        },
        update(principal, current, next, changed) {
            // Which chore and which day a completion is for never change, and nor does whether it was paid for.
            if (changed.includes('chore_id') || changed.includes('date_due') || changed.includes('allowance_awarded')) return 'column_not_allowed';
            // A completion that stands belongs to whoever completed it, whoever is asking. This is what makes the
            // first claim on an up-for-grabs chore win: a second device's claim finds the first's row here.
            if (current.completed_at != null && changed.includes('completed_by')) return 'already_claimed';
            if (isParent(principal)) return null;
            const self = kidSelf(principal);
            if (!only(changed, ['completed_by', 'marked_by', 'completed_at', 'not_done'])) return 'column_not_allowed';
            // One a parent has marked as not done is not handed to someone else by a kid; checked and unchecked, it is
            // free to be done by another.
            if (changed.includes('completed_by') && current.not_done === true) return 'not_yours';
            return self === null || markedHonestly(self, next) ? null : 'not_yours';
        },
        delete: parentsOnly,
    },

    routines: {
        key: ['id'],
        columns: { id: uuid, name: text, on_step_overrun: oneOf('wait', 'advance'), sort_order: integer, created_at: instant },
        ...parentsWrite,
    },

    routine_steps: {
        key: ['routine_id', 'chore_id'],
        columns: { routine_id: uuid, chore_id: uuid, position: integer },
        ...parentsWrite,
    },

    routine_marker_statuses: {
        key: ['day', 'marker_key'],
        columns: { day, marker_key: text, started_at: instant, started_by: uuid, completed_at: instant, completed_by: uuid },
        ...parentsWrite,
    },

    countdown_runs: {
        key: ['id'],
        columns: {
            id: uuid, family_member_id: uuid, day, routine_id: uuid, status: oneOf('running', 'stopped'), current_chore_id: uuid,
            skipped_chore_ids: { kind: 'uuids' }, started_at: instant, step_started_at: instant, step_extension_secs: integer,
            step_extension_count: integer, last_interaction_at: instant, stopped_at: instant, stopped_reason: text,
        },
        // A kid runs their own countdown and nobody else's. The shared session runs that of whoever is picked.
        insert(principal, next) {
            if (isParent(principal)) return null;
            const self = kidSelf(principal);
            return self === null || next.family_member_id === self ? null : 'not_yours';
        },
        update(principal, current, _next, changed) {
            // Whose run it is, and for which day, never change.
            if (changed.includes('family_member_id') || changed.includes('day')) return 'column_not_allowed';
            if (isParent(principal)) return null;
            const self = kidSelf(principal);
            return self === null || current.family_member_id === self ? null : 'not_yours';
        },
        delete: parentsOnly,
    },

    // The record of what happened is added to and never changed.
    grade_types: {
        key: ['id'],
        columns: {
            id: uuid, name: text, kind: oneOf('number', 'letter', 'stars', 'freeform'), low_value: number, high_value: number, low_label: text,
            high_label: text, steps: json, is_default: boolean, sort_order: integer, created_at: instant, updated_at: instant,
        },
        ...parentsWrite,
    },

    task_series: {
        key: ['id'],
        columns: {
            id: uuid, name: text, description: text, family_member_id: uuid, chore_id: uuid, depends_on_series_id: uuid, start_date: day,
            target_end_date: day, planned_end_date: day, baseline_day_break_count: integer, work_ahead_allowed: boolean, pull_forward_count: integer,
            pulled_forward_on: day, break_type: text, break_start_date: day, break_delay_value: number, break_delay_unit: text, created_at: instant, updated_at: instant,
        },
        insert: parentsOnly,
        // A kid goes on to their own next tasks early, where a parent has allowed that. All else about a series is a parent's.
        update(principal, current, _next, changed) {
            if (isParent(principal)) return null;
            if (!only(changed, PULLING_FORWARD) || current.work_ahead_allowed !== true) return 'not_allowed';
            const self = kidSelf(principal);
            return self === null || current.family_member_id == null || current.family_member_id === self ? null : 'not_yours';
        },
        delete: parentsOnly,
    },

    tasks: {
        key: ['id'],
        columns: {
            id: uuid, task_series_id: uuid, parent_task_id: uuid, title: text, notes: text, sort_order: integer, indentation_level: integer,
            is_day_break: boolean, weight: number, specific_time: time, override_work_ahead: boolean,
            workflow_state: oneOf('not_started', 'in_progress', 'blocked', 'skipped', 'needs_review', 'done'),
            last_active_state: oneOf('not_started', 'in_progress'), child_tasks_complete: boolean, completed_at: instant, completed_on: day,
            deferred_until: day, noted_until: day, is_noted_indefinitely: boolean, created_at: instant, updated_at: instant,
        },
        // Which series a task belongs to is the parent's to say, as joining the two is today. A kid works through
        // the tasks that are there.
        insert: parentsOnly,
        update: (principal, _current, _next, changed) => (!isParent(principal) && changed.includes('task_series_id') ? 'column_not_allowed' : null),
        delete: anyone,
    },

    task_attachments: {
        key: ['id'],
        columns: {
            id: uuid, task_id: uuid, name: text, type: text, url: text, kind: text, size_bytes: integer, width: integer, height: integer,
            duration_sec: number, thumbnail_url: text, thumbnail_width: integer, thumbnail_height: integer, blurhash: text, waveform_peaks: json,
            created_at: instant, updated_at: instant,
        },
        ...familyWrites,
    },

    task_response_fields: {
        key: ['id'],
        columns: {
            id: uuid, task_id: uuid, type: oneOf('rich_text', 'photo', 'video', 'audio', 'file'), label: text, description: text, weight: number,
            required: boolean, sort_order: integer, created_at: instant, updated_at: instant,
        },
        ...parentsWrite,
    },

    task_updates: {
        key: ['id'],
        columns: {
            id: uuid, task_id: uuid, actor_id: uuid, affected_person_id: uuid, reply_to_id: uuid,
            from_state: oneOf('not_started', 'in_progress', 'blocked', 'skipped', 'needs_review', 'done'),
            to_state: oneOf('not_started', 'in_progress', 'blocked', 'skipped', 'needs_review', 'done'), note: text, is_draft: boolean,
            scheduled_for: day, restore_timing: oneOf('now', 'next_scheduled'), grade_type_id: uuid, grade_numeric_value: number,
            grade_display_value: text, grade_is_provisional: boolean, created_at: instant, updated_at: instant,
        },
        ...familyWrites,
    },

    task_update_attachments: {
        key: ['id'],
        columns: {
            id: uuid, update_id: uuid, name: text, type: text, url: text, kind: text, size_bytes: integer, width: integer, height: integer,
            duration_sec: number, thumbnail_url: text, thumbnail_width: integer, thumbnail_height: integer, blurhash: text, waveform_peaks: json,
            created_at: instant, updated_at: instant,
        },
        ...familyWrites,
    },

    task_response_field_values: {
        key: ['id'],
        columns: {
            id: uuid, update_id: uuid, field_id: uuid, rich_text_content: text, file_url: text, file_name: text, file_type: text,
            file_size_bytes: integer, thumbnail_url: text, created_at: instant, updated_at: instant,
        },
        ...familyWrites,
    },

    // Money is written by the server. What is left to a device is what an envelope is called and what it is
    // saving for: a parent on any envelope, a kid on their own. Whose it is, and whether it is archived, are not
    // columns a device may send at all, and neither a balance nor a ledger row is in this file.
    allowance_envelopes: {
        key: ['id'],
        columns: { id: uuid, name: text, description: text, goal_amount: number, goal_currency: text },
        insert: nobody,
        update(principal, current) {
            if (isParent(principal)) return null;
            const self = kidSelf(principal);
            if (self === null) return 'not_allowed';
            return current.family_member_id === self ? null : 'not_yours';
        },
        delete: nobody,
    },

    exchange_rates: {
        key: ['base_currency', 'target_currency'],
        columns: { base_currency: text, target_currency: text, rate: number, fetched_at: instant },
        ...parentsWrite,
    },

    announcements: {
        key: ['id'],
        columns: {
            id: uuid, title: text, rich_text_content: text, link_url: text, created_by: uuid, expires_at: instant, archived_at: instant,
            created_at: instant, updated_at: instant,
        },
        ...parentsWrite,
    },

    content_categories: {
        key: ['id'],
        columns: {
            id: uuid, slug: text, name: text, default_duration_ms: integer, loop_when_empty: boolean, created_at: instant, updated_at: instant,
        },
        ...parentsWrite,
    },

    content_queue_items: {
        key: ['id'],
        columns: {
            id: uuid, category_id: uuid, title: text, rich_text_content: text, link_url: text, status: oneOf('queued', 'live', 'archived'),
            sort_order: integer, duration_ms: integer, live_at: instant, live_until: instant, archived_at: instant, created_by: uuid,
            created_at: instant, updated_at: instant,
        },
        ...parentsWrite,
    },

    family_rules: {
        key: ['id'],
        columns: {
            id: uuid, title: text, sort_order: integer, is_archived: boolean, active_version_id: uuid, created_at: instant, updated_at: instant,
        },
        ...parentsWrite,
    },

    family_rule_versions: {
        key: ['id'],
        columns: {
            id: uuid, rule_id: uuid, version_number: integer, rich_text_content: text, edit_note: text, previous_version_id: uuid, created_by: uuid,
            created_at: instant,
        },
        // A rule's words are kept as they were. A parent writes a new version; nobody changes or removes an old one.
        insert: parentsOnly,
        update: nobody,
        delete: nobody,
    },

    content_attachments: {
        key: ['id'],
        columns: {
            id: uuid, announcement_id: uuid, queue_item_id: uuid, rule_version_id: uuid, name: text, type: text, url: text, kind: text,
            size_bytes: integer, width: integer, height: integer, duration_sec: number, thumbnail_url: text, thumbnail_width: integer,
            thumbnail_height: integer, blurhash: text, waveform_peaks: json, created_at: instant, updated_at: instant,
        },
        ...parentsWrite,
    },

    family_dashboard_layouts: {
        key: ['id'],
        columns: {
            id: uuid, breakpoint_key: text, label: text, min_width: integer, max_width: integer, sort_order: integer, is_default: boolean,
            created_at: instant, updated_at: instant,
        },
        ...parentsWrite,
    },

    family_dashboard_widgets: {
        key: ['id'],
        columns: {
            id: uuid, layout_id: uuid, widget_type: text, x: number, y: number, w: number, h: number, z: integer, config: json, created_at: instant,
            updated_at: instant,
        },
        ...parentsWrite,
    },

    dashboard_configs: {
        key: ['family_member_id'],
        columns: {
            family_member_id: uuid, widget_order: json, disabled_widgets: json, widget_settings: json, updated_at: instant,
        },
        ...familyWrites,
    },

    history_event_attachments: {
        key: ['id'],
        columns: {
            id: uuid, history_event_id: uuid, name: text, type: text, url: text, kind: text, size_bytes: integer, width: integer, height: integer,
            duration_sec: number, thumbnail_url: text, thumbnail_width: integer, thumbnail_height: integer, blurhash: text, waveform_peaks: json,
            created_at: instant, updated_at: instant,
        },
        // Like the entry it is on: added by anyone signed in, and never changed or removed.
        insert: anyone,
        update: nobody,
        delete: nobody,
    },



    calendar_tags: {
        key: ['id'],
        columns: {
            id: uuid, name: text, created_at: instant, updated_at: instant,
        },
        ...parentsWrite,
    },

    calendar_items: {
        key: ['id'],
        columns: {
            id: uuid, title: text, description: text, location: text, url: text, start_date: day, end_date: day, starts_at: instant, ends_at: instant,
            time_zone: text, nepali_start: text, status: oneOf('tentative', 'confirmed', 'cancelled'), event_type: text, visibility: text,
            transparency: oneOf('opaque', 'transparent'), priority: integer, uid: text, sequence: integer, dtstamp: instant, last_modified: instant,
            rrule: text, rdates: { kind: 'texts' }, exdates: { kind: 'texts' }, recurring_event_id: uuid, recurrence_id: text,
            recurrence_id_range: text, organizer: json, attendees: json, alarms: json, x_props: json, travel_duration_before_minutes: integer,
            travel_duration_after_minutes: integer, source_type: text, source_read_only: boolean,
            source_sync_status: oneOf('active', 'cancelled', 'deleted-remote'), source_calendar_name: text, source_external_id: text,
            source_remote_url: text, created_at: instant, updated_at: instant,
        },
        ...parentsWrite,
    },

    calendar_item_members: {
        key: ['calendar_item_id', 'family_member_id'],
        columns: {
            calendar_item_id: uuid, family_member_id: uuid,
        },
        ...parentsWrite,
    },

    calendar_item_tags: {
        key: ['calendar_item_id', 'tag_id'],
        columns: {
            calendar_item_id: uuid, tag_id: uuid,
        },
        ...parentsWrite,
    },

    // The server writes what was corrected. A parent says it has been seen, for all of them, and the first to say so has.
    nepali_corrections: {
        key: ['id'],
        columns: { id: uuid, confirmed_by: uuid, confirmed_at: instant },
        settle: (principal, current, sent) => ({ values: isParent(principal) && current.confirmed_at != null ? {} : sent }),
        insert: nobody,
        update(principal, _current, next) {
            if (!isParent(principal)) return 'not_allowed';
            return next.confirmed_at != null && next.confirmed_by === principal.familyMemberId ? null : 'not_yours';
        },
        delete: nobody,
    },

    // A parent leaves it to the others, for themselves alone.
    nepali_corrections_left: {
        key: ['correction_id', 'family_member_id'],
        columns: { correction_id: uuid, family_member_id: uuid, left_at: instant },
        insert(principal, next) {
            if (!isParent(principal)) return 'not_allowed';
            return next.family_member_id === principal.familyMemberId ? null : 'not_yours';
        },
        update: nobody,
        delete: nobody,
    },

    history_events: {
        key: ['id'],
        columns: {
            id: uuid, occurred_at: instant, domain: oneOf('tasks', 'chores', 'calendar', 'finance', 'messages', 'system'), action_type: text,
            summary: text, source: text, actor_id: uuid, chore_id: uuid, task_series_id: uuid, task_id: uuid, calendar_item_id: uuid,
            allowance_transaction_id: uuid, message_thread_id: uuid, message_id: uuid, scheduled_for: day, restore_timing: text, metadata: json,
        },
        insert(principal, next) {
            if (isParent(principal)) return null;
            const self = kidSelf(principal);
            // The shared session records checking off, and says who did it. Nothing else happens on it.
            if (self === null) return next.actor_id != null && CHECKING_OFF.includes(String(next.action_type)) ? null : 'not_allowed';
            return next.actor_id === self ? null : 'not_yours';
        },
        update: nobody,
        delete: nobody,
    },

    history_event_members: {
        key: ['history_event_id', 'family_member_id'],
        columns: { history_event_id: uuid, family_member_id: uuid },
        insert: anyone,
        update: nobody,
        delete: nobody,
    },

    // A refusal is written by the server. A person can only say they have seen theirs.
    write_refusals: {
        key: ['id'],
        columns: { id: uuid, dismissed_at: instant },
        insert: nobody,
        update(principal, current, _next, changed) {
            if (!only(changed, ['dismissed_at'])) return 'column_not_allowed';
            if (isParent(principal)) return null;
            const self = kidSelf(principal);
            if (self === null) return 'not_allowed';
            return current.family_member_id === self ? null : 'not_yours';
        },
        delete: nobody,
    },
} satisfies Record<string, TablePolicy>;

export type WritableTable = keyof typeof POLICY;

export const isWritableTable = (table: string): table is WritableTable => Object.prototype.hasOwnProperty.call(POLICY, table);

export const policyFor = (table: WritableTable): TablePolicy => POLICY[table];
