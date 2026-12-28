'use client';

// The web app's door to the data layer. Screens import their reads and writes from here.
// Behind it is the signed-in person's local database, which the app's frame binds (components/sync/PowerSyncApp.tsx).
export * from '@family-organizer/data';
