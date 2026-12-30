import { describe, expect, it } from 'vitest';

import { accountSettingsParse } from '../account/settings/accountSettings.js';
import { ModelRoutesSettingsV1Schema } from './settingsV1.js';

const provider = {
  id: 'p1',
  name: 'First',
  baseUrl: 'https://one.example/v1',
  model: 'model-a',
  apiKey: { t: 'savedSecret', secretId: 's1' },
};

describe('model routes settings', () => {
  it('keeps the provider order and fills in the wait limit', () => {
    const parsed = accountSettingsParse({
      modelRoutesV1: { v: 1, routes: [{ backendId: 'agent-a', providers: [{ ...provider, id: 'p2' }, provider] }] },
    });
    expect(parsed.modelRoutesV1.routes[0]?.providers.map((entry) => [entry.id, entry.enabled, entry.replyTimeoutMs]))
      .toEqual([['p2', true, 12_000], ['p1', true, 12_000]]);
  });

  it('reads settings saved before model routes existed, and unreadable ones, as no routes', () => {
    expect(accountSettingsParse({}).modelRoutesV1).toEqual({ v: 1, routes: [] });
    expect(accountSettingsParse({ modelRoutesV1: { v: 9 } }).modelRoutesV1).toEqual({ v: 1, routes: [] });
  });

  it.each(['ftp://one.example', 'one.example/v1', 'https://user:pass@one.example/v1'])('rejects the address %s', (baseUrl) => {
    expect(ModelRoutesSettingsV1Schema.safeParse({ routes: [{ backendId: 'a', providers: [{ ...provider, baseUrl }] }] }).success).toBe(false);
  });

  it('allows one route per agent', () => {
    const route = { backendId: 'agent-a', providers: [provider] };
    expect(ModelRoutesSettingsV1Schema.safeParse({ routes: [route, route] }).success).toBe(false);
  });
});
