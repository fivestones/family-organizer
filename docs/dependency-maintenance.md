# Dependency maintenance

Requested on 12 October 2026 after Docker's `npm ci` reported deprecated dependencies. [Scope 0 in the roadmap](../roadmap.md#scope-0--dependency-maintenance) owns the work order and completion status.

## Acceptance checks

Critical updates must leave no critical findings in a fresh whole-monorepo `npm audit --json`, including optional, mobile and development dependencies. Prefer compatible parent updates; use a narrowly scoped override only after checking the parent's API compatibility. Do not apply `npm audit fix --force` or suppress warnings to claim a fix. Preserve npm's committed lockfile and reproducible `npm ci` installs.

Run `tsc --noEmit` explicitly (the Next configuration currently skips build type errors), the existing unit/integration suites, and a production build. When overriding a transitive dependency across a major version, verify the actual caller as well as the application tests. Record versions, audit results, checks and any limits below. Commit each completed piece of work.

The remaining cleanup must keep the web app, calendar worker, attachments and mobile app functional. Docker workspace filtering needs a clean install and image build; PDF changes need a matching worker and a browser preview/highlighting check; Expo changes need its compatible React/React Native versions plus lint, typechecks and bundling. Device-only verification stays explicitly open.

## Initial findings

The current Docker dependencies stage installs every npm workspace, including mobile. React Native and Expo tooling bring older `glob`, `inflight` and `rimraf` versions. `pdfjs-dist@4.4.168`, also pinned by `react-pdf-highlighter@8.0.0-rc.0`, optionally installs `canvas@2.11.2`; its `@mapbox/node-pre-gyp` chain brings `gauge`, `are-we-there-yet`, `npmlog`, `rimraf` and `tar@6`. `react-beautiful-dnd` remains a direct dependency although current drag-and-drop imports use Pragmatic Drag and Drop.

The initial whole-monorepo npm audit flagged six package entries as critical: `next`, `fast-xml-parser`, `tar`, `shell-quote`, `vitest` and `@vitest/coverage-v8`. XML parser copies exist in the root app, AWS SDK and MinIO. Audit counts include inherited findings and do not establish that each advisory is reachable in production. High, moderate and low findings remain a separate roadmap item.

## Implementation log

### December 25, 2026 — The remaining web and server findings

The audit went from 59 package findings to **23: 0 critical, 9 high and 14 moderate**. Updated within the ranges already declared: Tiptap to 3.35.3 with ProseMirror's view, DOMPurify to 3.5.2, `fast-xml-parser` to 5.12.2, `undici`, `parse5`, `browserslist`, `cross-spawn`, Babel and others. Sharp went from 0.33.5 to 0.35.6, which leaves one copy of it where Next had brought a second, and Vitest to 4.1.12, which now runs on Vite 8; its two configuration files are `.mts` so that Vite reads them as modules.

**Removed:** `minio` and `react-beautiful-dnd`, which nothing imported. **Declared:** `esbuild`, `@floating-ui/react-dom` and `@radix-ui/react-toggle-group`, which the app or its scripts imported while relying on another package to bring them. The first update dropped `esbuild` and broke the migration scripts, which is how these were found.

**What is left, and why.**

| Finding | Comes from | Why it stays |
|---|---|---|
| `@mapbox/node-pre-gyp`, `tar` | the optional `canvas` of the PDF viewer | used only when installing; goes with the PDF work in Scope 0 |
| `postcss-selector-parser`, `@tailwindcss/typography` | Tailwind 3 | runs when the app is built, over our own class names |
| `expo`, `expo-router`, React Navigation, `query-string`, `decode-uri-component`, `image-size`, `ws`, `postcss`, `glob`, `minimatch`, `semver`, `uuid`, `xcode`, Reanimated and Worklets | the phone's tooling and packages | needs the Expo and React Native upgrade, which moves React with it |

**A picture stored turned**, as phones do, had its width and height stored the wrong way round when the browser did not send them. The size is now read as a person sees the picture. A test reads a JPEG, PNG, WebP and AVIF, and a turned JPEG, with the real Sharp.

Checked: the unit and integration suites, the type checker for the web and the phone, and a production Docker build from a clean copy. Its container answered its health check, refused a device that was not activated, let in one that was, and drew a picture with Sharp. The editor with the new Tiptap is covered by the browser suite.

### 12 October 2026 — Critical findings resolved

Updated Next.js from 16.0.6 to 16.4.0; the direct XML parser from 5.4.2 to 5.11.2; the three direct AWS S3 SDK packages from 3.940.0 to 3.1149.0; MinIO from 8.0.6 to 8.0.7; and Vitest plus V8 coverage from 4.0.18 to 4.1.11. AWS and MinIO now resolve the patched 5.11.2 XML parser as well. Next's required PostCSS dependency resolves to 8.5.23, and the TypeScript module resolution setting now explicitly uses `bundler`, as required by the updated Next build.

The PDF renderer still pins `canvas@2.11.2`. A scoped `canvas` → `@mapbox/node-pre-gyp@^2.0.3` override upgrades its installation helper rather than forcing tar 7 into a caller written for tar 6. The helper's [2.0 changelog](https://github.com/mapbox/node-pre-gyp/blob/master/CHANGELOG.md) declares Node 18+ support, tar 7, and the replacement of the obsolete logging chain. A `tar@^7.5.22` override keeps both this helper and Expo's existing tar 7 caller on the patched release. The inherited `shell-quote` resolves to 1.12.0. Remove the helper override when the PDF stack no longer depends on the old canvas package. The broad PDF and Expo migrations remain open.

The final whole-monorepo `npm audit --json` reported **0 critical, 41 high, 23 moderate and 2 low** package findings. The remaining advisories are not waived; reviewing their dependency paths and reachable code is the next Scope 0 item. Deprecated lockfile entries now consist of `glob@7`, `inflight`, `rimraf@3` and `react-beautiful-dnd`. The patched Next build also warns about React 18 support and the `middleware` convention; their migrations are now tracked in the roadmap.

Validation passed: a clean `npm ci` of the final lockfile; `tsc --noEmit`; 144 test files / 1,074 tests passing with five pre-existing skips, both locally and in the Docker builder on Node 20.20.2; and a seven-test CalDAV client run with the updated V8 coverage provider. Local Node 25 enables a native Web Storage implementation that conflicts with the DOM test environment, so the successful local command was `NODE_OPTIONS=--no-experimental-webstorage npm test -- --maxWorkers=4`. The Docker suite passed without that workaround using `npm test -- --maxWorkers=2`.

The install-helper compatibility check invoked canvas's `node-pre-gyp install --fallback-to-build --update-binary` command against a local archive fixture, verified tar extraction and `find()` binary-path resolution, and passed with helper 2.0.3 / tar 7.5.22. This checks installer API compatibility, not native canvas rendering. A production Docker build from tracked source and the final changed files passed, using a dummy public Instant app ID and no local credentials. Its container passed health, unauthorized device blocking, activation-cookie and authenticated countdown-page checks; the calendar worker sent the expected authenticated cron request to a local stub. No live backend, device, or deployment was changed.
