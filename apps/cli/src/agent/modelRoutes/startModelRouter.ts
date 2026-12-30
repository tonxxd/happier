import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

import type { ModelRouteFailureReasonV1 } from '@happier-dev/protocol';

import { logger } from '@/ui/logger';

import type { ModelRouteHealth } from './modelRouteHealth';
import { ProviderFailure, requestProviderReply, type ChatRequestBody } from './requestProviderReply';
import type { ResolvedModelRouteProvider } from './resolveModelRoute';

export type ModelRouteAnswer = Readonly<{
  provider: ResolvedModelRouteProvider;
  /** Providers earlier in the order that did not serve this request. `null`: skipped, it failed recently. */
  passedOver: ReadonlyArray<Readonly<{ provider: ResolvedModelRouteProvider; reason: ModelRouteFailureReasonV1 | null }>>;
}>;

export type ModelRouter = Readonly<{
  url: string;
  token: string;
  close: () => Promise<void>;
}>;

function respondWithError(response: ServerResponse, status: number, message: string, providerBody?: string): void {
  const body = providerBody?.trimStart().startsWith('{')
    ? providerBody
    : JSON.stringify({ error: { message, type: 'model_route_error', code: `model_route_${status}` } });
  response.writeHead(status, { 'Content-Type': 'application/json' }).end(body);
}

async function readJsonBody(request: IncomingMessage): Promise<{ body: ChatRequestBody; bytes: number } | null> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  const raw = Buffer.concat(chunks);
  try {
    const body: unknown = JSON.parse(raw.toString('utf8'));
    return typeof body === 'object' && body !== null && !Array.isArray(body)
      ? { body: body as ChatRequestBody, bytes: raw.length }
      : null;
  } catch {
    return null;
  }
}

/**
 * Serves an ordered list of providers as one OpenAI-compatible address on this computer. It lives in
 * the chat's own process, so restarting the background service never cuts off a reply.
 */
export async function startModelRouter(params: Readonly<{
  providers: readonly ResolvedModelRouteProvider[];
  health: ModelRouteHealth;
  onAnswer?: (answer: ModelRouteAnswer) => void;
}>): Promise<ModelRouter> {
  const token = randomBytes(24).toString('hex');
  const expectedAuthorization = Buffer.from(`Bearer ${token}`);
  const isAuthorized = (request: IncomingMessage) => {
    const received = Buffer.from(request.headers.authorization ?? '');
    return received.length === expectedAuthorization.length && timingSafeEqual(received, expectedAuthorization);
  };

  const serve = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    if (!isAuthorized(request)) return respondWithError(response, 401, 'Unknown token.');
    if (request.method !== 'POST' || !request.url?.endsWith('/chat/completions')) {
      return respondWithError(response, 404, 'Only chat completions are available here.');
    }
    const caller = new AbortController();
    response.on('close', () => {
      if (!response.writableFinished) caller.abort();
    });
    const input = await readJsonBody(request);
    if (!input) return respondWithError(response, 400, 'The request is not valid JSON.');

    const passedOver: Array<{ provider: ResolvedModelRouteProvider; reason: ModelRouteFailureReasonV1 | null }> = [];
    const resting = new Set(params.providers.filter((provider) => params.health.isResting(provider)));
    // When every provider failed recently, asking again beats failing without trying.
    const skipResting = resting.size < params.providers.length;
    let lastFailure: ProviderFailure | null = null;
    for (const provider of params.providers) {
      if (skipResting && resting.has(provider)) {
        passedOver.push({ provider, reason: null });
        continue;
      }
      try {
        await requestProviderReply({
          provider,
          body: input.body,
          requestBytes: input.bytes,
          signal: caller.signal,
          sink: {
            start: (contentType) => {
              response.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-store' });
              params.onAnswer?.({ provider, passedOver });
            },
            write: (chunk) => { response.write(chunk); },
          },
        });
        params.health.markWorking(provider);
        response.end();
        return;
      } catch (error) {
        if (caller.signal.aborted) return;
        if (!(error instanceof ProviderFailure)) throw error;
        logger.debug('[MODEL ROUTE] Provider failed', { provider: provider.name, failure: error.message, started: error.started });
        if (error.countsAgainstProvider) params.health.markFailed(provider);
        if (error.started) {
          // Part of the reply is out. Break the connection so the agent repeats the request, which
          // then goes to the next provider because this one is resting.
          response.destroy();
          return;
        }
        passedOver.push({ provider, reason: error.reason });
        lastFailure = error;
      }
    }
    const status = lastFailure?.status !== undefined && lastFailure.status >= 400 ? lastFailure.status : 502;
    respondWithError(response, status, 'No provider in this model route could answer.', lastFailure?.body);
  };

  const server = createServer((request, response) => {
    void serve(request, response).catch((error: unknown) => {
      logger.debug('[MODEL ROUTE] Request failed', error);
      if (response.headersSent) response.destroy();
      else respondWithError(response, 502, 'The model route failed.');
    });
  });
  server.requestTimeout = 0;
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('The model route has no local address');
  // The chat decides how long the process lives, not this server.
  server.unref();

  return {
    url: `http://127.0.0.1:${address.port}/v1`,
    token,
    close: async () => {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    },
  };
}
