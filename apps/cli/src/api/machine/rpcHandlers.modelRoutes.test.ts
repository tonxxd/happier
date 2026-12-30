import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { afterEach, describe, expect, it } from 'vitest';

import type { Credentials } from '@/persistence';
import { bootstrapAccountSettingsContext } from '@/settings/accountSettings/bootstrapAccountSettingsContext';

import { registerMachineModelRoutesRpcHandlers } from './rpcHandlers.modelRoutes';

const credentials: Credentials = { token: 't', encryption: { type: 'legacy', secret: new Uint8Array(32) } };
const servers: Server[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

async function providerAddress(respond: Parameters<typeof createServer>[1]): Promise<string> {
  const server = createServer(respond);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
}

function testProvider(accountSettings: Readonly<Record<string, unknown>> = {}) {
  let handler: ((raw: unknown) => unknown) | undefined;
  registerMachineModelRoutesRpcHandlers({
    rpcHandlerManager: {
      registerHandler: (method: string, registered: (raw: never) => unknown) => {
        if (method === RPC_METHODS.DAEMON_MODEL_ROUTES_TEST_PROVIDER) handler = registered as (raw: unknown) => unknown;
      },
    },
    deps: {
      readCredentials: async () => credentials,
      bootstrapAccountSettingsContext: (async () => ({ settings: accountSettings })) as unknown as typeof bootstrapAccountSettingsContext,
    },
  });
  return async (raw: unknown) => await handler?.(raw);
}

const provider = (baseUrl: string, extra: Record<string, unknown> = {}) => ({
  provider: { id: 'a', name: 'A', baseUrl, model: 'm', apiKey: { t: 'literal', v: 'key-a' }, replyTimeoutMs: 1000, ...extra },
});

describe('daemon.modelRoutes.testProvider', () => {
  it('reports a provider that answers', async () => {
    const baseUrl = await providerAddress((_request, response) => {
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
        .end('data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n');
    });
    expect(await testProvider()(provider(baseUrl))).toEqual({ ok: true, durationMs: expect.any(Number) });
  });

  it('reports why a provider did not answer, without its reply or the key', async () => {
    const baseUrl = await providerAddress((_request, response) => { response.writeHead(401).end('bad key key-a'); });
    expect(await testProvider()(provider(baseUrl))).toEqual({ ok: false, reason: 'http_error', status: 401, durationMs: expect.any(Number) });
  });

  it('reports a saved key that no longer exists', async () => {
    const result = await testProvider()(provider('http://127.0.0.1:9/v1', { apiKey: { t: 'savedSecret', secretId: 'gone' } }));
    expect(result).toMatchObject({ ok: false, reason: 'missing_key' });
  });

  it('refuses an address that is not http', async () => {
    expect(await testProvider()(provider('file:///etc/passwd'))).toEqual({ ok: false, reason: 'invalid_request', durationMs: 0 });
  });
});
