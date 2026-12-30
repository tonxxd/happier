import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { DEEPSEEK_HARNESS_FORK_PLUGIN_SOURCE, type DeepSeekHarnessForkCut } from './deepseekHarnessForkPlugin';

type Event = Readonly<{ seq: number; type: string; surfaceOp?: string; data?: unknown }>;
type Plugin = Readonly<{
  resolveCut: (stored: readonly Event[], cut: DeepSeekHarnessForkCut) => Readonly<{ at?: number; reason?: string }>;
  fork: (sessionData: unknown, request: unknown) => Promise<unknown>;
}>;

let dir: string;
let plugin: Plugin;

/** The order the harness stores a turn in: the prompt comes after the step it opens. */
function conversation(...turns: ReadonlyArray<string | Readonly<{ prompt: string; open?: boolean; steer?: string }>>): Event[] {
  const events: Array<Omit<Event, 'seq'>> = [{ type: 'session/start' }];
  const user = (text: string, source: unknown = { kind: 'user' }) =>
    events.push({ type: 'user/message', surfaceOp: 'append', data: { source, content: [{ type: 'text', text }] } });
  for (const turn of turns) {
    const { prompt, open, steer } = typeof turn === 'string' ? { prompt: turn, open: false, steer: undefined } : turn;
    events.push({ type: 'turn/start' }, { type: 'step/start' });
    user(prompt);
    user('context', { kind: 'runtime-context', form: 'snapshot' });
    events.push({ type: 'assistant/message' }, { type: 'step/end' });
    if (steer) {
      events.push({ type: 'step/start' });
      user(steer);
      events.push({ type: 'assistant/message' }, { type: 'step/end' });
    }
    if (!open) events.push({ type: 'turn/end' }, { type: 'session/title' });
  }
  return events.map((event, seq) => ({ ...event, seq }));
}
const promptsUpTo = (events: readonly Event[], at: number | undefined) => events.slice(0, (at ?? -1) + 1)
  .filter((event) => event.type === 'user/message' && (event.data as { source: { kind: string } }).source.kind === 'user')
  .map((event) => (event.data as { content: Array<{ text: string }> }).content[0]!.text);
const cut = (kind: 'before' | 'through', texts: readonly string[], previousText: string | null = null) => ({ kind, texts, previousText });

describe('DeepSeek Harness fork plugin', () => {
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'harness-fork-plugin-'));
    const path = join(dir, 'plugin.mjs');
    await writeFile(path, DEEPSEEK_HARNESS_FORK_PLUGIN_SOURCE);
    plugin = await import(/* @vite-ignore */ pathToFileURL(path).href) as Plugin;
  });
  afterAll(async () => { await rm(dir, { recursive: true, force: true }); });

  it('ends at the last finished turn, with what was stored after it, and leaves a running one out', () => {
    const done = conversation('one', 'two');
    expect(plugin.resolveCut(done, { kind: 'latest' })).toEqual({ at: done.length - 1 });
    const running = conversation('one', { prompt: 'two', open: true });
    expect(promptsUpTo(running, plugin.resolveCut(running, { kind: 'latest' }).at)).toEqual(['one']);
    expect(plugin.resolveCut(conversation({ prompt: 'one', open: true }), { kind: 'latest' })).toEqual({ reason: 'no_completed_turn' });
  });

  it('ends before the chosen message, or after the turn it started', () => {
    const events = conversation('SYSTEM PROMPT\n\none', 'two', 'three');
    expect(promptsUpTo(events, plugin.resolveCut(events, cut('before', ['two', 'three'])).at)).toEqual(['SYSTEM PROMPT\n\none']);
    expect(promptsUpTo(events, plugin.resolveCut(events, cut('through', ['two', 'three'])).at)).toEqual(['SYSTEM PROMPT\n\none', 'two']);
    expect(plugin.resolveCut(events, cut('before', ['one', 'two', 'three']))).toEqual({ reason: 'nothing_before' });
    expect(plugin.resolveCut(events, cut('before', ['never sent']))).toEqual({ reason: 'not_in_history' });
  });

  it('tells equal messages apart by their order, also when a later one never reached the agent', () => {
    const events = conversation('start', 'continue', 'continue', 'end');
    const before = (texts: readonly string[]) => promptsUpTo(events, plugin.resolveCut(events, cut('before', texts)).at);
    expect(before(['continue', 'continue', 'end'])).toEqual(['start']);
    expect(before(['continue', 'end'])).toEqual(['start', 'continue']);
    expect(before(['continue', 'end', 'still queued'])).toEqual(['start', 'continue']);
  });

  it('refuses to cut a prompt in two, and cuts a turn at a message that steered it', () => {
    const joined = conversation('start', 'first\nsecond');
    expect(plugin.resolveCut(joined, cut('before', ['second'], 'first'))).toEqual({ reason: 'sent_during_turn' });
    expect(promptsUpTo(joined, plugin.resolveCut(joined, cut('before', ['first', 'second'], 'start')).at)).toEqual(['start']);
    const steered = conversation({ prompt: 'start', steer: 'faster' });
    expect(promptsUpTo(steered, plugin.resolveCut(steered, cut('before', ['faster'], 'start')).at)).toEqual(['start']);
  });

  it('never counts the end that reading adds to an unfinished turn', async () => {
    const stored = conversation('one', { prompt: 'two', open: true });
    const child = { close: vi.fn(async () => {}) };
    const source = {
      persistedEventCount: stored.length,
      snapshotEvents: () => [...stored, { seq: stored.length, type: 'turn/end' }],
      fork: vi.fn(async (_id: string, _options: { at: number }) => child),
      close: vi.fn(async () => {}),
    };
    const sessionData = { open: vi.fn(async () => source) };
    await expect(plugin.fork(sessionData, { sessionId: 'parent', childSessionId: 'child', cut: { kind: 'latest' } })).resolves.toEqual({ ok: true });
    expect(sessionData.open).toHaveBeenCalledWith('parent', { mode: 'read' });
    expect(promptsUpTo(stored, source.fork.mock.calls[0]![1].at)).toEqual(['one']);
    expect(child.close).toHaveBeenCalled();
    await expect(plugin.fork(sessionData, { sessionId: 'parent', childSessionId: 'child', cut: cut('through', ['two']) }))
      .resolves.toEqual({ ok: false, reason: 'in_progress' });
  });
});
