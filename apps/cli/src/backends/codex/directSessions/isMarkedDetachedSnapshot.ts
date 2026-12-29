import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { readCodexRolloutHead } from '../localControl/rolloutDiscovery';
import { readCodexRolloutHistoryLineage } from '../localControl/readCodexRolloutHistoryLineage';
import { isMatchingCodexRolloutIdentity } from '../utils/codexSessionFiles';

// A detached snapshot deliberately lacks its ancestor history. Prefer its local
// event stream only when an explicit, header-bound marker identifies it.
export async function isMarkedDetachedSnapshot(filePath: string, sessionId: string): Promise<boolean> {
    try {
        const head = await readCodexRolloutHead(filePath);
        if (!head || head.kind !== 'session-meta' || !isMatchingCodexRolloutIdentity(head.metadata.id, sessionId)) return false;
        if (readCodexRolloutHistoryLineage(head.metadata).kind !== 'self-contained') return false;
        const markerPath = `${filePath}.happier-detached.json`;
        if ((await stat(markerPath)).size > 4096) return false;
        const marker: unknown = JSON.parse(await readFile(markerPath, 'utf8'));
        if (!marker || typeof marker !== 'object' || Array.isArray(marker)) return false;
        const value = marker as Record<string, unknown>;
        const hash = createHash('sha256').update(JSON.stringify(head.metadata)).digest('hex');
        return value.version === 1 && value.sessionId === sessionId && value.headerSha256 === hash;
    } catch {
        return false;
    }
}
