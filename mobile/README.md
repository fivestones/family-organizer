# Family Organizer Mobile

This is the Expo / React Native client for Family Organizer.

The Next.js server activates each device, and PowerSync keeps a copy of what each person may see on it. The pages are in `app/(family)/`, and the screens they show are in `src/powersync/`. It has Today, Chores, Tasks, the countdown, the Calendar, Messages, Finance and More. What is only on the web, and what is left to try on a real phone, is in [the roadmap](../roadmap.md#77-the-app-built-new-on-powersync).

## On iPhone and iPad

Use a native build with the pods from this checkout. After installing npm dependencies, run `pod install` in `mobile/ios` and rebuild the app. Expo Go lacks the native database modules. If the JavaScript is bundled apart from Xcode, put the bundle's `assets` folder beside `main.jsbundle` in the app, or it has no icons. Activate with the server's address and its device access key. A physical device needs an address it can reach, including the sync service at `/powersync`.

The app reads `/api/client-config` with the device token, and keeps the answer for when it starts offline. The [platform binding](src/powersync/platform.ts) opens a separate SQLite file for each server, installation, generation and person. The [shared session manager](../packages/data/src/session/manager.ts) keeps member sessions in the Keychain through Expo SecureStore.

The app checks in with the server as it opens, when it comes back to the front, and every minute ([AppNotice](src/components/AppNotice.js)). It pauses changes when the server says so, starts itself again when the data under it has been replaced, and says when it needs a new build.

To move a phone to another server, log out, and choose "Change server" on the last tab.

To check a build on two devices, use a test household with a parent, two children, a daily job and an up-for-grabs job.

1. Activate each device. Compare the family day, roster and chores. Open Log in, the last tab, to check the day boundary, time zone and units.
2. Pick a name without logging in, check off a job and press Done. The day and the person on the screen should stay as they were. Log in with and without a PIN. Remember a child on their own device, log in as a parent without remembering them, then log out from the last tab. The child's view should return.
3. Check off and undo a chore. Check the other device after each action. Check off a sibling's chore and verify both names.
4. Disconnect both devices and claim the same job on each. Quit and reopen both while offline. Check the pending counts, reconnect one at a time, and verify one accepted claim and an explanation on that chore's card on the other device, which can be dismissed. With the card scrolled away, a button at the bottom should lead to it.

## Local Development

1. From the repo root, install dependencies:

```bash
npm install
```

2. Copy the mobile env file:

```bash
cp mobile/.env.example mobile/.env
```

3. Set `EXPO_PUBLIC_API_BASE_URL` so the app can reach the Next.js server.

4. Start the web app from the repo root, with a throwaway database (needs Docker):

```bash
npm run dev:stack
```

5. Build the app and open it in the simulator:

```bash
npm run mobile:ios
```

Once it is built, `npm run mobile:start` is enough until something native changes.

## Notes

- Files, photos, messages, money and PINs go through the Next.js routes, most of them under `/api/mobile/*`, and need a connection
