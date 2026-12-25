import { createMMKV } from 'react-native-mmkv';
import { Journal } from '../../../packages/data/src/session/journal';

// This phone's journal of changes InstantDB has not confirmed, as lib/device-journal.ts is a browser's. Both apps read
// it, so nothing here may depend on InstantDB (instant-db.js is what writes to it).

let opened = null;
const storage = () => {
  opened ??= createMMKV({ id: 'family-organizer.journal' });
  return opened;
};

export const deviceJournal = new Journal({
  entries: () => storage().getAllKeys().map((key) => [key, storage().getString(key) ?? '']),
  set: (key, value) => storage().set(key, value),
  remove: (key) => void storage().remove(key),
});

let person = null;
/** Who a change made from now on is written down as made by. */
export function setJournalPerson(familyMemberId) {
  person = familyMemberId;
}
export const journalPerson = () => person;
