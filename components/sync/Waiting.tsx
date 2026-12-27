import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * What takes the place of something that isn't here yet. It says so only once that has taken half a second: what is kept
 * on the device is here long before then, and a notice that comes and goes in between is only a flicker.
 */
export function Waiting({ children, className }: { children: React.ReactNode; className?: string }) {
    return (
        <div role="status" className={cn('flex h-full min-h-64 flex-col items-center justify-center gap-3 p-8 text-center text-sm text-muted-foreground', LATE, className)}>
            <Loader2 className="h-6 w-6 animate-spin" aria-hidden />
            <p>{children}</p>
        </div>
    );
}

/** Comes into sight after half a second. */
export const LATE = 'animate-in fade-in fill-mode-both delay-500 duration-300';
