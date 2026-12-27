import React, { createContext, useContext, useEffect } from 'react';
import { Alert, AppState } from 'react-native';
import { newId, useOutbox as useMessageOutbox } from '../../lib/data';
import { uploadPendingAttachments } from '../../lib/attachments';
import { useNetworkStatus } from '../../providers/NetworkStatusProvider';
import { useSession } from '../session';
import { dropUnsent, loadUnsent, putUnsent } from './unsent';

/** Whether the phone has a connection, as the frame last said, and what is done once it has one again. */
const connection = { isOnline: true, onReturn: new Set() };

/** Files as they come from `lib/attachments`, each with an `id`. */
const PHONE = {
  upload: (files) => uploadPendingAttachments(files, newId),
  show: ({ id, uri, name, type, kind, sizeBytes, width, height, durationSec, blurhash, waveformPeaks }) => ({ id, url: uri, name, type, kind, sizeBytes, width, height, durationSec, blurhash, waveformPeaks }),
  keep: { load: loadUnsent, put: putUnsent, drop: dropUnsent },
  isOffline: () => !connection.isOnline,
  onReturn: (tryNow) => {
    connection.onReturn.add(tryNow);
    const front = AppState.addEventListener('change', (state) => {
      if (state === 'active') tryNow();
    });
    return () => {
      connection.onReturn.delete(tryNow);
      front.remove();
    };
  },
};

const tell = (problem) => Alert.alert('Message not sent', `${problem?.message || 'Something went wrong.'}\n\nIt is still in the conversation, to try again or delete.`);

const OutboxContext = createContext(null);

/** Sends what whoever is logged in writes, whichever tab they go on to, and what of it has not gone since they were last here. */
export function OutboxProvider({ children }) {
  const { member } = useSession();
  const { isOnline } = useNetworkStatus();
  useEffect(() => {
    connection.isOnline = isOnline;
    if (isOnline) connection.onReturn.forEach((tryNow) => tryNow());
  }, [isOnline]);
  return <OutboxContext.Provider value={useMessageOutbox(member?.id ?? null, PHONE, tell)}>{children}</OutboxContext.Provider>;
}

/** For the pages of someone who is logged in. */
export const useOutbox = () => useContext(OutboxContext);
