import { readAcpConfiguredBackendV1FromMetadata } from '@happier-dev/protocol';

/**
 * The name of the custom agent a session started on, which selects its brand mark; null for built-in
 * agents. List rows carry the name directly; a full session still has it in its metadata.
 */
export function readSessionCustomAgentName(metadata: unknown): string | null {
    if (metadata && typeof metadata === 'object' && 'customAgentName' in metadata && typeof metadata.customAgentName === 'string') {
        return metadata.customAgentName;
    }
    return readAcpConfiguredBackendV1FromMetadata(metadata)?.title ?? null;
}
