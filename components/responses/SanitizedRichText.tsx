'use client';

import React, { useMemo } from 'react';
import DOMPurify from 'dompurify';

import { cn } from '@/lib/utils';

// The editor makes a link open in a tab of its own. Without `target` it would take the place of the page it is on.
const KEEP = { ADD_ATTR: ['target'] };

/** What somebody wrote in the rich text editor, with anything that could run taken out. */
export function SanitizedRichText({ html, className, style }: { html: string; className?: string; style?: React.CSSProperties }) {
    const sanitizedHtml = useMemo(() => DOMPurify.sanitize(html || '', KEEP), [html]);
    if (!sanitizedHtml) return null;

    return <div className={cn(className)} style={style} dangerouslySetInnerHTML={{ __html: sanitizedHtml }} />;
}
