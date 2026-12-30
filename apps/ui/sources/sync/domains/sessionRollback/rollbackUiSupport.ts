import { readMessageDisplayText } from '@/sync/domains/messages/messageDisplayText';
import type { Message } from '@/sync/domains/messages/messageTypes';
import type { Session } from '@/sync/domains/state/storageTypes';
import { evaluateAgentSessionCapabilitySupport, inferAgentIdFromSessionMetadata, resolvePersistedCodexRuntimeIdentity } from '@happier-dev/agents';
import {
    readSessionRollbackRangesV1FromMetadata,
    type SessionRollbackTarget,
} from '@happier-dev/protocol';

export type TranscriptRollbackAction = Readonly<{
    target: SessionRollbackTarget;
    restoredDraftText: string | null;
}>;

export type SessionRollbackRangeV1 = Readonly<{
    startSeqInclusive: number;
    endSeqInclusive: number;
}>;

const EMPTY_SESSION_ROLLBACK_RANGES: readonly SessionRollbackRangeV1[] = Object.freeze([]);
const EMPTY_TRANSCRIPT_ROLLBACK_ACTIONS: Readonly<Record<string, TranscriptRollbackAction>> = Object.freeze({});

function readFiniteSeq(value: unknown): number | null {
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    return Math.trunc(value);
}

/** Whether messages of this chat can be taken back. A stopped chat can too: its agent is started again afterwards. */
export function canRollbackConversation(params: Readonly<{
    session: Session | null | undefined;
}>): boolean {
    const session = params.session ?? null;
    // Only the owner's computer holds the agent's conversation, and a mirrored one belongs to the agent.
    if (!session || session.accessLevel || session.metadata?.directSessionV1) return false;
    const agentId = inferAgentIdFromSessionMetadata(session.metadata);
    // An old Codex chat that does not say how it was run has no conversation the service can shorten.
    if (agentId === 'codex' && resolvePersistedCodexRuntimeIdentity(session.metadata)?.backendMode !== 'appServer') return false;
    return evaluateAgentSessionCapabilitySupport({
        agentId,
        capability: 'sessionRollback.conversation',
        metadata: session.metadata,
    }) === 'supported';
}

export function readSessionRollbackRangesV1(metadata: Record<string, unknown> | null | undefined): readonly SessionRollbackRangeV1[] {
    const parsed = readSessionRollbackRangesV1FromMetadata(metadata);
    const raw = parsed?.ranges ?? [];
    if (raw.length === 0) return EMPTY_SESSION_ROLLBACK_RANGES;
    const ranges: SessionRollbackRangeV1[] = [];
    for (const entry of raw) {
        if (!entry || typeof entry !== 'object') continue;
        const startSeqInclusive = readFiniteSeq((entry as { startSeqInclusive?: unknown }).startSeqInclusive);
        const endSeqInclusive = readFiniteSeq((entry as { endSeqInclusive?: unknown }).endSeqInclusive);
        if (startSeqInclusive == null || endSeqInclusive == null) continue;
        if (endSeqInclusive < startSeqInclusive) continue;
        ranges.push({ startSeqInclusive, endSeqInclusive });
    }
    return ranges.length > 0 ? ranges : EMPTY_SESSION_ROLLBACK_RANGES;
}

export function isMessageRolledBack(params: Readonly<{
    message: Message | null | undefined;
    rollbackRanges: readonly SessionRollbackRangeV1[];
}>): boolean {
    const seq = readFiniteSeq((params.message as { seq?: unknown } | null | undefined)?.seq);
    if (seq == null) return false;
    return params.rollbackRanges.some((range) => seq >= range.startSeqInclusive && seq <= range.endSeqInclusive);
}

export function resolveTranscriptRollbackActions(params: Readonly<{
    session: Session | null | undefined;
    messageIdsOldestFirst: readonly string[];
    messagesById: Readonly<Record<string, Message>>;
    rollbackRanges: readonly SessionRollbackRangeV1[];
    /** Messages a fork shows from the chat it came from. They can only be edited there. */
    isInheritedMessage?: (messageId: string) => boolean;
}>): Readonly<Record<string, TranscriptRollbackAction>> {
    if (!canRollbackConversation({ session: params.session })) return EMPTY_TRANSCRIPT_ROLLBACK_ACTIONS;
    const actions: Record<string, TranscriptRollbackAction> = {};
    for (const messageId of params.messageIdsOldestFirst) {
        const message = params.messagesById[messageId];
        if (!message || message.kind !== 'user-text' || params.isInheritedMessage?.(messageId)) continue;
        if (isMessageRolledBack({ message, rollbackRanges: params.rollbackRanges })) continue;
        const seq = readFiniteSeq(message.seq);
        if (seq == null || seq < 1) continue;
        actions[messageId] = {
            target: { type: 'before_user_message', userMessageSeq: seq },
            restoredDraftText: readMessageDisplayText(message),
        };
    }
    return Object.keys(actions).length > 0 ? actions : EMPTY_TRANSCRIPT_ROLLBACK_ACTIONS;
}
