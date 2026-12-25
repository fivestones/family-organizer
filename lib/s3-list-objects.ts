import 'server-only';

import { ListObjectsV2Command, type S3Client } from '@aws-sdk/client-s3';

export interface StoredObject {
    key: string;
    lastModified?: Date;
    size: number;
}

/** Every file in the bucket, or every file under a prefix. The store answers with at most 1,000 at a time. */
export async function listAllObjects(client: S3Client, bucket: string, prefix?: string): Promise<StoredObject[]> {
    const objects: StoredObject[] = [];
    const seen = new Set<string>();
    let next: string | undefined;
    do {
        const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, ...(prefix ? { Prefix: prefix } : {}), ...(next ? { ContinuationToken: next } : {}) }));
        for (const object of page.Contents ?? []) {
            if (object.Key) objects.push({ key: object.Key, lastModified: object.LastModified, size: object.Size ?? 0 });
        }
        next = page.IsTruncated ? page.NextContinuationToken : undefined;
        if (page.IsTruncated && (!next || seen.has(next))) throw new Error(`Could not finish listing files${prefix ? ` under ${prefix}` : ''}`);
        if (next) seen.add(next);
    } while (next);
    return objects;
}
