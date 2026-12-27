// A standalone build serves its static files and public/ from beside server.js, as the Docker image arranges. This puts
// them there for the browser tests, with the migrations the server applies as it starts.

import { cpSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';

export const standalone = path.join(process.cwd(), '.next', 'standalone');

export function prepareStandalone() {
    if (!existsSync(path.join(standalone, 'server.js'))) {
        console.error('There is no production build. Run `npm run build` first.');
        process.exit(1);
    }
    for (const [from, to] of [[path.join('.next', 'static'), path.join('.next', 'static')], ['public', 'public'], ['db', 'db']]) {
        cpSync(path.join(process.cwd(), from), path.join(standalone, to), { recursive: true });
    }
    // The build copies this machine's .env, which is for the family's own data and files. A test server that was missing a
    // setting would take it from there.
    rmSync(path.join(standalone, '.env'), { force: true });
}
