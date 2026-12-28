// Runs once when the server starts, before it handles a request.
export async function register() {
    if (process.env.NEXT_RUNTIME !== 'nodejs') return;
    const { activationKeyConcern } = await import('./lib/server/activation');
    const concern = activationKeyConcern(process.env.DEVICE_ACCESS_KEY);
    if (concern) console.warn(`[config] ${concern}`);
    const { migrateOnStartOrStop } = await import('./lib/server/migrate-on-start');
    await migrateOnStartOrStop();
    const { keepNepaliCalendarRight } = await import('./lib/server/nepali-calendar');
    keepNepaliCalendarRight();
}
