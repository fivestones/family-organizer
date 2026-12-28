# Testing Guide

This repo now uses a layered test strategy:

- `Vitest` for unit, integration, contract, and DOM/component tests
- `Playwright` for end-to-end browser tests, against a real sync service

## Test layout

- `test/unit/**` : pure logic/helpers
- `test/integration/**` : route handlers, the gate (`proxy.ts`), API handlers, file-system interactions
- `test/contracts/**` : policy/permission/schema coverage checks (regression guards)
- `test/dom/**` : React component behavior tests (jsdom)
- `test/live/**` : devices through a real sync service, without a browser
- `e2e-sync/**` : real browser flows (Playwright)
- `test/FEATURE_TEST_MATRIX.md` : web feature inventory + recommended automated/manual coverage matrix

## Naming conventions

- `*.node.test.ts` / `*.node.test.tsx`
  - Runs in Node environment (default)
- `*.dom.test.ts` / `*.dom.test.tsx`
  - Add `// @vitest-environment jsdom` at the top of the file

## Scripts

- `npm test` : run Vitest suites
- `npm run test:watch` : Vitest watch mode
- `npm run test:coverage` : Vitest with coverage
- `npm run test:sync:live` : devices through a real sync service, no browser (needs Docker)
- `npm run test:sync:e2e` : the browser tests in `e2e-sync/`, in Chromium, Firefox and WebKit (needs Docker)
- `npx playwright install` : download the three browsers, once

The last two start a throwaway Postgres, sync service and file storage, and stop them afterwards. The browser tests run the production build, so run `npm run build` first when running only some of them: `node scripts/powersync/e2e-browsers.mjs chore-day.spec.ts`. Neither reads `.env`.

## Time-sensitive tests (recurrence, allowance, parent idle expiry)

- Use `test/utils/fake-clock.ts` in Vitest suites instead of open-coding `vi.useFakeTimers()` / `vi.setSystemTime()` repeatedly.
- In `e2e-sync/`, `support/family.ts` sets up a household in the database, `support/session.ts` logs someone in and out, and `support/sync-service.ts` holds the sync service still while a test looks at something.
- Prefer fake time for recurrence/rotation math, task-series scheduling, allowance periods, and shared-device parent timeout behavior.

## DOM test stability tips (jsdom)

- Mock Radix-heavy UI primitives (`Dialog`, `Select`, `Switch`, `RadioGroup`, `Checkbox`) when the test is about form logic rather than Radix internals.
- Draw a screen over a real local database, not over mocked reads. `test/utils/screen-device.ts` opens one for a test, and `test/utils/signed-in.tsx` says who is logged in. For the phone's screens, `test/utils/react-native.tsx` and `phone-session.tsx` stand in for the phone.
- For drag/drop integrations, mock Atlaskit PDnD adapters and assert the registered callbacks + payloads directly.
- For server-action-driven client components (for example `FileManager`), mock the imported action module and `fetch`/`alert` globals rather than trying to invoke real server actions from jsdom.
- For responsive components that render both desktop and mobile DOM variants simultaneously (hidden via CSS classes), use `getAllBy*` queries or scope queries carefully to avoid duplicate-node assertion failures in jsdom.

## What to test for new features

For most new features, add tests in this order:

1. Unit test for new logic/helpers
2. Integration test for server route/action behavior and auth checks
3. Contract test if the feature changes the schema, the sync rules or the write policy
4. Browser test in `e2e-sync/` only for key user-visible flows

## Security-focused additions (important in this app)

When changing auth, permissions, or file handling, add at least:

- Unauthorized request test
- Authorized request test
- One malformed-input test
- One regression test for the intended security property (for example, audit stamp required)
