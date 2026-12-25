// lib/db.ts
'use client';

import { init } from '@instantdb/react';
import { attachJournal } from '@family-organizer/data/instant/journal';
import schema from '@/instant.schema';
import { deviceJournal, journalPerson } from '@/lib/device-journal';

const APP_ID = process.env.NEXT_PUBLIC_INSTANT_APP_ID;

if (!APP_ID) {
    throw new Error('NEXT_PUBLIC_INSTANT_APP_ID is not defined');
}

const connectionConfig =
    process.env.NEXT_PUBLIC_INSTANT_API_URI && process.env.NEXT_PUBLIC_INSTANT_WEBSOCKET_URI
        ? {
              apiURI: process.env.NEXT_PUBLIC_INSTANT_API_URI,
              websocketURI: process.env.NEXT_PUBLIC_INSTANT_WEBSOCKET_URI,
          }
        : {};

const db = init({
    appId: APP_ID,
    schema, // gives us typed queries / tx
    ...connectionConfig,
});

// Every change is written down until InstantDB confirms it, and none is made while the family's data is being moved.
attachJournal(db, deviceJournal, journalPerson);

// Money-changing helpers use this explicit marker to route the real browser
// client through the authenticated server mutation boundary. Fake/test DBs
// remain able to exercise the shared transaction builders directly.
(db as any).__useServerFinanceBoundary = true;

export { db };
