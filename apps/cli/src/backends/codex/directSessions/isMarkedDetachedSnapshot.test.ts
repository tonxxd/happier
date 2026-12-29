import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { isMarkedDetachedSnapshot } from './isMarkedDetachedSnapshot';

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });
const id = 'thread-native';
const metadata = { id, history_mode: 'paginated' };
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const line = (payload: unknown) => JSON.stringify({ timestamp: '2026-09-05T00:00:00.000Z', ordinal: 0, type: 'session_meta', payload }) + '\n';
const marker = (value: unknown = metadata) => JSON.stringify({ version: 1, sessionId: id, headerSha256: hash(value) });
async function fixture() {
    const root = await mkdtemp(join(tmpdir(), 'detached-marker-'));
    roots.push(root);
    const path = join(root, 'rollout.jsonl');
    await writeFile(path, line(metadata));
    return path;
}

describe('detached snapshot marker', () => {
    it('accepts only a matching marked self-contained header', async () => {
        const path = await fixture();
        expect(await isMarkedDetachedSnapshot(path, id)).toBe(false);
        await writeFile(`${path}.happier-detached.json`, marker());
        expect(await isMarkedDetachedSnapshot(path, id)).toBe(true);
        expect(await isMarkedDetachedSnapshot(path, 'other-thread')).toBe(false);
        await writeFile(path, line({ ...metadata, changed: true }));
        expect(await isMarkedDetachedSnapshot(path, id)).toBe(false);
        const inherited = { ...metadata, history_base: { thread_id: '01900000-1111-7222-8333-000000000001', end_byte_offset: 200, end_ordinal_exclusive: 2 } };
        await writeFile(path, line(inherited));
        await writeFile(`${path}.happier-detached.json`, marker(inherited));
        expect(await isMarkedDetachedSnapshot(path, id)).toBe(false);
    });
    it('rejects malformed, oversized, mismatched or unsupported markers', async () => {
        const path = await fixture();
        for (const value of ['not-json', 'x'.repeat(4097), JSON.stringify([]), JSON.stringify({ version: 2, sessionId: id, headerSha256: hash(metadata) }), JSON.stringify({ version: 1, sessionId: 'other', headerSha256: hash(metadata) }), JSON.stringify({ version: 1, sessionId: id, headerSha256: 'wrong' })]) {
            await writeFile(`${path}.happier-detached.json`, value);
            expect(await isMarkedDetachedSnapshot(path, id)).toBe(false);
        }
    });
});
