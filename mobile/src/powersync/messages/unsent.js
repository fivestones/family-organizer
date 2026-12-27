import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';

// What someone has written and not been able to send, kept for when the app is closed on it. Every message is stored under
// its own key, with copies of its files: iOS clears out the folder a picked photo arrives in, and an update of the app
// gives it a new address.

const PREFIX = 'familyOrganizer.sync.unsent';
const keyOf = (memberId, id) => `${PREFIX}.${memberId}.${id}`;
const folderOf = (id) => new Directory(Paths.document, 'unsent-messages', id);
const endingOf = (name) => /\.[a-z0-9]{1,10}$/i.exec(name)?.[0].toLowerCase() ?? '';
const copyOf = (messageId, { id, name }) => new File(folderOf(messageId), `${id}${endingOf(name)}`);

export async function loadUnsent(memberId) {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(keyOf(memberId, '')));
    const kept = (await AsyncStorage.multiGet(keys)).map(([, value]) => JSON.parse(value));
    return kept.map((one) => ({ ...one, files: one.files.map((file) => ({ ...file, uri: copyOf(one.id, file).uri })) }));
  } catch {
    // What cannot be read is as good as gone.
    return [];
  }
}

export async function putUnsent(memberId, message) {
  if (message.files.length > 0) folderOf(message.id).create({ intermediates: true, idempotent: true });
  for (const file of message.files) {
    const copy = copyOf(message.id, file);
    if (!copy.exists) new File(file.uri).copy(copy);
  }
  await AsyncStorage.setItem(keyOf(memberId, message.id), JSON.stringify(message));
}

export async function dropUnsent(memberId, id) {
  await AsyncStorage.removeItem(keyOf(memberId, id));
  const folder = folderOf(id);
  if (folder.exists) folder.delete();
}
