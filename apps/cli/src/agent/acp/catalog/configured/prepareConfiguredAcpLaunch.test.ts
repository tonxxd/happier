import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { describe, expect, it } from 'vitest';

import type { Credentials } from '@/persistence';

import { prepareConfiguredAcpLaunch } from './prepareConfiguredAcpLaunch';
import { resolveConfiguredAcpBackendFromAccountSettings } from './resolveConfiguredAcpBackendFromAccountSettings';

const credentials: Credentials = { token: 't', encryption: { type: 'legacy', secret: new Uint8Array(32) } };

function settings(baseUrl: string, routeBackendId: string) {
  return {
    acpCatalogSettingsV1: {
      v: 2,
      backends: [{
        id: 'agent-a', name: 'agent-a', title: 'Agent A', command: 'agent-a', args: [], env: {},
        transportProfile: 'generic', capabilities: {}, createdAt: 1, updatedAt: 1,
      }],
    },
    modelRoutesV1: {
      v: 1,
      routes: [{
        backendId: routeBackendId,
        providers: [
          { id: 'off', name: 'Off', baseUrl, model: 'off', apiKey: { t: 'literal', v: 'key-off' }, enabled: false },
          { id: 'on', name: 'On', baseUrl, model: 'model-on', apiKey: { t: 'literal', v: 'key-on' } },
        ],
      }],
    },
  };
}

function backendFrom(accountSettings: Readonly<Record<string, unknown>>) {
  const backend = resolveConfiguredAcpBackendFromAccountSettings(accountSettings, 'agent-a');
  if (!backend) throw new Error('test backend did not resolve');
  return backend;
}

describe('prepareConfiguredAcpLaunch', () => {
  it('starts nothing for an agent without a route', async () => {
    const accountSettings = settings('http://127.0.0.1:9/v1', 'another-agent');
    const launch = await prepareConfiguredAcpLaunch({ backend: backendFrom(accountSettings), accountSettings, credentials });
    expect(Object.keys(launch.env).filter((name) => name.startsWith('HAPPIER_MODEL_ROUTE'))).toEqual([]);
    await launch.close();
  });

  it('gives the agent a local address that serves its route, without the provider keys, until it is closed', async () => {
    const received: Array<{ authorization?: string; model: unknown }> = [];
    const provider = createServer((request, response) => {
      let raw = '';
      request.on('data', (chunk) => { raw += chunk; });
      request.on('end', () => {
        received.push({ authorization: request.headers.authorization, model: JSON.parse(raw).model });
        response.writeHead(200, { 'Content-Type': 'application/json' }).end('{"choices":[{"message":{"content":"hi"}}]}');
      });
    });
    await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve));
    try {
      const accountSettings = settings(`http://127.0.0.1:${(provider.address() as AddressInfo).port}/v1`, 'agent-a');
      const answeredBy: string[] = [];
      const launch = await prepareConfiguredAcpLaunch({
        backend: backendFrom(accountSettings),
        accountSettings,
        credentials,
        onModelRouteAnswer: (answer) => answeredBy.push(answer.provider.name),
      });
      expect(JSON.stringify(launch.env)).not.toContain('key-o');
      const ask = () => fetch(`${launch.env.HAPPIER_MODEL_ROUTE_URL}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${launch.env.HAPPIER_MODEL_ROUTE_TOKEN}` },
        body: JSON.stringify({ messages: [] }),
      });
      expect(await (await ask()).json()).toMatchObject({ choices: [{ message: { content: 'hi' } }] });
      expect(received).toEqual([{ authorization: 'Bearer key-on', model: 'model-on' }]);
      expect(answeredBy).toEqual(['On']);
      await launch.close();
      await expect(ask()).rejects.toThrow();
    } finally {
      provider.closeAllConnections();
      await new Promise((resolve) => provider.close(resolve));
    }
  });
});
