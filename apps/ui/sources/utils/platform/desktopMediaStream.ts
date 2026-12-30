import { randomUUID } from '@/platform/randomUUID';
import { invokeTauri, invokeTauriWithBytes, listenTauriEvent } from '@/utils/platform/tauri';

/** Matches `SCHEME` in `src-tauri/src/media_stream.rs`. */
const MEDIA_SCHEME = 'happier-media';
const READ_EVENT = 'desktopMedia://read';
const READ_ID_HEADER = 'x-happier-read-id';

type ReadRequest = Readonly<{ readId: string; streamId: string; offset: number; length: number }>;
type ReadRange = (offset: number, length: number) => Promise<Uint8Array>;

const streams = new Map<string, ReadRange>();
let listening: Promise<unknown> | null = null;

async function answerRead(request: ReadRequest): Promise<void> {
    try {
        const readRange = streams.get(request.streamId);
        if (!readRange) throw new Error('Stream is closed');
        const bytes = await readRange(request.offset, request.length);
        await invokeTauriWithBytes('desktop_media_stream_respond', bytes, { [READ_ID_HEADER]: request.readId });
    } catch {
        // The player shows its own error for a read that could not be answered.
        await invokeTauri('desktop_media_stream_fail', { readId: request.readId }).catch(() => undefined);
    }
}

/** Gives the desktop app's player an address for a file that is read piece by piece from elsewhere. */
export async function openDesktopMediaStream(source: Readonly<{
    sizeBytes: number;
    mimeType: string;
    readRange: ReadRange;
}>): Promise<Readonly<{ uri: string; close: () => Promise<void> }>> {
    listening ??= listenTauriEvent<ReadRequest>(READ_EVENT, (request) => { void answerRead(request); });
    try {
        await listening;
    } catch (error) {
        listening = null;
        throw error;
    }
    const streamId = randomUUID();
    streams.set(streamId, source.readRange);
    try {
        await invokeTauri('desktop_media_stream_open', {
            streamId, sizeBytes: source.sizeBytes, mimeType: source.mimeType,
        });
        const { convertFileSrc } = await import('@tauri-apps/api/core');
        return {
            uri: convertFileSrc(streamId, MEDIA_SCHEME),
            close: async () => {
                streams.delete(streamId);
                await invokeTauri('desktop_media_stream_close', { streamId });
            },
        };
    } catch (error) {
        streams.delete(streamId);
        throw error;
    }
}
