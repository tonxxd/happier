import { chmod, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import axios from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProviderNativeForkParams } from '@/backends/forking/providerNativeForkHandler';

import { claudeProviderNativeForkHandler } from './claudeProviderNativeForkHandler';

// Real files and Claude's real fork function: what the child would resume is the contract here.

const PARENT_ID = '11111111-1111-4111-8111-111111111111';
const PROJECT_ID = '-work-repo';
let root: string;

type Row = Record<string, unknown> & { uuid?: string; parentUuid?: string | null; message?: { role?: string; content?: unknown } };

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function row(n: number, type: 'user' | 'assistant', content: unknown, stopReason?: string): Row {
  return {
    type, uuid: uuid(n), parentUuid: n > 1 ? uuid(n - 1) : null, sessionId: PARENT_ID, isSidechain: false,
    cwd: '/work/repo', timestamp: `2026-01-01T00:00:${String(n).padStart(2, '0')}.000Z`,
    message: type === 'user'
      ? { role: 'user', content }
      : { role: 'assistant', content: [{ type: 'text', text: content }], ...(stopReason ? { stop_reason: stopReason } : {}) },
  };
}
const TWO_TURNS: Row[] = [
  row(1, 'user', 'Remember ORCHID-42'), row(2, 'assistant', 'Remembered', 'end_turn'),
  row(3, 'user', 'What did I ask you to remember?'), row(4, 'assistant', 'ORCHID-42', 'end_turn'),
];
const RUNNING_TURN: Row[] = [
  row(5, 'user', 'Now list the files'),
  { ...row(6, 'assistant', 'Looking', 'tool_use') },
];

async function writeParent(configDir: string, rows: readonly Row[]): Promise<string> {
  const path = join(configDir, 'projects', PROJECT_ID, `${PARENT_ID}.jsonl`);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, rows.map((value) => `${JSON.stringify(value)}\n`).join(''));
  return path;
}
async function readRows(path: string): Promise<Row[]> {
  return (await readFile(path, 'utf8')).trim().split('\n').map((line) => JSON.parse(line) as Row);
}
const conversation = (rows: readonly Row[]) => rows
  .filter((value) => value.type === 'user' || value.type === 'assistant')
  .map((value) => ({ type: value.type, message: value.message }));

type HappierRow = Readonly<{ seq: number; localId?: string; content: unknown }>;
const typed = (seq: number, text: string): HappierRow => ({ seq, content: { role: 'user', content: { type: 'text', text } } });
/** A row Happier copied from Claude's transcript, under Claude's own identity. */
const copied = (seq: number, n: number, type: 'user' | 'assistant'): HappierRow => ({
  seq, localId: `claude-jsonl:main:${type}:${uuid(n)}`,
  content: { role: 'agent', content: { type: 'output', data: { type, uuid: uuid(n), message: { role: type, content: [] } } } },
});
/** The text of a reply as it was streamed, stored just before Claude's own row for it. */
const streamed = (seq: number, text: string): HappierRow => ({
  seq, localId: `stream-${seq}`, content: { role: 'agent', content: { type: 'acp', provider: 'claude', data: { type: 'message', message: text } } },
});
// What Happier stores for TWO_TURNS.
const TWO_TURNS_IN_HAPPIER: HappierRow[] = [
  copied(1, 1, 'user'), typed(2, 'Remember ORCHID-42'), streamed(3, 'Remembered'), copied(4, 2, 'assistant'),
  copied(5, 3, 'user'), typed(6, 'What did I ask you to remember?'), streamed(7, 'ORCHID-42'), copied(8, 4, 'assistant'),
];

function serveHappierRows(rows: readonly HappierRow[]): void {
  vi.spyOn(axios, 'get').mockImplementation(async (_url, config) => {
    const { limit, beforeSeq, afterSeq } = config?.params as { limit: number; beforeSeq?: number; afterSeq?: number };
    const matching = rows.filter((value) => afterSeq !== undefined ? value.seq > afterSeq : value.seq < (beforeSeq ?? Infinity));
    const page = (afterSeq !== undefined ? matching : [...matching].reverse()).slice(0, limit);
    const hasMore = page.length < matching.length;
    return { status: 200, data: {
      messages: page.map((value) => ({ id: `row-${value.seq}`, seq: value.seq, localId: value.localId ?? null, createdAt: value.seq, content: { t: 'plain', v: value.content } })),
      hasMore,
      nextBeforeSeq: hasMore && afterSeq === undefined ? page.at(-1)!.seq : null,
      nextAfterSeq: hasMore && afterSeq !== undefined ? page.at(-1)!.seq : null,
    } };
  });
}

