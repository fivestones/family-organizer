import 'server-only';

import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { sql } from 'kysely';
import type { AppDatabase } from './db';
import { createInitial } from './finance';
import { hashPinServer } from './pin';

export async function firstParentStatus(db: AppDatabase) {
    const row = await db
        .selectFrom('installation')
        .select(['backend', 'writes_frozen', 'setup_closed_at'])
        .select(({ exists, selectFrom }) => [
            exists(selectFrom('family_members').select('id')).as('hasMembers'),
            exists(selectFrom('family_members').select('id').where('role', '=', 'parent')).as('hasParent'),
        ])
        .executeTakeFirstOrThrow();

    if (row.backend !== 'powersync') return 'unavailable';
    if (row.hasParent) return 'initialized';
    if (row.setup_closed_at || row.hasMembers) return 'recovery';
    return row.writes_frozen ? 'frozen' : 'open';
}

export async function createFirstParent(db: AppDatabase, input: { code: string; name: string; pin: string }) {
    return db.transaction().execute(async (trx) => {
        // Serialize submissions and code rotation. Recheck after the lock, even if the browser just checked.
        const setup = await trx
            .selectFrom('installation')
            .select(['setup_code_hash', sql<boolean>`setup_code_expires_at > clock_timestamp()`.as('valid')])
            .forUpdate()
            .executeTakeFirstOrThrow();
        const status = await firstParentStatus(trx);
        if (status !== 'open') return { status };

        const digest = createHash('sha256').update(input.code).digest();
        if (!setup.valid || !setup.setup_code_hash || !timingSafeEqual(digest, Buffer.from(setup.setup_code_hash, 'hex'))) {
            return { status: 'invalid_code' } as const;
        }

        const familyMemberId = randomUUID();
        // The insert trigger consumes the code. Failure anywhere, including the initial envelope, rolls it back.
        await trx.insertInto('family_members').values({
            id: familyMemberId,
            name: input.name,
            role: 'parent',
            sort_order: 0,
            color: '#0f766e',
            pin_hash: hashPinServer(input.pin),
        }).execute();
        await createInitial(trx, { memberId: familyMemberId, isParent: true }, new Date(), { operation: 'create-initial', familyMemberId });
        return { status: 'created', familyMemberId } as const;
    });
}
