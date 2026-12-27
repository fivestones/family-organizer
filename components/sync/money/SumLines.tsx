import React from 'react';
import type { SumLine } from '@/lib/payday/period-words';

/** A sum that reads top to bottom, each figure beside what it is, and what they come to under a line. */
export function SumLines({ lines, className, totalTestId, ...props }: { lines: SumLine[]; className?: string; totalTestId?: string; 'data-testid'?: string }) {
    return (
        <dl className={`space-y-2 text-sm ${className ?? ''}`} {...props}>
            {lines.map(({ label, notes, figure, isTotal }) => (
                <div key={label} className={`flex items-baseline justify-between gap-4 ${isTotal ? 'border-t pt-2 font-semibold' : ''}`}>
                    <dt>
                        {isTotal ? label : <span className="font-medium">{label}</span>}
                        {notes.map((note) => (
                            <span key={note} className="block text-xs font-normal text-muted-foreground">
                                {note}
                            </span>
                        ))}
                    </dt>
                    <dd className="shrink-0 text-right font-mono tabular-nums" data-testid={isTotal ? totalTestId : undefined}>
                        {figure}
                    </dd>
                </div>
            ))}
        </dl>
    );
}
