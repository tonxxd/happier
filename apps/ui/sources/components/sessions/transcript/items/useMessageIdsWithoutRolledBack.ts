import * as React from 'react';
import { readSessionRollbackRangesV1FromMetadata, type SessionRollbackRangeV1 } from '@happier-dev/protocol';

import { storage } from '@/sync/domains/state/storage';
import type { ChatListProps } from '@/components/sessions/transcript/chatListTypes';
import type { ForkAwareMessageMetadata } from '@/components/sessions/transcript/forkContext/buildForkAwareMessageDescriptors';
import type { Message } from '@/sync/domains/messages/messageTypes';

type SessionMetadataLike = Record<string, unknown> | null | undefined;

const MAX_FORK_DEPTH = 32;

/**
 * What each chat shown in this list has taken back. A fork keeps what its parent still had when
 * the fork was made, so only the parent's earlier rewinds apply to the part it shows.
 */
export function resolveRolledBackRangesBySessionId(params: Readonly<{
    sessionId: string;
    metadata: SessionMetadataLike;
    readMetadata: (sessionId: string) => SessionMetadataLike;
}>): Readonly<Record<string, readonly SessionRollbackRangeV1[]>> {
    const out: Record<string, readonly SessionRollbackRangeV1[]> = {};
    let sessionId = params.sessionId;
    let metadata = params.metadata;
    let appliedNoLaterThan = Number.POSITIVE_INFINITY;
    for (let depth = 0; depth < MAX_FORK_DEPTH && !(sessionId in out); depth += 1) {
        out[sessionId] = (readSessionRollbackRangesV1FromMetadata(metadata)?.ranges ?? [])
            .filter((range) => range.rolledBackAt <= appliedNoLaterThan);
        const fork = metadata?.forkV1 as { parentSessionId?: unknown; createdAtMs?: unknown } | undefined;
        if (typeof fork?.parentSessionId !== 'string' || !fork.parentSessionId) break;
        appliedNoLaterThan = typeof fork.createdAtMs === 'number' ? fork.createdAtMs : Number.POSITIVE_INFINITY;
        sessionId = fork.parentSessionId;
        metadata = params.readMetadata(sessionId);
    }
    return out;
}

export function filterRolledBackMessageIds(params: Readonly<{
    messageIdsOldestFirst: string[];
    messagesById: Readonly<Record<string, Message>>;
    rangesBySessionId: Readonly<Record<string, readonly SessionRollbackRangeV1[]>>;
    sessionId: string;
    forkMetadataByMessageId: Readonly<Record<string, ForkAwareMessageMetadata>> | null;
}>): string[] {
    if (!Object.values(params.rangesBySessionId).some((ranges) => ranges.length > 0)) return params.messageIdsOldestFirst;
    return params.messageIdsOldestFirst.filter((messageId) => {
        const seq = params.messagesById[messageId]?.seq;
        if (typeof seq !== 'number') return true;
        const ranges = params.rangesBySessionId[params.forkMetadataByMessageId?.[messageId]?.originSessionId ?? params.sessionId] ?? [];
        return !ranges.some((range) => seq >= range.startSeqInclusive && seq <= range.endSeqInclusive);
    });
}

/** Messages the user took back leave the list, as they do in the agents' own apps. */
export function useMessageIdsWithoutRolledBack(params: Readonly<{
    forkMetadataByMessageId: Readonly<Record<string, ForkAwareMessageMetadata>> | null;
    messageIdsOldestFirst: string[];
    messagesById: Readonly<Record<string, Message>>;
    session: ChatListProps['session'];
}>): string[] {
    const { session } = params;
    // The transcript store changes its id list in place, so this runs on every render and only
    // hands out a new list when the visible messages really changed.
    const rangesBySessionId = resolveRolledBackRangesBySessionId({
        sessionId: session.id,
        metadata: session.metadata as SessionMetadataLike,
        readMetadata: (sessionId) => storage.getState().sessions?.[sessionId]?.metadata as SessionMetadataLike,
    });
    const next = filterRolledBackMessageIds({
        messageIdsOldestFirst: params.messageIdsOldestFirst,
        messagesById: params.messagesById,
        rangesBySessionId,
        sessionId: session.id,
        forkMetadataByMessageId: params.forkMetadataByMessageId,
    });
    const previous = React.useRef<string[]>(next);
    if (next !== params.messageIdsOldestFirst
        && previous.current.length === next.length
        && previous.current.every((id, index) => id === next[index])) {
        return previous.current;
    }
    previous.current = next;
    return next;
}
