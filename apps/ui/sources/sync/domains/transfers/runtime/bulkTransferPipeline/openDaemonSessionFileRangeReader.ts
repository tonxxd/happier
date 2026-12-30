import { RPC_METHODS } from '@happier-dev/protocol/rpc';

import { rebaseTransferRequestPathToMachineTarget } from '@/sync/runtime/sessionMachineRpcFallback';

import {
    resolveSessionFileSizeBytes,
    type SessionFileDownloadChunkResponse,
    type SessionFileDownloadInitResponse,
} from './daemonSessionFiles';
import { createSessionFileTransferRpcCaller } from './sessionFileTransferRpcCaller';
import { createTransferRecipientKeyPair, decryptEncryptedTransferChunkEnvelope } from './transferChunkEncryption';

/** Read ahead of the player so that playback does not wait for each round trip. */
const READ_AHEAD_CHUNKS = 12;
const MAX_READ_AHEAD_IN_FLIGHT = 6;
/** About 32 MB at the default chunk size: enough for short jumps back without another request. */
const MAX_CACHED_CHUNKS = 128;
const SESSION_EXPIRED_ERROR = 'Download session not found';

export type SessionFileRangeReader = Readonly<{
    sizeBytes: number;
    readRange: (offset: number, length: number) => Promise<Uint8Array>;
    close: () => Promise<void>;
}>;

export type OpenSessionFileRangeReaderResult =
    | Readonly<{ ok: true; reader: SessionFileRangeReader }>
    | Readonly<{ ok: false; reason: 'unsupported' }>
    | Readonly<{ ok: false; reason: 'failed'; error: string }>;

type OpenTransfer = Readonly<{
    downloadId: string;
    chunkSizeBytes: number;
    sizeBytes: number;
    supportsRandomAccess: boolean;
    recipientSecretKeySeed: Uint8Array;
}>;

