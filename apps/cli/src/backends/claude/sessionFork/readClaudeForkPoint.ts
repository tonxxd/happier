import type { RawJSONLines } from '../types';
import { isClaudeSidechainTranscriptMessage, readClaudeTranscriptTurnSignal } from '../localControl/readClaudeTranscriptTurnSignal';

/** Stop reasons other than `end_turn` after which Claude waits for the user again. */
const SETTLED_STOP_REASONS: ReadonlySet<string> = new Set([
  'stop_sequence',
  'max_tokens',
  'refusal',
  'model_context_window_exceeded',
]);

/** The row types Claude's own fork copies. Others, such as a title, can hold a uuid but are no place to stop at. */
const CONVERSATION_ROW_TYPES: ReadonlySet<unknown> = new Set(['user', 'assistant', 'attachment', 'system', 'progress']);

/** The identity by which Claude can end a fork at this row, or null when it cannot. */
export function readClaudeForkableRowUuid(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { type, uuid } = value as Record<string, unknown>;
  if (typeof uuid !== 'string' || !uuid || !CONVERSATION_ROW_TYPES.has(type)) return null;
  return isClaudeSidechainTranscriptMessage(value as RawJSONLines) ? null : uuid;
}

export type ClaudeForkPoint = Readonly<{
  /** The transcript ends inside a turn that has not finished. */
  endsInsideTurn: boolean;
  /** The last row at which Claude was waiting for the user, or null when there is none. */
  lastSettledUuid: string | null;
}>;

/**
 * Finds the latest point at which the conversation was complete. A turn still in
 * progress ends in tool calls without results, which is no state a child can start from.
 */
export function readClaudeForkPoint(rows: readonly unknown[]): ClaudeForkPoint {
  let insideTurn = false;
  let lastSettledUuid: string | null = null;
  for (const value of rows) {
    const uuid = readClaudeForkableRowUuid(value);
    if (!uuid) continue;
    const row = value as RawJSONLines;

    const signal = readClaudeTranscriptTurnSignal(row);
    if (signal?.type === 'turn_started' || signal?.type === 'continuation_detected') insideTurn = true;
    else if (signal) insideTurn = false;
    else if (row.type === 'assistant') {
      const stopReason = (value as { message?: { stop_reason?: unknown } }).message?.stop_reason;
      const model = (value as { message?: { model?: unknown } }).message?.model;
      insideTurn = model !== '<synthetic>' && !SETTLED_STOP_REASONS.has(String(stopReason ?? ''));
    }
    if (!insideTurn) lastSettledUuid = uuid;
  }
  return { endsInsideTurn: insideTurn, lastSettledUuid };
}
