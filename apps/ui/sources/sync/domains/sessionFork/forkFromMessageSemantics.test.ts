import { describe, expect, it } from 'vitest';

import { resolveForkFromMessageSemantics } from './forkFromMessageSemantics';

describe('resolveForkFromMessageSemantics', () => {
  it('preserves target seq for non-user messages', () => {
    const result = resolveForkFromMessageSemantics({
      message: { id: 'm1', kind: 'agent-text', localId: null, createdAt: 0, text: 'hi' } as any,
      messageSeqInclusive: 5,
      session: null,
    });
    expect(result).toEqual({ upToSeqInclusive: 5, restoredDraftText: null });
  });

  it('preserves target seq for user messages while restoring the draft (daemon decides effective cutoff)', () => {
    const result = resolveForkFromMessageSemantics({
      message: { id: 'm1', kind: 'user-text', localId: null, createdAt: 0, text: 'hello fork' } as any,
      messageSeqInclusive: 7,
      session: null,
    });
    expect(result).toEqual({ upToSeqInclusive: 7, restoredDraftText: 'hello fork' });
  });

  it('returns the first message of a session to the composer only when an earlier session holds what came before it', () => {
    const fork = (sessionIsFork: boolean) => resolveForkFromMessageSemantics({
      message: { id: 'm1', kind: 'user-text', localId: null, createdAt: 0, text: 'hello fork' } as any,
      messageSeqInclusive: 1,
      session: { metadata: { path: '/repo', host: 'h', ...(sessionIsFork ? { forkV1: { v: 1, parentSessionId: 'p', parentCutoffSeqInclusive: 3, createdAtMs: 1, strategy: 'provider_native' } } : {}) } } as any,
    }).restoredDraftText;
    expect(fork(false)).toBeNull();
    expect(fork(true)).toBe('hello fork');
  });

  it('restores what the transcript showed, not the expanded transport text', () => {
    const result = resolveForkFromMessageSemantics({
      message: {
        id: 'm1',
        kind: 'user-text',
        localId: null,
        createdAt: 0,
        text: 'Fix this\n\n[attachments]\n{"v":1,"files":[]}\n[/attachments]',
        displayText: 'Fix this',
      } as any,
      messageSeqInclusive: 7,
      session: null,
    });
    expect(result).toEqual({ upToSeqInclusive: 7, restoredDraftText: 'Fix this' });
  });

  it('restores an empty draft when the user saw nothing but the transport text was scaffolding', () => {
    const result = resolveForkFromMessageSemantics({
      message: {
        id: 'm1',
        kind: 'user-text',
        localId: null,
        createdAt: 0,
        text: '[attachments]\n{"v":1,"files":[]}\n[/attachments]',
        displayText: '',
      } as any,
      messageSeqInclusive: 7,
      session: null,
    });
    expect(result).toEqual({ upToSeqInclusive: 7, restoredDraftText: null });
  });

  it('does not restore draft for the first message (no prior context to fork)', () => {
    const result = resolveForkFromMessageSemantics({
      message: { id: 'm1', kind: 'user-text', localId: null, createdAt: 0, text: 'hello fork' } as any,
      messageSeqInclusive: 1,
      session: null,
    });
    expect(result).toEqual({ upToSeqInclusive: 1, restoredDraftText: null });
  });
});

