/** Chunks requested at once. Each waits for a round trip, so a large file is slow one at a time. */
const READ_AHEAD_CHUNKS = 6;

type ChunkRequest = Readonly<{ downloadId: string; index: number }>;

/** Serves chunks in order while the following ones are already on their way. */
export function createReadAheadChunkReader<TChunk>(params: Readonly<{
    chunkCount: number;
    readChunk: (request: ChunkRequest & Readonly<{ randomAccess: true }>) => Promise<TChunk>;
}>): (request: ChunkRequest) => Promise<TChunk> {
    const requested = new Map<number, Promise<TChunk>>();
    const request = (downloadId: string, index: number): Promise<TChunk> => {
        const existing = requested.get(index);
        if (existing) return existing;
        const chunk = params.readChunk({ downloadId, index, randomAccess: true });
        // Reported when its turn comes; until then it must not count as unhandled.
        chunk.catch(() => undefined);
        requested.set(index, chunk);
        return chunk;
    };

    return async ({ downloadId, index }) => {
        const current = request(downloadId, index);
        const end = Math.min(params.chunkCount, index + READ_AHEAD_CHUNKS);
        for (let next = index + 1; next < end; next += 1) request(downloadId, next);
        try {
            return await current;
        } finally {
            requested.delete(index);
        }
    };
}
