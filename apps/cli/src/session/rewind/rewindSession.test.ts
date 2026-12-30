import axios from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProviderNativeForkPointUnavailableError } from '@/backends/forking/providerNativeForkHandler';

// Only what leaves this process is replaced: the relay, the runner's stop and start, and the agent's own copy.
const mocks = vi.hoisted(() => ({
  fetchSession: vi.fn(), updateMetadata: vi.fn(), stop: vi.fn(), resume: vi.fn(), nativeFork: vi.fn(), brief: vi.fn(), order: [] as string[],
}));
vi.mock('@/session/transport/http/sessionsHttp', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/session/transport/http/sessionsHttp')>(), fetchSessionByIdCompat: mocks.fetchSession,
}));
vi.mock('@/session/metadata/updateSessionMetadataWithRetry', () => ({ updateSessionMetadataWithRetry: mocks.updateMetadata }));
vi.mock('@/session/services/requestSessionStop', () => ({ requestSessionStop: mocks.stop }));
vi.mock('@/session/services/requestInactiveSessionResume', () => ({ requestInactiveSessionResume: mocks.resume }));
vi.mock('@/session/fork/providerNativeForkDispatch', () => ({ dispatchProviderNativeFork: mocks.nativeFork }));
vi.mock('@/session/agentTransition/buildSessionAgentTransitionActivationBrief', () => ({
  buildSessionAgentTransitionActivationBrief: mocks.brief,
}));

const { rewindSession } = await import('./rewindSession');

let metadata: Record<string, unknown>;
let session: Record<string, unknown>;
const user = (seq: number, text: string) => ({ seq, content: { role: 'user', content: { type: 'text', text } } });
const agent = (seq: number, type: 'user' | 'assistant', content: unknown = 'text') => ({
  seq, content: { role: 'agent', content: { type: 'output', data: { type, message: { role: type, content } } } },
});
const ROWS = [
  agent(1, 'user'), user(2, 'one'), agent(3, 'assistant'),
  agent(4, 'user', [{ type: 'tool_result', tool_use_id: 't' }]), agent(5, 'user'), user(6, 'two'), agent(7, 'assistant'),
];
const CLAUDE = { path: '/work', machineId: 'm', flavor: 'claude', claudeSessionId: 'old' };
const DSH = {
  path: '/work', machineId: 'm', flavor: 'acp:dsh', acpConfiguredBackendV1: { v: 1, backendId: 'dsh', title: 'DSH' }, customAcpSessionId: 'dsh-1',
};
const rewind = (userMessageSeq = 6) => rewindSession({
  credentials: { token: 'token', encryption: { type: 'legacy', secret: new Uint8Array([1]) } }, machineId: 'm', sessionId: 's', userMessageSeq,
});
const ranges = () => (metadata.sessionRollbackRangesV1 as { ranges: unknown[] } | undefined)?.ranges ?? [];

