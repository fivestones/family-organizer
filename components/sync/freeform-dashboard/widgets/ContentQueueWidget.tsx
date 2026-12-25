'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, ExternalLink, Pencil, Play } from 'lucide-react';
import { useIsParent } from '@/components/sync/session';
import { advanceContentQueue, makeContentQueueItemLive, momentDayName, useContentQueues } from '@/lib/data';
import { registerFreeformWidget } from '@/lib/freeform-dashboard/freeform-widget-registry';
import type { FreeformWidgetProps } from '@/lib/freeform-dashboard/types';
import { useWidgetScale } from '@/lib/freeform-dashboard/widget-scale';
import { AttachmentCollection } from '@/components/attachments/AttachmentCollection';
import { ContentItemForm } from '@/components/sync/content/ContentItemForm';
import { getQueuedItems, getNextSortOrder } from '@/lib/content-queue';
import { SanitizedRichText } from '@/components/responses/SanitizedRichText';

function ContentQueueWidget({ config, width, height, todayUtc }: FreeformWidgetProps) {
    const { s, sv } = useWidgetScale();
    const categorySlug = (config.categorySlug as string) || '';
    const [editingItem, setEditingItem] = useState<any>(null);
    const [itemFormOpen, setItemFormOpen] = useState(false);

    const { data } = useContentQueues();
    const isParent = useIsParent();

    const category = useMemo(
        () => data.find((candidate) => candidate.slug === categorySlug) as any | undefined,
        [data, categorySlug],
    );

    const items = useMemo(() => (category?.items ?? []) as any[], [category]);

    // Lazy auto-advance on render, which only a parent's device may write.
    useEffect(() => {
        if (isParent && category && items.length > 0) {
            void advanceContentQueue(category.id);
        }
    }, [category, isParent, items]);

    const liveItem = useMemo(
        () => items.find((i: any) => i.status === 'live') ?? null,
        [items],
    );

    const queuedItems = useMemo(() => getQueuedItems(items), [items]);

    function makeLive() {
        if (queuedItems.length === 0 || !category) return;
        void makeContentQueueItemLive(queuedItems[0].id);
    }

    if (!categorySlug) {
        return (
            <div
                className="flex h-full items-center justify-center"
                style={{ fontSize: sv(13), padding: s(16), color: 'var(--fd-ink-faint)' }}
            >
                Configure a category in widget settings
            </div>
        );
    }

    if (!category) {
        return (
            <div
                className="flex h-full items-center justify-center"
                style={{ fontSize: sv(13), padding: s(16), color: 'var(--fd-ink-faint)' }}
            >
                Category &ldquo;{categorySlug}&rdquo; not found
            </div>
        );
    }

    if (!liveItem) {
        return (
            <div className="flex h-full flex-col" style={{ padding: s(16) }}>
                <div
                    className="font-semibold uppercase tracking-wider"
                    style={{ fontSize: sv(11), marginBottom: s(8), color: 'var(--fd-ink-faint)' }}
                >
                    {category.name}
                </div>
                <div
                    className="flex flex-1 flex-col items-center justify-center gap-3"
                    style={{ fontSize: sv(13), color: 'var(--fd-ink-faint)' }}
                >
                    {queuedItems.length > 0 ? (
                        <>
                            <span>
                                {queuedItems.length} item{queuedItems.length !== 1 ? 's' : ''} queued
                            </span>
                            <button
                                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition-colors"
                                style={{ backgroundColor: 'var(--fd-accent)', color: 'var(--fd-on-accent)', fontSize: sv(12) }}
                                onClick={makeLive}
                            >
                                <Play style={{ width: sv(12), height: sv(12) }} />
                                Make Live
                            </button>
                        </>
                    ) : (
                        <span>No current content</span>
                    )}
                </div>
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
                style={{ fontSize: sv(11), marginBottom: s(8), color: 'var(--fd-ink-faint)' }}
            >
                {category.name}
            </div>

            <div
                className="flex items-start justify-between gap-2"
                style={{ marginBottom: s(8) }}
            >
                <div
                    className="font-semibold"
                    style={{ fontSize: sv(16), color: 'var(--fd-ink)' }}
                >
                    {liveItem.title}
                </div>
                <button
                    className="flex-shrink-0 rounded p-1 transition-colors hover:bg-[var(--fd-surface-muted)]"
                    style={{ color: 'var(--fd-ink-faint)' }}
                    onClick={() => {
                        setEditingItem(liveItem);
                        setItemFormOpen(true);
                    }}
                    title="Edit item"
                >
                    <Pencil style={{ width: sv(13), height: sv(13) }} />
                </button>
            </div>

            <div className="flex-1 overflow-y-auto min-h-0">
                {liveItem.richTextContent && (
                    <SanitizedRichText
                        className="prose prose-sm max-w-none [&_p]:my-0 [&_p:empty]:before:content-['\a0']"
                        style={{ fontSize: sv(13), color: 'var(--fd-ink)' }}
                        html={liveItem.richTextContent}
                    />
                )}

                {liveItem.attachments?.length > 0 && (
                    <div style={{ marginTop: s(8) }}>
                        <AttachmentCollection
                            attachments={liveItem.attachments}
                            variant="compact"
                        />
                    </div>
                )}

                {liveItem.linkUrl && (
                    <a
                        href={liveItem.linkUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center hover:underline"
                        style={{ gap: s(4), marginTop: s(8), fontSize: sv(12), color: 'var(--fd-accent)' }}
                    >
                        <ExternalLink style={{ width: sv(12), height: sv(12) }} />
                        Open link
                    </a>
                )}
            </div>

            {liveItem.liveUntil && (
                <div
                    className="pt-1"
                    style={{ fontSize: sv(10), marginTop: s(8), color: 'var(--fd-ink-faint)', borderTop: '1px solid var(--fd-line-subtle)' }}
                >
                    Until{' '}
                    {momentDayName(liveItem.liveUntil, 'short')}
                </div>
            )}

            {category && (
                <ContentItemForm
                    key={editingItem?.id ?? 'new'}
                    open={itemFormOpen}
                    onOpenChange={(open) => {
                        setItemFormOpen(open);
                        if (!open) setEditingItem(null);
                    }}
                    categoryId={category.id}
                    existingItem={editingItem}
                    nextSortOrder={getNextSortOrder(items)}
                />
            )}
        </div>
    );
}

registerFreeformWidget({
    meta: {
        type: 'content-queue',
        label: 'Content Queue',
        icon: BookOpen,
        description:
            'Displays the current live item from a rotating content queue (e.g., Hymn of the Week)',
        minWidth: 200,
        minHeight: 150,
        defaultWidth: 400,
        defaultHeight: 350,
        allowMultiple: true,
        configFields: [
            {
                key: 'categorySlug',
                label: 'Content Category',
                type: 'content-category',
                required: true,
            },
        ],
    },
    component: ContentQueueWidget,
});

export default ContentQueueWidget;
