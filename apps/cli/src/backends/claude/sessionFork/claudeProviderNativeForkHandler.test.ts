import { chmod, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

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
  afterEach(async () => { await rm(root, { recursive: true, force: true }); });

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
    expect(await fork({ claudeSessionId: PARENT_ID }, { forkPoint: { type: 'seq', upToSeqInclusive: 2 } })).toBeNull();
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
