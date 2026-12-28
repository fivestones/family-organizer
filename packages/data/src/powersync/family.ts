import type { FamilyMember, MemberPhotoUrls } from '../family/types';
import type { ClientDatabase } from './schema';
import { asRecord, flag, fromJson, optionalFlag, toMinutes } from './sql';

type MemberRow = ClientDatabase['family_members'];

export function toFamilyMember(row: MemberRow): FamilyMember {
    return {
        id: row.id,
        name: row.name ?? '',
        role: row.role === 'parent' ? 'parent' : 'child',
        email: row.email,
        color: row.color,
        photoUrls: asRecord(fromJson(row.photo_urls)) as MemberPhotoUrls | null,
        sortOrder: row.sort_order ?? 0,
        // Every device is sent whether a PIN is set, and none is sent the PIN's hash.
        hasPin: flag(row.has_pin),
        defaultEnvelopeId: row.default_envelope_id,
        // Shown unless a parent has said not to, on a device that has yet to hear either way too.
        showOnLogin: row.show_on_login !== 0,
        lastDisplayCurrency: row.last_display_currency,
        viewShowChoreDescriptions: optionalFlag(row.view_show_chore_descriptions),
        viewShowTaskDetails: optionalFlag(row.view_show_task_details),
        messageQuietHoursEnabled: optionalFlag(row.message_quiet_hours_enabled),
        messageQuietHoursStart: toMinutes(row.message_quiet_hours_start),
        messageQuietHoursEnd: toMinutes(row.message_quiet_hours_end),
        messageDigestMode: row.message_digest_mode,
        messageDigestWindowMinutes: row.message_digest_window_minutes,
    };
}
