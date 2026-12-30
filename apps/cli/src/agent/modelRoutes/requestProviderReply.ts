import type { ModelRouteFailureReasonV1 } from '@happier-dev/protocol';

import type { ResolvedModelRouteProvider } from './resolveModelRoute';

/** A reply that has started may pause between parts, but not for longer than this. */
const STALLED_REPLY_MS = 45_000;
/** A reply that is not streamed arrives in one piece, so the wait covers writing all of it. */
const WHOLE_REPLY_MS = 180_000;
/** A longer chat takes the provider longer to read before it can start answering. */
const EXTRA_WAIT_MS_PER_REQUEST_BYTE = 0.01;
const MAX_ERROR_BODY_CHARS = 20_000;

export type ChatRequestBody = Readonly<Record<string, unknown>>;

export type ProviderReplySink = Readonly<{
  /** Called once, when the model has started to answer. Nothing was passed on before this. */
  start: (contentType: string) => void;
  write: (chunk: Uint8Array) => void;
}>;

export class ProviderFailure extends Error {
  readonly reason: ModelRouteFailureReasonV1;
  readonly status: number | undefined;
  readonly body: string | undefined;
  /** Part of the reply was already passed on. */
  readonly started: boolean;

  constructor(params: Readonly<{ reason: ModelRouteFailureReasonV1; status?: number; body?: string; started?: boolean }>) {
    super(params.status === undefined ? params.reason : `${params.reason} ${params.status}`);
    this.name = 'ProviderFailure';
    this.reason = params.reason;
    this.status = params.status;
    this.body = params.body;
    this.started = params.started ?? false;
  }

  /** A missing key, or a status that can be about this one request, says nothing about the provider's health. */
  get countsAgainstProvider(): boolean {
    return this.reason !== 'missing_key' && this.status !== 400 && this.status !== 413 && this.status !== 422;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function buildProviderBody(provider: ResolvedModelRouteProvider, body: ChatRequestBody): string {
  // Providers disagree on how thinking is turned off. Those that read `reasoning_effort` ignore `thinking`.
  const thinkingOff = isRecord(body.thinking) && body.thinking.type === 'disabled';
  return JSON.stringify({ ...body, model: provider.model, ...(thinkingOff ? { reasoning_effort: 'none' } : {}) });
}

type StreamLine = 'answer' | 'end' | 'error' | null;

function classifyStreamLine(line: string): StreamLine {
  if (!line.startsWith('data:')) return null;
  const data = line.slice('data:'.length).trim();
  if (data === '[DONE]') return 'end';
  let event: unknown;
  try {
    event = JSON.parse(data);
  } catch {
    return null;
  }
  if (!isRecord(event)) return null;
  if (event.error) return 'error';
  const choice: unknown = Array.isArray(event.choices) ? event.choices[0] : null;
  if (!isRecord(choice)) return null;
  if (choice.finish_reason === 'error') return 'error';
  if (choice.finish_reason) return 'end';
  const delta = isRecord(choice.delta) ? choice.delta : {};
  const hasToolCall = Array.isArray(delta.tool_calls) && delta.tool_calls.length > 0;
  return delta.content || delta.reasoning_content || delta.reasoning || hasToolCall ? 'answer' : null;
}

function hasChoices(text: string): boolean {
  try {
    const reply: unknown = JSON.parse(text);
    return isRecord(reply) && Array.isArray(reply.choices) && reply.choices.length > 0;
  } catch {
    return false;
  }
}

/**
 * Asks one provider for one reply and passes it on unchanged. Rejects with a `ProviderFailure`, or
 * with the abort reason when the caller gave up.
 */
export async function requestProviderReply(params: Readonly<{
  provider: ResolvedModelRouteProvider;
  body: ChatRequestBody;
  requestBytes: number;
  signal: AbortSignal;
  sink: ProviderReplySink;
}>): Promise<void> {
  const { provider, body, sink } = params;
  if (provider.apiKey === null) throw new ProviderFailure({ reason: 'missing_key' });
  const streamed = body.stream === true;
  const request = new AbortController();
  const abortRequest = () => request.abort();
  params.signal.addEventListener('abort', abortRequest, { once: true });

  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waitAtMost = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timedOut = true;
      request.abort();
    }, ms);
  };

  let started = false;
  try {
    params.signal.throwIfAborted();
    waitAtMost(streamed ? provider.replyTimeoutMs + params.requestBytes * EXTRA_WAIT_MS_PER_REQUEST_BYTE : WHOLE_REPLY_MS);
    const response = await fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      redirect: 'manual',
      signal: request.signal,
      headers: {
        Authorization: `Bearer ${provider.apiKey}`,
        'Content-Type': 'application/json',
        'User-Agent': 'happier-model-route',
        Accept: streamed ? 'text/event-stream' : 'application/json',
      },
      body: buildProviderBody(provider, body),
    });
    if (!response.ok || !response.body) {
      throw new ProviderFailure({
        reason: 'http_error',
        status: response.status,
        body: (await response.text()).slice(0, MAX_ERROR_BODY_CHARS),
      });
    }

    if (!streamed) {
      const text = await response.text();
      if (!hasChoices(text)) throw new ProviderFailure({ reason: 'invalid_reply' });
      sink.start('application/json');
      sink.write(new TextEncoder().encode(text));
      return;
    }

    if (!response.headers.get('content-type')?.includes('text/event-stream')) {
      throw new ProviderFailure({ reason: 'invalid_reply' });
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const held: Uint8Array[] = [];
    let partialLine = '';
    let ended = false;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      partialLine += decoder.decode(value, { stream: true });
      const lines = partialLine.split('\n');
      partialLine = lines.pop() ?? '';
      const kinds = lines.map(classifyStreamLine);
      if (kinds.includes('error')) throw new ProviderFailure({ reason: 'invalid_reply', started });
      ended ||= kinds.includes('end');
      if (started) {
        waitAtMost(STALLED_REPLY_MS);
        sink.write(value);
        continue;
      }
      held.push(value);
      if (ended || kinds.includes('answer')) {
        started = true;
        waitAtMost(STALLED_REPLY_MS);
        sink.start('text/event-stream');
        for (const chunk of held.splice(0)) sink.write(chunk);
      }
    }
    if (!ended) throw new ProviderFailure({ reason: 'connection_failed', started });
  } catch (error) {
    params.signal.throwIfAborted();
    if (error instanceof ProviderFailure) throw error;
    throw new ProviderFailure({ reason: timedOut ? 'no_reply' : 'connection_failed', started });
  } finally {
    clearTimeout(timer);
    params.signal.removeEventListener('abort', abortRequest);
    request.abort();
  }
}
