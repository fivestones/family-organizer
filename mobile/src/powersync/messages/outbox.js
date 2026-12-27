import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert } from 'react-native';
import { newId, useOutbox as useMessageOutbox } from '../../lib/data';
import { uploadPendingAttachments } from '../../lib/attachments';

const keyFor = (memberId) => `familyOrganizer.sync.unsentMessages.${memberId}`;

/** Files as they come from `lib/attachments`, each with an `id`. */
const FILES = {
  upload: (files) => uploadPendingAttachments(files, newId),
  show: ({ id, uri, name, type, kind, sizeBytes, width, height, durationSec, blurhash, waveformPeaks }) => ({ id, url: uri, name, type, kind, sizeBytes, width, height, durationSec, blurhash, waveformPeaks }),
  keep: {
    load: async (memberId) => {
      try {
        const kept = JSON.parse(await AsyncStorage.getItem(keyFor(memberId)));
        return Array.isArray(kept) ? kept : [];
      } catch {
        // What cannot be read is as good as gone.
        return [];
      }
    },
    save: (memberId, unsent) => {
      const kept = unsent.length > 0 ? AsyncStorage.setItem(keyFor(memberId), JSON.stringify(unsent)) : AsyncStorage.removeItem(keyFor(memberId));
      kept.catch(() => undefined);
    },
  },
};

const tell = (problem) => Alert.alert('Message not sent', `${problem?.message || 'Something went wrong.'}\n\nIt is still in the conversation, to try again.`);

/** What whoever is logged in is sending, and what of it has not gone, kept while the app is closed. */
export const useOutbox = (memberId) => useMessageOutbox(memberId, FILES, tell);