function fork(metadata: Record<string, unknown>, overrides: Partial<ProviderNativeForkParams> = {}) {
  return claudeProviderNativeForkHandler({
    credentials: { token: 'token', encryption: { type: 'legacy', secret: new Uint8Array([1]) } },
    agentId: 'claude',
    parentSessionId: 'happier-parent',
    parentRawSession: {},
    parentMetadata: { path: '/work/repo', machineId: 'machine-1', flavor: 'claude', ...metadata },
    directory: '/work/repo',
    forkPoint: { type: 'latest' },
    targetSeqInclusive: 8,
    resolveParentProcessEnv: async () => ({ HOME: root }),
    resolveOpenTurnStartSeq: async () => null,
    ...overrides,
  });
}

describe('claudeProviderNativeForkHandler', () => {
  beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'claude-native-fork-')); });
  afterEach(async () => { vi.restoreAllMocks(); await rm(root, { recursive: true, force: true }); });

  describe('from a message', () => {
    const forkFrom = async (seq: number, targetRole: 'user' | 'agent') => {
      const child = await fork({ claudeSessionId: PARENT_ID }, {
        parentRawSession: { encryptionMode: 'plain' }, forkPoint: { type: 'seq', upToSeqInclusive: seq }, targetSeqInclusive: seq, targetRole,
      });
      return conversation(await readRows(String(child!.metadata.claudeTranscriptPath)));
    };

    it('ends the child at the chosen reply and leaves the parent untouched', async () => {
      const parentPath = await writeParent(join(root, '.claude'), TWO_TURNS);
      const before = await readFile(parentPath, 'utf8');
      serveHappierRows(TWO_TURNS_IN_HAPPIER);

      // The streamed text of a reply has no Claude identity of its own; the row after it does.
      expect(await forkFrom(3, 'agent')).toEqual(conversation(TWO_TURNS.slice(0, 2)));
      expect(await forkFrom(4, 'agent')).toEqual(conversation(TWO_TURNS.slice(0, 2)));
      expect(await forkFrom(7, 'agent')).toEqual(conversation(TWO_TURNS));
      expect(await readFile(parentPath, 'utf8')).toBe(before);
    });

    it('ends the child before the chosen message of the user, so it can be edited and sent again', async () => {
      await writeParent(join(root, '.claude'), TWO_TURNS);
      serveHappierRows(TWO_TURNS_IN_HAPPIER);
      expect(await forkFrom(6, 'user')).toEqual(conversation(TWO_TURNS.slice(0, 2)));

      // Without the copied row for the message itself, the reply before it marks the place.
      serveHappierRows(TWO_TURNS_IN_HAPPIER.filter((value) => value.seq !== 5));
      expect(await forkFrom(6, 'user')).toEqual(conversation(TWO_TURNS.slice(0, 2)));
    });

    it('keeps the identity of every message when the copy replaces the chat, so it can go back again', async () => {
      const parentPath = await writeParent(join(root, '.claude'), TWO_TURNS);
      serveHappierRows(TWO_TURNS_IN_HAPPIER);
      const rewind = async (seq: number, metadata: Record<string, unknown>) => {
        const child = await fork(metadata, {
          parentRawSession: { encryptionMode: 'plain' }, forkPoint: { type: 'seq', upToSeqInclusive: seq }, targetSeqInclusive: seq,
          targetRole: 'user', replacesParent: true,
        });
        return { id: child!.vendorSessionId, rows: await readRows(String(child!.metadata.claudeTranscriptPath)) };
      };
      const first = await rewind(6, { claudeSessionId: PARENT_ID, claudeTranscriptPath: parentPath });
      expect(first.rows.slice(0, 2).map(({ uuid: id, parentUuid, sessionId, forkedFrom }) => ({ id, parentUuid, sessionId, forkedFrom }))).toEqual([
        { id: uuid(1), parentUuid: null, sessionId: first.id, forkedFrom: undefined },
        { id: uuid(2), parentUuid: uuid(1), sessionId: first.id, forkedFrom: undefined },
      ]);

      // The edited message was sent, and is edited again before Claude recorded or answered it.
      serveHappierRows([...TWO_TURNS_IN_HAPPIER, typed(9, 'What was it?')]);
      const second = await rewind(9, {
        claudeSessionId: first.id,
        sessionRollbackRangesV1: { v: 1, updatedAt: 1, ranges: [
          { target: { type: 'before_user_message', userMessageSeq: 6 }, startSeqInclusive: 5, endSeqInclusive: 8, rolledBackAt: 1 },
        ] },
      });
      expect(conversation(second.rows)).toEqual(conversation(TWO_TURNS.slice(0, 2)));
    });

    it('finds the place in a session that is itself a fork, whose own rows start later than its history', async () => {
      await writeParent(join(root, '.claude'), TWO_TURNS);
      serveHappierRows([typed(1, 'What did I ask you to remember?'), streamed(2, 'ORCHID-42'), copied(3, 4, 'assistant')]);
      expect(await forkFrom(1, 'user')).toEqual(conversation(TWO_TURNS.slice(0, 2)));
    });

    it('forks a real fork again, whose transcript also holds a title row with an identity', async () => {
      const parentPath = await writeParent(join(root, '.claude'), TWO_TURNS);
      const first = await fork({ claudeSessionId: PARENT_ID, claudeTranscriptPath: parentPath }, { childTitle: 'Orchid (fork 1)' });
      const childPath = String(first!.metadata.claudeTranscriptPath);
      const history = await readRows(childPath);
      const again = async (extra: readonly Row[], overrides: Partial<ProviderNativeForkParams>) => {
        await writeFile(childPath, [...history, ...extra].map((value) => `${JSON.stringify(value)}\n`).join(''));
        const child = await fork({ claudeSessionId: first!.vendorSessionId, claudeTranscriptPath: childPath }, { parentRawSession: { encryptionMode: 'plain' }, ...overrides });
        return conversation(await readRows(String(child!.metadata.claudeTranscriptPath)));
      };

      serveHappierRows([typed(1, 'Now list the files'), copied(2, 6, 'assistant')]);
      expect(await again(RUNNING_TURN, { forkPoint: { type: 'seq', upToSeqInclusive: 1 }, targetSeqInclusive: 1, targetRole: 'user' }))
        .toEqual(conversation(TWO_TURNS));
      expect(await again(RUNNING_TURN, { resolveOpenTurnStartSeq: async () => 1 })).toEqual(conversation(TWO_TURNS));
    });

    it('keeps the work done before a message that was sent while Claude was working', async () => {
      const working = [...TWO_TURNS, ...RUNNING_TURN, row(7, 'user', 'Only the tests'), row(8, 'assistant', 'Here are the tests', 'end_turn')];
      await writeParent(join(root, '.claude'), working);
      serveHappierRows([
        ...TWO_TURNS_IN_HAPPIER, copied(9, 5, 'user'), typed(10, 'Now list the files'), streamed(11, 'Looking'), copied(12, 6, 'assistant'),
        typed(13, 'Only the tests'), streamed(14, 'Here are the tests'), copied(15, 8, 'assistant'),
      ]);
      expect(await forkFrom(13, 'user')).toEqual(conversation(working.slice(0, 6)));
    });

    it('says why a message cannot be a fork point and creates nothing', async () => {
      const parentPath = await writeParent(join(root, '.claude'), TWO_TURNS);
      serveHappierRows(TWO_TURNS_IN_HAPPIER);
      await expect(forkFrom(2, 'user')).rejects.toMatchObject({ name: 'ProviderNativeForkPointUnavailableError', reason: 'nothing_before' });

      // Claude started a new conversation since, for example after /clear.
      serveHappierRows([typed(1, 'Hello'), streamed(2, 'Hi'), copied(3, 90, 'assistant')]);
      await expect(forkFrom(2, 'agent')).rejects.toMatchObject({ reason: 'not_in_history' });
      await expect(forkFrom(3, 'agent')).rejects.toMatchObject({ reason: 'not_in_history' });

      // The next Claude row holds another text, so it is not taken for this reply.
      serveHappierRows([typed(1, 'Hello'), streamed(2, 'Hi'), copied(3, 2, 'assistant')]);
      await expect(forkFrom(2, 'agent')).rejects.toMatchObject({ reason: 'not_in_history' });
      expect(await readdir(dirname(parentPath))).toEqual([basename(parentPath)]);
    });
  });

  it('creates a new Claude conversation with exactly the parent history and leaves the parent untouched', async () => {
    const parentPath = await writeParent(join(root, '.claude'), TWO_TURNS);
    const before = await readFile(parentPath, 'utf8');

    const result = await fork({ claudeSessionId: PARENT_ID, claudeTranscriptPath: parentPath }, { childTitle: 'Orchid (fork 1)' });

    const childId = result!.vendorSessionId;
    expect(childId).not.toBe(PARENT_ID);
    expect(result!.spawn).toEqual({ resume: childId, environmentVariables: {} });
    const childPath = join(dirname(parentPath), `${childId}.jsonl`);
    expect(result!.metadata).toEqual({ claudeSessionId: childId, claudeTranscriptPath: childPath });
    expect(result!.providerHint).toEqual({ providerId: 'claude', vendorSessionId: childId });

    const child = await readRows(childPath);
    // Nothing added, summarized or wrapped: the same messages under new identities.
    expect(conversation(child)).toEqual(conversation(TWO_TURNS));
    const messages = child.filter((value) => value.type === 'user' || value.type === 'assistant');
    const parentUuids = new Set(TWO_TURNS.map((value) => value.uuid));
    expect(messages.every((value) => value.sessionId === childId && !parentUuids.has(value.uuid))).toBe(true);
    expect(messages.map((value) => value.parentUuid)).toEqual([null, ...messages.slice(0, -1).map((value) => value.uuid)]);
    expect(child.find((value) => value.type === 'custom-title')).toMatchObject({ customTitle: 'Orchid (fork 1)' });
    expect(await readFile(parentPath, 'utf8')).toBe(before);
    expect((await readdir(dirname(parentPath))).sort()).toEqual([basename(childPath), basename(parentPath)].sort());
  });

  it('forks a pool-bound parent inside its connected home and lets the daemon own the child login', async () => {
    const sharedStore = join(root, 'member-home');
    const poolHome = join(root, 'pool-home');
    const parentPath = await writeParent(sharedStore, TWO_TURNS);
    await mkdir(poolHome, { recursive: true });
    await symlink(join(sharedStore, 'projects'), join(poolHome, 'projects'));

    const result = await fork({
      claudeSessionId: PARENT_ID,
      connectedServices: { v: 1, bindingsByServiceId: { 'claude-subscription': { source: 'connected', selection: 'group', groupId: 'pool' } } },
    }, { resolveParentProcessEnv: async () => ({ HOME: root, CLAUDE_CONFIG_DIR: poolHome }) });

    expect(result!.spawn).toEqual({ resume: result!.vendorSessionId });
    expect(await readdir(join(poolHome, 'projects', PROJECT_ID))).toContain(`${result!.vendorSessionId}.jsonl`);
    expect(conversation(await readRows(join(dirname(parentPath), `${result!.vendorSessionId}.jsonl`)))).toEqual(conversation(TWO_TURNS));
  });

  it('forks a linked direct session from its own store and keeps the child direct', async () => {
    const otherHome = join(root, 'other-claude-home');
    await writeParent(otherHome, TWO_TURNS);

    const result = await fork({
      directSessionV1: {
        v: 1, providerId: 'claude', machineId: 'machine-1', remoteSessionId: PARENT_ID,
        source: { kind: 'claudeConfig', configDir: otherHome, projectId: PROJECT_ID }, linkedAtMs: 1,
      },
    });

    expect(result!.spawn).toEqual({ resume: result!.vendorSessionId, environmentVariables: { CLAUDE_CONFIG_DIR: otherHome } });
    expect(result!.metadata.directSessionV1).toMatchObject({
      providerId: 'claude', machineId: 'machine-1', remoteSessionId: result!.vendorSessionId,
      source: { kind: 'claudeConfig', configDir: otherHome, projectId: PROJECT_ID },
    });
  });

  it('forks at the last completed turn while the parent is still working', async () => {
    const parentPath = await writeParent(join(root, '.claude'), [...TWO_TURNS, ...RUNNING_TURN]);
    const metadata = { claudeSessionId: PARENT_ID, claudeTranscriptPath: parentPath };

    const running = await fork(metadata, { resolveOpenTurnStartSeq: async () => 6 });
    expect(conversation(await readRows(String(running!.metadata.claudeTranscriptPath)))).toEqual(conversation(TWO_TURNS));
    // The shown parent history ends where the child's own history ends.
    expect(running!.parentCutoffSeqInclusive).toBe(5);

    // A turn that was cut short is history the parent itself resumes with.
    const stopped = await fork(metadata);
    expect(conversation(await readRows(String(stopped!.metadata.claudeTranscriptPath))))
      .toEqual(conversation([...TWO_TURNS, ...RUNNING_TURN]));
    expect(stopped!.parentCutoffSeqInclusive).toBeUndefined();
  });

  it('reports native as unavailable only when Claude has nothing to fork at this point', async () => {
    const resolveParentProcessEnv = vi.fn(async () => ({ HOME: root }));
    expect(await fork({}, { resolveParentProcessEnv })).toBeNull();
    expect(resolveParentProcessEnv).not.toHaveBeenCalled();
    expect(await fork({ claudeSessionId: PARENT_ID })).toBeNull();

    await writeParent(join(root, '.claude'), RUNNING_TURN);
    expect(await fork({ claudeSessionId: PARENT_ID })).toBeNull();
    await writeParent(join(root, '.claude'), TWO_TURNS);
    expect(await fork({ claudeSessionId: PARENT_ID })).not.toBeNull();
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('surfaces a failed native fork instead of calling it unsupported', async () => {
    const parentPath = await writeParent(join(root, '.claude'), TWO_TURNS);
    await chmod(dirname(parentPath), 0o500);
    try {
      await expect(fork({ claudeSessionId: PARENT_ID })).rejects.toMatchObject({ name: 'ProviderNativeForkFailedBeforeDispatchError' });
    } finally {
      await chmod(dirname(parentPath), 0o700);
    }
    expect(await readdir(dirname(parentPath))).toEqual([basename(parentPath)]);
  });
});
