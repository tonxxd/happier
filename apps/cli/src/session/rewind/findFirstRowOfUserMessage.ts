import type { Credentials } from '@/persistence';
import { decryptTranscriptRows } from '@/session/replay/decryptTranscriptRows';
import { fetchEncryptedTranscriptMessagesPage } from '@/session/replay/fetchEncryptedTranscriptMessages';
import { resolveSessionEncryptionContextFromCredentials } from '@/session/transport/encryption/sessionEncryptionContext';

/** An agent's own copy of a message sits right next to it. */
const NEARBY_ROWS = 10;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/** A prompt as Claude recorded it, which is not a tool result that Claude also files under `user`. */
function isAgentCopyOfUserPrompt(content: unknown): boolean {
  const body = asRecord(content);
  const data = asRecord(body?.data);
  if (body?.type !== 'output' || data?.type !== 'user') return false;
  const blocks = asRecord(data.message)?.content;
  return typeof blocks === 'string'
    || (Array.isArray(blocks) && !blocks.some((block) => asRecord(block)?.type === 'tool_result'));
}

/**
 * Claude's own copy of a message can be stored just before the message itself. Left behind, it
 * would show up as a message once the original is gone.
 */
export async function findFirstRowOfUserMessage(params: Readonly<{
  credentials: Credentials;
  sessionId: string;
  rawSession: Readonly<{ encryptionMode?: unknown; dataEncryptionKey?: unknown }>;
  userMessageSeq: number;
}>): Promise<number> {
  const { messages } = await fetchEncryptedTranscriptMessagesPage({
    token: params.credentials.token, sessionId: params.sessionId, limit: NEARBY_ROWS, beforeSeq: params.userMessageSeq,
  });
  const rows = decryptTranscriptRows({
    ctx: resolveSessionEncryptionContextFromCredentials(params.credentials, params.rawSession), rows: messages,
  }).sort((a, b) => b.seq - a.seq);
  let first = params.userMessageSeq;
  for (const row of rows) {
    if (row.role !== 'agent' || !isAgentCopyOfUserPrompt(row.content)) break;
    first = row.seq;
  }
  return first;
}
