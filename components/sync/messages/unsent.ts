import type { UnsentMessage } from '@/lib/data';
import type { PickedFile } from './outbox';

// Messages someone has not been able to send, with their files, for when the page is closed on them. They are beside the
// person's database and not in it: that one holds only what the server has.

const STORE = 'unsent';

/** By its bytes: Safari does not keep a file as it is in a private window. */
type KeptFile = Pick<PickedFile, 'id' | 'sound'> & { name: string; type: string; bytes: ArrayBuffer };
type Kept = Omit<UnsentMessage<PickedFile>, 'files'> & { memberId: string; files: KeptFile[] };

function fromKept({ id, name, type, bytes, sound }: KeptFile): PickedFile {
    const file = new File([bytes], name, { type });
    return { id, file, url: URL.createObjectURL(file), sound };
}

function openStore(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const opening = indexedDB.open('family-organizer-messages', 1);
        opening.onupgradeneeded = () => opening.result.createObjectStore(STORE, { keyPath: 'id' }).createIndex('memberId', 'memberId');
        opening.onsuccess = () => resolve(opening.result);
        opening.onerror = () => reject(opening.error);
    });
}

async function inStore<Result>(mode: IDBTransactionMode, ask: (store: IDBObjectStore) => IDBRequest<Result>): Promise<Result> {
    const db = await openStore();
    try {
        return await new Promise((resolve, reject) => {
            const transaction = db.transaction(STORE, mode);
            const asked = ask(transaction.objectStore(STORE));
            transaction.oncomplete = () => resolve(asked.result);
            transaction.onabort = () => reject(transaction.error);
        });
    } finally {
        db.close();
    }
}

export async function loadUnsent(memberId: string): Promise<Array<UnsentMessage<PickedFile>>> {
    try {
        const kept = await inStore<Kept[]>('readonly', (store) => store.index('memberId').getAll(memberId));
        return kept.map(({ memberId: _memberId, files, ...one }) => ({ ...one, files: files.map(fromKept) }));
    } catch {
        // A browser that keeps nothing has nothing to send.
        return [];
    }
}

export async function putUnsent(memberId: string, { files, ...one }: UnsentMessage<PickedFile>): Promise<void> {
    const bytes = await Promise.all(files.map(({ file }) => file.arrayBuffer()));
    const kept: Kept = { ...one, memberId, files: files.map(({ id, file: { name, type }, sound }, index) => ({ id, name, type, bytes: bytes[index]!, sound })) };
    await inStore('readwrite', (store) => store.put(kept));
}

export async function dropUnsent(_memberId: string, id: string): Promise<void> {
    await inStore('readwrite', (store) => store.delete(id));
}
