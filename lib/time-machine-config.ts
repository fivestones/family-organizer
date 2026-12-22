/**
 * Whether the debug clock is part of this build: always outside production, and in production only on request.
 *
 * Each variable is named in full. Next writes a public variable's value into the browser's code where it finds
 * `process.env.NAME`, and nowhere else: `process.env` passed whole is empty there, and read as "not production".
 */
export function isTimeMachineEnabled(
    env: Partial<Pick<NodeJS.ProcessEnv, 'NODE_ENV' | 'NEXT_PUBLIC_ENABLE_TIME_MACHINE'>> = {
        NODE_ENV: process.env.NODE_ENV,
        NEXT_PUBLIC_ENABLE_TIME_MACHINE: process.env.NEXT_PUBLIC_ENABLE_TIME_MACHINE,
    }
): boolean {
    return env.NODE_ENV !== 'production' || env.NEXT_PUBLIC_ENABLE_TIME_MACHINE === 'true';
}
