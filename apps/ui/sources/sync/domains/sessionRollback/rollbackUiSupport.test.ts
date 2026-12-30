import { describe, expect, it } from 'vitest';

import type { Message } from '@/sync/domains/messages/messageTypes';
import type { Metadata, Session } from '@/sync/domains/state/storageTypes';

import { readSessionRollbackRangesV1, resolveTranscriptRollbackActions } from './rollbackUiSupport';

const HOST = { path: '/workspace', host: 'localhost' };
const CODEX: Metadata = { ...HOST, flavor: 'codex', codexBackendMode: 'appServer' };

function session(metadata: Metadata, overrides: Partial<Session> = {}): Session {
    return {
        id: 'session-1', seq: 4, createdAt: 1, updatedAt: 1, active: true, activeAt: 1,
        metadata, metadataVersion: 1, agentState: null, agentStateVersion: 1,
        thinking: false, thinkingAt: 0, presence: 'online',
        ...overrides,
    };
}
const message = (kind: 'user-text' | 'agent-text', id: string, seq: number | undefined, text: string, displayText?: string): Message => ({
    kind, id, localId: id, createdAt: seq ?? 0, text, ...(seq !== undefined ? { seq } : {}), ...(displayText ? { displayText } : {}),
} as Message);
const MESSAGES: Record<string, Message> = {
    u1: message('user-text', 'u1', 1, 'initial prompt'),
    a1: message('agent-text', 'a1', 2, 'partial reply'),
    u2: message('user-text', 'u2', 3, 'steer prompt'),
    a2: message('agent-text', 'a2', 4, 'final reply'),
};
const resolve = (value: Session, overrides: Partial<Parameters<typeof resolveTranscriptRollbackActions>[0]> = {}) => resolveTranscriptRollbackActions({
    session: value, messageIdsOldestFirst: Object.keys(MESSAGES), messagesById: MESSAGES, rollbackRanges: [], ...overrides,
});

describe('readSessionRollbackRangesV1', () => {
    it('reuses the empty rollback range list when no valid ranges are present', () => {
        const first = readSessionRollbackRangesV1(null);
        expect(first).toEqual([]);
        expect(readSessionRollbackRangesV1({})).toBe(first);
        expect(readSessionRollbackRangesV1({
            sessionRollbackRangesV1: {
                v: 1, updatedAt: 1, ranges: [{ target: { type: 'latest_turn' }, startSeqInclusive: 4, endSeqInclusive: 3, rolledBackAt: 1 }],
            },
        })).toBe(first);
    });
});

describe('resolveTranscriptRollbackActions', () => {
    it.each([
        ['Codex', CODEX],
        ['Claude', { ...HOST, flavor: 'claude' }],
        ['a custom agent', { ...HOST, flavor: 'acp:dsh', acpConfiguredBackendV1: { v: 1, backendId: 'dsh', title: 'DSH' } } as Metadata],
    ])('offers every own message of %s, running or not', (_name, metadata) => {
        const expected = {
            u1: { target: { type: 'before_user_message', userMessageSeq: 1 }, restoredDraftText: 'initial prompt' },
            u2: { target: { type: 'before_user_message', userMessageSeq: 3 }, restoredDraftText: 'steer prompt' },
        };
        expect(resolve(session(metadata))).toEqual(expected);
        expect(resolve(session(metadata, { active: false }))).toEqual(expected);
    });

    it('offers nothing, as one stable value, where a chat cannot go back', () => {
        const nothing = resolve(session({ ...HOST, flavor: 'opencode' }));
        expect(nothing).toEqual({});
        // Shared by someone else, only mirrored from the agent, or run in a mode that cannot do it.
        expect(resolve(session(CODEX, { accessLevel: 'edit' }))).toBe(nothing);
        expect(resolve(session({ ...HOST, flavor: 'claude', directSessionV1: { v: 1 } } as unknown as Metadata))).toBe(nothing);
        expect(resolve(session({ ...HOST, flavor: 'codex', codexSessionId: 'thread' }))).toBe(nothing);
    });

    it('leaves out messages that are gone, belong to the parent chat, or are not stored yet', () => {
        expect(Object.keys(resolve(session(CODEX), { rollbackRanges: [{ startSeqInclusive: 3, endSeqInclusive: 4 }] }))).toEqual(['u1']);
        expect(Object.keys(resolve(session(CODEX), { isInheritedMessage: (id) => id === 'u1' }))).toEqual(['u2']);
        expect(resolve(session(CODEX), {
            messageIdsOldestFirst: ['p'], messagesById: { p: message('user-text', 'p', undefined, 'sending') },
        })).toEqual({});
    });

    it('restores what the transcript showed, not the expanded transport text', () => {
        expect(resolve(session(CODEX), {
            messageIdsOldestFirst: ['u1'],
            messagesById: { u1: message('user-text', 'u1', 1, 'Fix this\n\n[attachments]\n{"v":1,"files":[]}\n[/attachments]', 'Fix this') },
        }).u1?.restoredDraftText).toBe('Fix this');
    });
});