/** Opens a Session file for reading at any position, so a player can start, seek and stop without the whole file. */
export async function openDaemonSessionFileRangeReader(params: Readonly<{
    sessionId: string;
    path: string;
}>): Promise<OpenSessionFileRangeReaderResult> {
    const size = await resolveSessionFileSizeBytes(
        createSessionFileTransferRpcCaller({ sessionId: params.sessionId }),
        params.path,
    );
    if (!size.ok) return { ok: false, reason: 'failed', error: size.error };
    const client = createSessionFileTransferRpcCaller({
        sessionId: params.sessionId,
        sessionRpcTransferSizeBytes: size.sizeBytes,
    });

    const openTransfer = async (): Promise<OpenTransfer> => {
        const keyPair = createTransferRecipientKeyPair();
        const init = await client.call<SessionFileDownloadInitResponse, Readonly<{
            t: 'session_file_download_v1';
            path: string;
            asZip: false;
            recipientPublicKeyBase64: string;
        }>>({
            request: {
                t: 'session_file_download_v1',
                path: params.path,
                asZip: false,
                recipientPublicKeyBase64: keyPair.recipientPublicKeyBase64,
            },
            machineMethod: RPC_METHODS.DAEMON_BULK_TRANSFER_DOWNLOAD_INIT,
            sessionMethod: RPC_METHODS.DAEMON_BULK_TRANSFER_DOWNLOAD_INIT,
            toMachineRequest: rebaseTransferRequestPathToMachineTarget,
        });
        if (init.success !== true) throw new Error(init.error);
        return {
            downloadId: init.downloadId,
            chunkSizeBytes: init.chunkSizeBytes,
            sizeBytes: init.sizeBytes,
            supportsRandomAccess: init.supportsRandomAccess === true,
            recipientSecretKeySeed: keyPair.recipientSecretKeySeed,
        };
    };
    const closeTransfer = async (transfer: OpenTransfer): Promise<void> => {
        const request = { downloadId: transfer.downloadId };
        await client.call<Readonly<{ success: true }> | Readonly<{ success: false; error: string }>, typeof request>({
            request,
            machineMethod: RPC_METHODS.DAEMON_BULK_TRANSFER_DOWNLOAD_ABORT,
            sessionMethod: RPC_METHODS.DAEMON_BULK_TRANSFER_DOWNLOAD_ABORT,
        }).catch(() => undefined);
    };

    let first: OpenTransfer;
    try {
        first = await openTransfer();
    } catch (error) {
        return { ok: false, reason: 'failed', error: error instanceof Error ? error.message : String(error) };
    }
    if (!first.supportsRandomAccess) {
        await closeTransfer(first);
        return { ok: false, reason: 'unsupported' };
    }

    const { sizeBytes, chunkSizeBytes } = first;
    const chunkCount = Math.ceil(sizeBytes / chunkSizeBytes);
    const chunks = new Map<number, Promise<Uint8Array>>();
    let transfer: Promise<OpenTransfer> = Promise.resolve(first);
    let readAheadInFlight = 0;
    let closed = false;

    const fetchChunk = async (index: number, mayReopen = true): Promise<Uint8Array> => {
        const used = transfer;
        const { downloadId, recipientSecretKeySeed } = await used;
        const request = { downloadId, index, randomAccess: true };
        const chunk = await client.call<SessionFileDownloadChunkResponse, typeof request>({
            request,
            machineMethod: RPC_METHODS.DAEMON_BULK_TRANSFER_DOWNLOAD_CHUNK,
            sessionMethod: RPC_METHODS.DAEMON_BULK_TRANSFER_DOWNLOAD_CHUNK,
        });
        if (chunk.success !== true) {
            // The service closes a file nobody read for a while, for example behind a paused video.
            if (mayReopen && !closed && chunk.error === SESSION_EXPIRED_ERROR) {
                if (transfer === used) {
                    transfer = openTransfer().then((next) => {
                        if (next.sizeBytes !== sizeBytes || next.chunkSizeBytes !== chunkSizeBytes) {
                            throw new Error('File changed while it was open');
                        }
                        return next;
                    });
                }
                return await fetchChunk(index, false);
            }
            throw new Error(chunk.error);
        }
        return await decryptEncryptedTransferChunkEnvelope({
            transferId: downloadId,
            sequence: index,
            payloadBase64: chunk.payloadBase64 ?? '',
            encryptedDataKeyEnvelopeBase64: chunk.encryptedDataKeyEnvelopeBase64 ?? '',
            recipientSecretKeySeed,
        });
    };
    const readChunk = (index: number): Promise<Uint8Array> => {
        const cached = chunks.get(index);
        if (cached) {
            chunks.delete(index);
            chunks.set(index, cached);
            return cached;
        }
        const chunk = fetchChunk(index);
        chunk.catch(() => { if (chunks.get(index) === chunk) chunks.delete(index); });
        chunks.set(index, chunk);
        for (const oldest of chunks.keys()) {
            if (chunks.size <= MAX_CACHED_CHUNKS) break;
            chunks.delete(oldest);
        }
        return chunk;
    };
    const readAhead = (from: number): void => {
        const end = Math.min(chunkCount, from + READ_AHEAD_CHUNKS);
        for (let index = from; index < end && readAheadInFlight < MAX_READ_AHEAD_IN_FLIGHT; index += 1) {
            if (chunks.has(index)) continue;
            readAheadInFlight += 1;
            void readChunk(index).catch(() => undefined).finally(() => { readAheadInFlight -= 1; });
        }
    };

    return {
        ok: true,
        reader: {
            sizeBytes,
            readRange: async (offset, length) => {
                if (closed) throw new Error('File is closed');
                const start = Math.max(0, offset);
                const end = Math.min(sizeBytes, start + length);
                if (end <= start) return new Uint8Array(0);
                const firstIndex = Math.floor(start / chunkSizeBytes);
                const lastIndex = Math.floor((end - 1) / chunkSizeBytes);
                const pending = Array.from({ length: lastIndex - firstIndex + 1 }, (_, step) => readChunk(firstIndex + step));
                readAhead(lastIndex + 1);
                const parts = await Promise.all(pending);
                const bytes = new Uint8Array(end - start);
                parts.forEach((part, step) => {
                    const partStart = (firstIndex + step) * chunkSizeBytes;
                    const from = Math.max(0, start - partStart);
                    const to = Math.min(part.byteLength, end - partStart);
                    if (partStart + part.byteLength < Math.min(end, partStart + chunkSizeBytes)) throw new Error('File ended early');
                    bytes.set(part.subarray(from, to), partStart + from - start);
                });
                return bytes;
            },
            close: async () => {
                if (closed) return;
                closed = true;
                chunks.clear();
                const open = await transfer.catch(() => null);
                if (open) await closeTransfer(open);
            },
        },
    };
}
