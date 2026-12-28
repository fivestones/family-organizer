# Create the first parent

Use this once on a new, empty installation. For an imported household, sign in with an existing parent profile. The first parent is a regular family member with a PIN and a default Savings envelope.

## On the server

Start the app and activate a browser with the device key. Then generate the setup code in a private terminal on that host.

```sh
docker compose exec family-organizer node scripts/powersync/first-parent-code.mjs
```

Outside Docker, run `node scripts/powersync/first-parent-code.mjs` with the app's `DATABASE_URL` set. `npm run dev:stack` prints a code by itself. The command prints a code valid for 30 minutes. Generating another invalidates the previous one. Share it privately with the first parent. Keep it out of links, screenshots and log files.

## In the browser

1. Connect to the server. Activate the device at `/activate` with the device key.
2. On **Create first parent**, enter your name, the separate setup code and a 4–6 digit PIN twice. Select **Create parent and continue**.
3. The app signs you in and opens Settings. Select **Add Family Member** for each person, then open **Chores** to assign work.

## If setup stops

- **Offline or writes paused.** Reconnect or wait for the server to allow changes, then retry. Setup cannot be queued offline.
- **Expired code.** Generate a new one on the same server. Keep the device key unchanged.
- **Connection lost after submitting.** Reload and look for your name. If present, sign in with your PIN. If the form returns, try the current code again.
- **Existing household without a parent.** Recover parent access from the installation's backup. Removing the last profile or clearing browser storage never resets setup. Do not clear household data to obtain a new code.
