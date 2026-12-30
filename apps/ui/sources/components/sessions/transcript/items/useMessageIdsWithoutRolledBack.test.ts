import { describe, expect, it } from 'vitest';

import type { Message } from '@/sync/domains/messages/messageTypes';

import { filterRolledBackMessageIds, resolveRolledBackRangesBySessionId } from './useMessageIdsWithoutRolledBack';

const range = (startSeqInclusive: number, endSeqInclusive: number, rolledBackAt: number) => ({
    target: { type: 'before_user_message' as const, userMessageSeq: startSeqInclusive }, startSeqInclusive, endSeqInclusive, rolledBackAt,
});
const removed = (...ranges: ReturnType<typeof range>[]) => ({ sessionRollbackRangesV1: { v: 1, updatedAt: 1, ranges } });
const messagesById = Object.fromEntries([['p1', 1], ['p2', 2], ['c1', 1], ['c2', 2], ['sending', undefined]]
    .map(([id, seq]) => [id, { id, seq } as unknown as Message]));

describe('messages the user took back', () => {
    it('hands back the same list when nothing was taken back', () => {
        const ids = ['c1', 'c2'];
        expect(filterRolledBackMessageIds({
            messageIdsOldestFirst: ids, messagesById, sessionId: 'child', forkMetadataByMessageId: null,
            rangesBySessionId: resolveRolledBackRangesBySessionId({ sessionId: 'child', metadata: {}, readMetadata: () => null }),
        })).toBe(ids);
    });

    it('keeps each chat of a fork to its own, as they were when the fork was made', () => {
        const visible = (parentRolledBackAt: number, childRanges: ReturnType<typeof range>[] = []) => filterRolledBackMessageIds({
            messageIdsOldestFirst: ['p1', 'p2', 'c1', 'c2', 'sending'], messagesById, sessionId: 'child',
            forkMetadataByMessageId: {
                p1: { originSessionId: 'parent', isReadOnlyContext: true }, p2: { originSessionId: 'parent', isReadOnlyContext: true },
            } as never,
            rangesBySessionId: resolveRolledBackRangesBySessionId({
                sessionId: 'child',
                metadata: { forkV1: { parentSessionId: 'parent', createdAtMs: 50 }, ...removed(...childRanges) },
                readMetadata: () => removed(range(2, 2, parentRolledBackAt)),
            }),
        });
        expect(visible(10)).toEqual(['p1', 'c1', 'c2', 'sending']);
        expect(visible(90)).toEqual(['p1', 'p2', 'c1', 'c2', 'sending']);
        expect(visible(90, [range(2, 9, 99)])).toEqual(['p1', 'p2', 'c1', 'sending']);
    });
});
