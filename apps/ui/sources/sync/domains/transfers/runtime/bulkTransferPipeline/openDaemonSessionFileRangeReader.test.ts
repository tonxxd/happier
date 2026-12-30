import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';

import { createEncryptedTransferChunkEnvelope } from './transferChunkEncryption';

const call = vi.hoisted(() => vi.fn());
vi.mock('./sessionFileTransferRpcCaller', () => ({ createSessionFileTransferRpcCaller: () => ({ call }) }));

const { openDaemonSessionFileRangeReader } = await import('./openDaemonSessionFileRangeReader');
const { downloadDaemonSessionFileToDestination } = await import('./daemonSessionFiles');

const CHUNK = 10;
const file = Uint8Array.from({ length: 205 }, (_, index) => index);

/** Stands in for the computer's service: real encryption, chunks in any order. */
function serve(options: Readonly<{ supportsRandomAccess: boolean }>) {
    const open = new Map<string, string>();
    const requested: number[] = [];
    let opened = 0;
    let running = 0;
    let mostAtOnce = 0;
    call.mockImplementation(async ({ machineMethod, request }: { machineMethod: string; request: any }) => {
        if (machineMethod === RPC_METHODS.STAT_FILE) return { success: true, exists: true, kind: 'file', sizeBytes: file.length };
        if (machineMethod === RPC_METHODS.DAEMON_BULK_TRANSFER_DOWNLOAD_INIT) {
            const downloadId = `download-${opened += 1}`;
            open.set(downloadId, request.recipientPublicKeyBase64);
            return {
                success: true, downloadId, chunkSizeBytes: CHUNK, sizeBytes: file.length, name: 'film.mp4',
                ...(options.supportsRandomAccess ? { supportsRandomAccess: true } : {}),
            };
        }
        if (machineMethod === RPC_METHODS.DAEMON_BULK_TRANSFER_DOWNLOAD_CHUNK) {
            const recipientPublicKeyBase64 = open.get(request.downloadId);
            if (!recipientPublicKeyBase64) return { success: false, error: 'Download session not found' };
            requested.push(request.index);
            running += 1;
            mostAtOnce = Math.max(mostAtOnce, running);
            await new Promise((resolve) => setTimeout(resolve, 1));
            running -= 1;
            const start = request.index * CHUNK;
            return {
                success: true, isLast: start + CHUNK >= file.length,
                ...await createEncryptedTransferChunkEnvelope({
                    transferId: request.downloadId, sequence: request.index,
                    payload: file.slice(start, start + CHUNK), recipientPublicKeyBase64,
                }),
            };
        }
        open.delete(request.downloadId);
        return { success: true };
    });
    return { open, requested, mostAtOnce: () => mostAtOnce, opened: () => opened };
}

async function openReader() {
    const opened = await openDaemonSessionFileRangeReader({ sessionId: 's1', path: 'film.mp4' });
    if (!opened.ok) throw new Error(opened.reason);
    return opened.reader;
}

describe('openDaemonSessionFileRangeReader', () => {
    beforeEach(() => { call.mockReset(); });

    it('reads any part of a file without fetching the rest of it', async () => {
        const service = serve({ supportsRandomAccess: true });
        const reader = await openReader();

        expect(await reader.readRange(187, 6)).toEqual(file.slice(187, 193));
        expect(await reader.readRange(200, 50)).toEqual(file.slice(200));
        expect(await reader.readRange(0, 2)).toEqual(file.slice(0, 2));
        expect(await reader.readRange(5, 31)).toEqual(file.slice(5, 36));
        expect(service.requested).not.toContain(16);
        expect(new Set(service.requested).size).toBe(service.requested.length);

        await reader.close();
        expect(service.open.size).toBe(0);
        await expect(reader.readRange(0, 1)).rejects.toThrow('File is closed');
    });

    it('continues after the service closed a file that was paused for a while', async () => {
        const service = serve({ supportsRandomAccess: true });
        const reader = await openReader();
        await reader.readRange(0, 1);
        await new Promise((resolve) => setTimeout(resolve, 20));
        service.open.clear();

        expect(await reader.readRange(150, 40)).toEqual(file.slice(150, 190));
        expect(service.opened()).toBe(2);
    });

    it('reports a service that can only send files from start to end, and closes the file', async () => {
        const service = serve({ supportsRandomAccess: false });
        expect(await openDaemonSessionFileRangeReader({ sessionId: 's1', path: 'film.mp4' })).toEqual({ ok: false, reason: 'unsupported' });
        expect(service.open.size).toBe(0);
    });
});

describe('downloadDaemonSessionFileToDestination', () => {
    beforeEach(() => { call.mockReset(); });

    it.each([true, false])('writes the file in order (service reads ahead: %s)', async (supportsRandomAccess) => {
        const service = serve({ supportsRandomAccess });
        const written: number[] = [];
        const result = await downloadDaemonSessionFileToDestination({
            sessionId: 's1',
            request: { path: 'film.mp4', asZip: false },
            destination: { writeBytes: async (bytes) => { written.push(...bytes); }, close: async () => {} },
        });

        expect(result).toEqual({ ok: true, name: 'film.mp4', sizeBytes: file.length });
        expect(written).toEqual([...file]);
        expect(service.requested).toHaveLength(21);
        expect(service.mostAtOnce()).toBe(supportsRandomAccess ? 6 : 1);
        expect(service.open.size).toBe(0);
    });
});
