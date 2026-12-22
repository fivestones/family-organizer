import { execFileSync } from 'node:child_process';
import { project } from '../../scripts/powersync/test-slot.mjs';

// Holds back what the server has written from every device, by pausing the test stack's sync service. A browser told to
// be offline keeps the WebSocket it already has, so this is how a test sees the moment between an answer and its data.

const compose = (command: 'pause' | 'unpause') => execFileSync('docker', ['compose', '-p', project, command, 'fo-powersync'], { stdio: 'pipe' });

/** Runs something while nothing the server writes reaches any device. */
export async function withSyncHeld(during: () => Promise<void>): Promise<void> {
    compose('pause');
    try {
        await during();
    } finally {
        compose('unpause');
    }
}