describe('rewindSession', () => {
  beforeEach(() => {
    metadata = { ...CLAUDE };
    session = { seq: 7 };
    mocks.order.length = 0;
    mocks.fetchSession.mockImplementation(async () => ({ id: 's', encryptionMode: 'plain', ...session, metadata: JSON.stringify(metadata) }));
    mocks.updateMetadata.mockImplementation(async ({ updater }) => {
      mocks.order.push('update');
      metadata = updater(metadata);
      return { metadata };
    });
    mocks.stop.mockImplementation(async () => {
      mocks.order.push('stop');
      session = { seq: 8 };
      return { ok: true, sessionId: 's', stopped: true, stopOutcome: { status: 'already_stopped', reason: 'no_runtime_session_inactive' } };
    });
    mocks.resume.mockImplementation(async () => { mocks.order.push('resume'); return { ok: true }; });
    mocks.nativeFork.mockImplementation(async () => {
      mocks.order.push('copy');
      return { vendorSessionId: 'new', spawn: { resume: 'new' }, metadata: { claudeSessionId: 'new' } };
    });
    vi.spyOn(axios, 'get').mockImplementation(async (_url, config) => {
      const { limit, beforeSeq, afterSeq } = config?.params as { limit: number; beforeSeq?: number; afterSeq?: number };
      const rows = afterSeq !== undefined
        ? ROWS.filter((row) => row.seq > afterSeq) : ROWS.filter((row) => row.seq < (beforeSeq ?? Infinity)).reverse();
      return { status: 200, data: {
        messages: rows.slice(0, limit).map(({ seq, content }) => ({ id: `r${seq}`, seq, localId: null, createdAt: seq, content: { t: 'plain', v: content } })),
        hasMore: false, nextBeforeSeq: null, nextAfterSeq: null,
      } };
    });
  });
  afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

  it('copies first, then stops, repoints and starts the same chat', async () => {
    await expect(rewind()).resolves.toEqual({ ok: true, target: { type: 'before_user_message', userMessageSeq: 6 } });
    expect(mocks.order).toEqual(['copy', 'stop', 'update', 'resume']);
    expect(mocks.nativeFork).toHaveBeenCalledWith(expect.objectContaining({ targetRole: 'user', targetSeqInclusive: 6, replacesParent: true }));
    expect(metadata.claudeSessionId).toBe('new');
    // Claude's own copy of the message goes along, the tool result before it does not.
    expect(ranges()).toEqual([expect.objectContaining({ startSeqInclusive: 5, endSeqInclusive: 8 })]);

    // Asking again, because the answer got lost, does nothing more.
    await expect(rewind()).resolves.toMatchObject({ ok: true });
    expect(mocks.order).toHaveLength(4);
  });

  it('starts the agent empty for the first message', async () => {
    await expect(rewind(2)).resolves.toMatchObject({ ok: true });
    expect(mocks.order).toEqual(['stop', 'update', 'resume']);
    expect(metadata).not.toHaveProperty('claudeSessionId');
    expect(ranges()).toEqual([expect.objectContaining({ startSeqInclusive: 1, endSeqInclusive: 8 })]);
  });

  it('leaves the chat running when the agent cannot go back there', async () => {
    mocks.nativeFork.mockRejectedValue(new ProviderNativeForkPointUnavailableError('sent_during_turn'));
    await expect(rewind()).resolves.toMatchObject({ ok: false, errorCode: 'sent_during_turn' });
    mocks.nativeFork.mockResolvedValue(null);
    await expect(rewind()).resolves.toMatchObject({ ok: false, errorCode: 'unsupported' });
    mocks.nativeFork.mockRejectedValue(new Error('disk full'));
    await expect(rewind()).resolves.toMatchObject({ ok: false, errorMessage: 'disk full' });
    expect(mocks.order).toEqual([]);
    expect(metadata).toEqual(CLAUDE);
  });

  it('leaves the chat as it is when the agent does not stop', async () => {
    mocks.stop.mockResolvedValue({ ok: true, sessionId: 's', stopped: false, stopOutcome: { status: 'unconfirmed', reason: 'runner_exit_timeout' } });
    await expect(rewind()).resolves.toMatchObject({ ok: false, errorCode: 'stop_unconfirmed' });
    expect(metadata).toEqual(CLAUDE);
    expect(mocks.resume).not.toHaveBeenCalled();
  });

  it('tells a custom agent without its own history what was said before', async () => {
    metadata = { ...DSH };
    mocks.nativeFork.mockResolvedValue(null);
    mocks.brief.mockResolvedValue({ status: 'seeded', seedDraft: 'earlier', sourceCutoffSeqInclusive: 5 });
    await expect(rewind()).resolves.toMatchObject({ ok: true });
    expect(mocks.brief).toHaveBeenCalledWith(expect.objectContaining({ transcriptHeadSeqInclusive: 5 }));
    expect(metadata).toMatchObject({ replaySeedV1: { seedText: 'earlier', sourceSessionId: 's' } });
    expect(metadata).not.toHaveProperty('customAcpSessionId');
  });

  it('refuses what is not an own message of a normal, open chat', async () => {
    await expect(rewind(7)).resolves.toMatchObject({ ok: false, errorCode: 'invalid_target' });
    session = { seq: 7, archivedAt: 1 };
    await expect(rewind()).resolves.toMatchObject({ ok: false, errorCode: 'session_archived' });
    session = { seq: 7, pendingCount: 1 };
    await expect(rewind()).resolves.toMatchObject({ ok: false, errorCode: 'pending_messages' });
    expect(mocks.order).toEqual([]);
  });
});
