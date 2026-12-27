import { describe, expect, it } from 'vitest';
import { settingsIn } from '../../../scripts/powersync/test-slot.mjs';

describe('the settings of a test stack', () => {
    it('are all of them, with a digit in the name or not', () => {
        // One that was passed over once sent the browser tests' files to the storage in this machine's .env.
        expect(settingsIn('# Storage\nS3_ENDPOINT=http://127.0.0.1:58082\nDATABASE_URL=postgres://a:b=c@127.0.0.1/d\n\n  indented=no\n')).toEqual({
            S3_ENDPOINT: 'http://127.0.0.1:58082',
            DATABASE_URL: 'postgres://a:b=c@127.0.0.1/d',
        });
    });
});
