import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { connectWhenReady, isNotReadyYet, migrateOnStart } from '@/lib/server/migrate-on-start';

const failure = (code: string) => Object.assign(new Error(code), { code });
const noPause = { pauseMs: 0, pause: async () => undefined };

describe('connecting to the database as the server starts', () => {
    afterEach(() => vi.unstubAllEnvs());

    it('says so when it is told of none, rather than trying whatever this machine has', async () => {
        vi.stubEnv('DATABASE_URL', '');
        await expect(migrateOnStart()).rejects.toThrow('DATABASE_URL is not set');
    });

    it('waits while Postgres is still starting, as it is when the machine has just restarted', async () => {
        const answers = [failure('57P03'), failure('ECONNREFUSED'), failure('EAI_AGAIN')];
        const connect = vi.fn(async () => {
            const next = answers.shift();
            if (next) throw next;
            return 'connected';
        });

        await expect(connectWhenReady(connect, noPause)).resolves.toBe('connected');
        expect(connect).toHaveBeenCalledTimes(4);
    });

    it('gives up after its tries, with the last answer', async () => {
        const connect = vi.fn(async () => {
            throw failure('57P03');
        });

        await expect(connectWhenReady(connect, { ...noPause, tries: 3 })).rejects.toMatchObject({ code: '57P03' });
        expect(connect).toHaveBeenCalledTimes(3);
    });

    it('does not wait out a failure that time will not mend, such as a wrong password', async () => {
        const connect = vi.fn(async () => {
            throw failure('28P01');
        });

        await expect(connectWhenReady(connect, noPause)).rejects.toMatchObject({ code: '28P01' });
        expect(connect).toHaveBeenCalledTimes(1);
        expect(isNotReadyYet(new Error('no code'))).toBe(false);
    });
});
