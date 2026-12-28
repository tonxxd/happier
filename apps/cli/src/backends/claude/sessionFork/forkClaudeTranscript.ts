import { randomUUID } from 'node:crypto';
import { link, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { SessionStore } from '@anthropic-ai/claude-agent-sdk';

export async function readClaudeTranscriptRows(path: string): Promise<unknown[]> {
  const rows: unknown[] = [];
  for (const line of (await readFile(path, 'utf8')).split('\n')) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      // The parent may be appending its last line right now. That row is not part of a completed point.
    }
  }
  return rows;
}

/**
 * Forks a Claude conversation with Claude's own fork, which gives every copied row
 * a new identity under a new session id. No prompt is sent and no model is called.
 *
 * The SDK would otherwise look the session up through this process's environment,
 * which is the daemon's and not the parent's, so the exact files are passed in.
 */
export async function forkClaudeTranscript(params: Readonly<{
  claudeSessionId: string;
  rows: readonly unknown[];
  directory: string;
  targetProjectDir: string;
  upToMessageId?: string;
  title?: string;
}>): Promise<Readonly<{ claudeSessionId: string; transcriptPath: string }>> {
  const { forkSession } = await import('@anthropic-ai/claude-agent-sdk');
  let transcriptPath: string | null = null;
  const store: SessionStore = {
    load: async (key) => key.sessionId === params.claudeSessionId && key.subpath === undefined
      ? params.rows as Awaited<ReturnType<SessionStore['load']>>
      : null,
    append: async (key, entries) => {
      if (key.sessionId === params.claudeSessionId || key.subpath !== undefined || transcriptPath) {
        throw new Error('Claude fork tried to write outside its own new conversation');
      }
      await mkdir(params.targetProjectDir, { recursive: true, mode: 0o700 });
      const target = join(params.targetProjectDir, `${key.sessionId}.jsonl`);
      const partial = join(params.targetProjectDir, `.${key.sessionId}.${randomUUID()}.partial`);
      try {
        await writeFile(partial, entries.map((entry) => `${JSON.stringify(entry)}\n`).join(''), { flag: 'wx', mode: 0o600 });
        // Appears whole or not at all, and never replaces an existing conversation.
        await link(partial, target);
      } finally {
        await rm(partial, { force: true });
      }
      transcriptPath = target;
    },
  };
  const forked = await forkSession(params.claudeSessionId, {
    dir: params.directory,
    sessionStore: store,
    ...(params.upToMessageId ? { upToMessageId: params.upToMessageId } : {}),
    ...(params.title ? { title: params.title } : {}),
  });
  if (!transcriptPath || forked.sessionId === params.claudeSessionId) {
    throw new Error('Claude fork did not create a new conversation');
  }
  return { claudeSessionId: forked.sessionId, transcriptPath };
}
