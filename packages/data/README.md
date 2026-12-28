# The data layer

Every read and write the web app and the phone make goes through this package. Screens import hooks and mutations from here and nothing else; they hold no queries.

It was made for the move from InstantDB to PowerSync, specified in [docs/powersync-migration.md](../../docs/powersync-migration.md). Read that first.

## Shape

```
src/
  query-result.ts   what every read hook returns
  <area>/           settings, chores, tasks, calendar, messages, finance and the rest
    types.ts        the area's own types, designed for the relational schema
    hooks.ts        live reads, named for what a screen needs
    mutations.ts    named writes
  powersync/        the layer over a person's local database: the schema, live queries, and sending changes
  policy/           the write rules, which the device and the server share
  session/          whose database is open, and what the server tells every device
```

An area's hooks and mutations read and write the signed-in person's local database directly, through `powersync/current.ts`, with nothing in between.

## Rules

- A type here is chosen because it is right for a relational schema: ids for references, ISO strings for instants, `YYYY-MM-DD` for days, real booleans.
- A read is named for what a screen needs (`useSetting`), not for a table.
- A write is a named function (`saveSetting`), not a list of operations.
- Each platform's frame says whose database is open: `components/sync/PowerSyncApp.tsx` on the web, `mobile/src/powersync/PowerSyncHome.js` on the phone. Screens import from `lib/data.ts` and `mobile/src/lib/data.js`.
