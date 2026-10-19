'use client';

import React, { useEffect, useMemo } from 'react';
import { Megaphone, ExternalLink } from 'lucide-react';
import { useIsParent } from '@/components/sync/session';
import { expireAnnouncements, useAnnouncements } from '@/lib/data';
import { registerFreeformWidget } from '@/lib/freeform-dashboard/freeform-widget-registry';
import type { FreeformWidgetProps } from '@/lib/freeform-dashboard/types';
import { useWidgetScale } from '@/lib/freeform-dashboard/widget-scale';
import { AttachmentCollection } from '@/components/attachments/AttachmentCollection';
import { getActiveAnnouncements } from '@/lib/announcement-utils';

function AnnouncementsWidget({ width, height, todayUtc }: FreeformWidgetProps) {
    const { s, sv } = useWidgetScale();

    const { data } = useAnnouncements();
    const isParent = useIsParent();

    const allAnnouncements = useMemo(
        () => data as any[],
        [data],
    );

    // Lazy expiry check, which only a parent's device may write; any device leaves out one whose time is up.
    useEffect(() => {
        if (isParent && allAnnouncements.length > 0) {
            void expireAnnouncements();
        }
    }, [allAnnouncements, isParent]);

    const active = useMemo(
        () => getActiveAnnouncements(allAnnouncements).filter((announcement: any) => !announcement.expiresAt || new Date(announcement.expiresAt) > new Date()),
        [allAnnouncements],
    );

    if (active.length === 0) {
        return (
            <div
                className="flex h-full items-center justify-center"
                style={{ fontSize: sv(13), padding: s(16), color: 'var(--fd-ink-faint)' }}
            >
                No announcements
            </div>
        );
    }

    return (
        <div
            className="flex h-full flex-col overflow-hidden"
            style={{ padding: s(16) }}
        >
            <div
                className="font-semibold uppercase tracking-wider"
                style={{ fontSize: sv(11), marginBottom: s(12), color: 'var(--fd-ink-faint)' }}
            >
                Announcements
            </div>

            <div className="flex-1 overflow-y-auto min-h-0 space-y-3">
                {active.map((ann) => (
                    <div
                        key={ann.id}
                        className="rounded-lg"
                        style={{ padding: s(12), backgroundColor: 'var(--fd-amber-surface)', border: '1px solid var(--fd-amber-border)' }}
                    >
                        <div
                            className="font-medium flex items-center"
                            style={{
                                fontSize: sv(14),
                                gap: s(6),
                                marginBottom: s(4),
                                color: 'var(--fd-ink)',
                            }}
                        >
                            <Megaphone
                                className="flex-shrink-0"
                                style={{
                                    width: sv(14),
                                    height: sv(14),
                                    color: 'var(--fd-amber-text)',
                                }}
                            />
                            {ann.title}
                        </div>

                        {ann.richTextContent && (
                            <div
                                className="prose prose-sm max-w-none"
                                style={{ fontSize: sv(13), color: 'var(--fd-ink-muted)' }}
                                dangerouslySetInnerHTML={{
                                    __html: ann.richTextContent,
                                }}
                            />
                        )}

                        {ann.linkUrl && (
                            <a
                                href={ann.linkUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center hover:underline"
                                style={{
                                    gap: s(4),
                                    marginTop: s(4),
                                    fontSize: sv(11),
                                    color: 'var(--fd-accent)',
                                }}
                            >
                                <ExternalLink
                                    style={{
                                        width: sv(11),
                                        height: sv(11),
                                    }}
                                />
                                Link
                            </a>
                        )}

                        {ann.attachments?.length > 0 && (
                            <div style={{ marginTop: s(8) }}>
                                <AttachmentCollection
                                    attachments={ann.attachments}
                                    variant="compact"
                                />
                            </div>
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
}

registerFreeformWidget({
    meta: {
        type: 'announcements',
        label: 'Announcements',
        icon: Megaphone,
        description:
            'Displays active family announcements with rich text and attachments',
        minWidth: 200,
        minHeight: 120,
        defaultWidth: 400,
        defaultHeight: 300,
        allowMultiple: false,
    },
    component: AnnouncementsWidget,
});

export default AnnouncementsWidget;
