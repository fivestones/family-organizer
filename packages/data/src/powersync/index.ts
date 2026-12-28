// The signed-in person's local database. The app's frame points the data layer at it when someone is signed in, before it
// mounts anything that reads.
export { setCurrentDevice as bindDevice } from './current';
export type { Device } from './device';
export { WriteRefusedError } from './mutate';
export { AppSchema, TRANSACTION_TABLE, type ClientDatabase } from './schema';
