#!/usr/bin/env node
// Run on the installation host. The plaintext goes only to the operator's terminal.
import { createHash, randomBytes } from 'node:crypto';
import pg from 'pg';

if (!process.env.DATABASE_URL) {
    console.error('Set DATABASE_URL to the PowerSync installation database.');
    process.exit(1);
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
    const code = randomBytes(16).toString('hex');
    const result = await client.query(
        `UPDATE installation
            SET setup_code_hash = $1, setup_code_expires_at = now() + interval '30 minutes'
          WHERE backend = 'powersync' AND NOT writes_frozen AND setup_closed_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM family_members)`,
        [createHash('sha256').update(code).digest('hex')]
    );
    if (result.rowCount === 1) {
        console.error('Use this code within 30 minutes on the first parent screen. Any earlier code has expired.');
        console.log(code);
    } else {
        console.error('Setup requires a new, empty PowerSync installation with writes enabled. Recover an existing household from its backup.');
        process.exitCode = 1;
    }
} finally {
    await client.end();
}
