export { getDataBackend, setDataBackend, type DataBackend } from './backend';
export type { QueryResult, ReadOptions } from './query-result';
export * from './calendar';
export * from './chores';
export * from './content';
export * from './dashboards';
export * from './family';
export * from './finance';
export * from './grades';
export * from './history';
export * from './messages';
export * from './settings';
export * from './sync';
export * from './tasks';
export { newId } from './powersync/current';
export * from './units';
export { createInstantBackend, type InstantClient } from './instant';
export { isParent, principalKey, type Principal } from './session/principal';
export * from './policy';
// The PowerSync implementation and the session manager are imported by their own paths
// (`@family-organizer/data/powersync`, `@family-organizer/data/session/manager`), so that a build still on
// InstantDB alone does not load PowerSync.
