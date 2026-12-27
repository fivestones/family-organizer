import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { WAITING } from '@/lib/money-asked';

/** The line under a disabled button that moves money, saying what it is waiting for. Point the button's `aria-describedby` at its id. */
export function WhyNot({ id, reason, className }: { id: string; reason: string | null; className?: string }) {
    return (
        <p id={id} role="status" data-testid="why-not" className={cn('flex min-h-5 items-center justify-center gap-1.5 text-sm text-muted-foreground sm:justify-end', className)}>
            {reason === WAITING && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
            {reason}
        </p>
    );
}
