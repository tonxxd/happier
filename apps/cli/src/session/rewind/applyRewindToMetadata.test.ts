import { describe, expect, it } from 'vitest';

import { applyRewindToMetadata } from './applyRewindToMetadata';

const apply = (metadata: Record<string, unknown>, continuation: Parameters<typeof applyRewindToMetadata>[0]['continuation']) =>
  applyRewindToMetadata({ metadata, continuation, userMessageSeq: 6, startSeqInclusive: 5, headSeqInclusive: 9, nowMs: 100 });

describe('applyRewindToMetadata', () => {
  it('points the chat at the shortened conversation and records what left it', () => {
    const earlier = { target: { type: 'before_user_message', userMessageSeq: 2 }, startSeqInclusive: 2, endSeqInclusive: 3, rolledBackAt: 1 };
    expect(apply({
      path: '/work', permissionMode: 'default', claudeSessionId: 'old', claudeLastAssistantUuid: 'gone', replaySeedV1: { v: 1 },
      sessionRollbackRangesV1: { v: 1, updatedAt: 1, ranges: [earlier] },
    }, { kind: 'native', metadata: { claudeSessionId: 'new' } })).toEqual({
      path: '/work', permissionMode: 'default', claudeSessionId: 'new',
      sessionRollbackRangesV1: { v: 1, updatedAt: 100, ranges: [
        earlier,
        { target: { type: 'before_user_message', userMessageSeq: 6 }, startSeqInclusive: 5, endSeqInclusive: 9, rolledBackAt: 100 },
      ] },
    });
  });

  it('forgets the old conversation, but not how the agent is run, when a new one starts', () => {
    const codex = apply({
      codexSessionId: 'thread', codexBackendMode: 'appServer',
      agentRuntimeDescriptorV1: { v: 1, providerId: 'codex', provider: { backendMode: 'appServer', vendorSessionId: 'thread' } },
    }, { kind: 'fresh' });
    expect(codex).toMatchObject({
      codexBackendMode: 'appServer', agentRuntimeDescriptorV1: { v: 1, providerId: 'codex', provider: { backendMode: 'appServer' } },
    });
    expect(JSON.stringify(codex)).not.toContain('thread');
    expect(codex).not.toHaveProperty('customAcpFreshStartV1');

    const custom = apply({
      acpConfiguredBackendV1: { v: 1, backendId: 'dsh', title: 'DSH' }, customAcpSessionId: 'dsh-1',
      customAcpSessionControlV1: { v: 1, sessionId: 'dsh-1', resume: true },
    }, { kind: 'fresh' });
    expect(custom).toMatchObject({ customAcpFreshStartV1: { v: 1 } });
    expect(custom).not.toHaveProperty('customAcpSessionId');
    expect(custom).not.toHaveProperty('customAcpSessionControlV1');
  });

  it('hands the earlier part of the chat to an agent that has none of it', () => {
    const seed = { v: 1 as const, seedText: 'before', sourceSessionId: 's', sourceCutoffSeqInclusive: 5, createdAtMs: 1 };
    const next = apply({ acpConfiguredBackendV1: { v: 1, backendId: 'dsh', title: 'DSH' }, customAcpSessionId: 'dsh-1' }, { kind: 'seed', seed });
    expect(next.replaySeedV1).toEqual(seed);
    expect(next).not.toHaveProperty('customAcpSessionId');
    expect(next).not.toHaveProperty('customAcpFreshStartV1');
  });
});
