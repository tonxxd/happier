import { readSessionRollbackRangesV1FromMetadata } from '@happier-dev/protocol';

import {
  ProviderNativeForkPointUnavailableError,
  type ProviderNativeForkParams,
} from '@/backends/forking/providerNativeForkHandler';
import type { RawJSONLines } from '@/backends/claude/types';
import {
  fetchEncryptedTranscriptMessagesPage,
  type RawTranscriptRow,
} from '@/session/replay/fetchEncryptedTranscriptMessages';
import { decryptTranscriptRows } from '@/session/replay/decryptTranscriptRows';
import {
  resolveSessionEncryptionContextFromCredentials,
  type SessionEncryptionContext,
} from '@/session/transport/encryption/sessionEncryptionContext';

import { readClaudeTranscriptTurnSignal } from '../localControl/readClaudeTranscriptTurnSignal';
import {
  extractClaudeJsonlMessageKeyFromLocalId,
  extractClaudeJsonlMessageKeyFromSessionContent,
} from '../utils/claudeJsonlMessageKey';
import { readClaudeForkableRowUuid } from './readClaudeForkPoint';

/** Claude's own row for a message sits within a few rows of it. */
const NEARBY_ROWS = 100;

type HappierRow = Readonly<{ seq: number; fromUser: boolean; uuid: string | null; text: string | null }>;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function readHappierRows(ctx: SessionEncryptionContext, rows: readonly RawTranscriptRow[]): HappierRow[] {
  const localIds = new Map(rows.map((row) => [row.seq, typeof row.localId === 'string' ? row.localId : null]));
  return decryptTranscriptRows({ ctx, rows }).map((row) => {
    const key = extractClaudeJsonlMessageKeyFromLocalId(localIds.get(row.seq))
      ?? extractClaudeJsonlMessageKeyFromSessionContent({ role: row.role, content: row.content });
    const body = asRecord(row.content);
    const data = asRecord(body?.data);
    return {
      seq: row.seq,
      fromUser: row.role === 'user',
      uuid: key ? key.slice(key.lastIndexOf(':') + 1) : null,
      // Streamed reply text is stored in its own row, just before Claude's row for the same text.
      text: body?.type === 'acp' && data?.type === 'message' && typeof data.message === 'string' ? data.message.trim() : null,
    };
  });
}

function readAssistantText(row: unknown): string | null {
  const record = asRecord(row);
  const content = asRecord(record?.message)?.content;
  if (record?.type !== 'assistant' || !Array.isArray(content)) return null;
  return content.map((block) => asRecord(block)).filter((block) => block?.type === 'text')
    .map((block) => String(block?.text ?? '')).join('').trim();
}

const startsTurn = (row: unknown): boolean =>
  readClaudeTranscriptTurnSignal(row as RawJSONLines)?.type === 'turn_started';

/**
 * Finds the row in Claude's own transcript at which a child forked from one Happier
 * message ends: the chosen reply itself, or the last row before a message of the user,
 * which goes back into the child's composer instead.
 */
export async function resolveClaudeForkMessageId(params: Readonly<{
  fork: Pick<ProviderNativeForkParams, 'credentials' | 'parentSessionId' | 'parentRawSession' | 'targetSeqInclusive' | 'targetRole' | 'signal'> & Partial<Pick<ProviderNativeForkParams, 'parentMetadata'>>;
  /** Claude's transcript, in file order. */
  rows: readonly unknown[];
}>): Promise<string> {
  const { fork, rows } = params;
  const target = fork.targetSeqInclusive;
  const position = new Map<string, number>();
  rows.forEach((value, index) => {
    const uuid = readClaudeForkableRowUuid(value);
    if (uuid) position.set(uuid, index);
  });

  const page = async (range: Readonly<{ beforeSeq: number } | { afterSeq: number }>): Promise<HappierRow[]> => {
    const ctx = resolveSessionEncryptionContextFromCredentials(fork.credentials, fork.parentRawSession);
    const { messages } = await fetchEncryptedTranscriptMessagesPage({
      token: fork.credentials.token, sessionId: fork.parentSessionId, limit: NEARBY_ROWS, ...range,
      ...(fork.signal ? { signal: fork.signal } : {}),
    });
    return readHappierRows(ctx, messages);
  };
  const [upToTarget, after] = await Promise.all([page({ beforeSeq: target + 1 }), page({ afterSeq: target })]);
  const chosen = upToTarget.find((row) => row.seq === target);
  // Claude's transcript no longer holds what the user took back.
  const removed = readSessionRollbackRangesV1FromMetadata(fork.parentMetadata)?.ranges ?? [];
  const before = upToTarget.filter((row) => row.seq < target
    && !removed.some((range) => row.seq >= range.startSeqInclusive && row.seq <= range.endSeqInclusive)).sort((a, b) => b.seq - a.seq);
  after.sort((a, b) => a.seq - b.seq);
  /** Rows of the same stretch of conversation, which a message of the user ends. */
  const untilUserMessage = (list: readonly HappierRow[]): readonly HappierRow[] => {
    const end = list.findIndex((row) => row.fromUser);
    return end < 0 ? list : list.slice(0, end);
  };
  const locate = (row: HappierRow | undefined): number | undefined => row?.uuid ? position.get(row.uuid) : undefined;
  const nearest = (list: readonly HappierRow[]): number | undefined =>
    untilUserMessage(list).map(locate).find((index) => index !== undefined);
  const uuidAt = (index: number): string => String(asRecord(rows[index])?.uuid);

  const own = locate(chosen);
  if (fork.targetRole === 'agent') {
    if (own !== undefined) return uuidAt(own);
    const match = chosen?.text
      ? [...untilUserMessage(after), ...untilUserMessage(before)].map(locate)
        .find((index) => index !== undefined && readAssistantText(rows[index]) === chosen.text)
      : undefined;
    if (match === undefined) throw new ProviderNativeForkPointUnavailableError('not_in_history');
    return uuidAt(match);
  }
  if (fork.targetRole !== 'user') throw new ProviderNativeForkPointUnavailableError('not_in_history');

  let index = own ?? nearest(before);
  if (index === undefined) {
    // The first own message of a session that is itself a fork: only what follows it is known here.
    index = nearest(after);
    if (index === undefined) throw new ProviderNativeForkPointUnavailableError('not_in_history');
    while (index >= 0 && !startsTurn(rows[index])) index -= 1;
  } else if (!startsTurn(rows[index])) {
    return uuidAt(index);
  }
  // Leave out the message itself, and any before it that Claude had not started to answer.
  for (index -= 1; index >= 0; index -= 1) {
    const uuid = readClaudeForkableRowUuid(rows[index]);
    if (uuid && !startsTurn(rows[index]) && asRecord(rows[index])?.type !== 'attachment') return uuid;
  }
  throw new ProviderNativeForkPointUnavailableError('nothing_before');
}
