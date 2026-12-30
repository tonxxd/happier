import { buildCustomAcpSessionControlV1 } from '@happier-dev/agents';
import { MODEL_ROUTE_HARNESS_OPTION_ID, MODEL_ROUTE_TOKEN_ENV_KEY, MODEL_ROUTE_URL_ENV_KEY } from '@happier-dev/protocol';
import { describe, expect, it, vi } from 'vitest';

import type { Metadata } from '@/api/types';

vi.mock('@/backends/opencode/utils/resolveOpenCodeCliCommand', () => ({
  resolveOpenCodeCliLaunchSpec: () => ({ command: '/bin/opencode', args: [] }),
}));

import {
  acceptsHarnessModel,
  acceptsHarnessOption,
  applyModelRouteHarness,
  buildModelRouteHarnessOption,
  readModelRouteHarnessSettings,
  resolveSessionModelRouteHarness,
} from './modelRouteHarness';
import type { ResolvedConfiguredAcpBackend } from './resolveConfiguredAcpBackendFromAccountSettings';

const provider = {
  id: 'a', name: 'A', baseUrl: 'https://a.example/v1', model: 'm',
  apiKey: { t: 'savedSecret', secretId: 's' }, replyTimeoutMs: 1000, enabled: true,
};
const accountSettings = (route: object) => ({ modelRoutesV1: { v: 1, routes: [{ backendId: 'agent-a', providers: [provider], ...route }] } });
const backend = {
  backendId: 'agent-a', name: 'agent-a', title: 'Agent A', command: 'agent', args: ['--acp'],
  transportProfile: 'generic', capabilities: { supportsLoadSession: false },
} as unknown as ResolvedConfiguredAcpBackend;
const metadata = (extra: object) => extra as unknown as Metadata;
const choose = (value: string) => metadata({
  sessionConfigOptionOverridesV1: { v: 1, updatedAt: 1, overrides: { [MODEL_ROUTE_HARNESS_OPTION_ID]: { updatedAt: 1, value } } },
});

describe('model route harness', () => {
  it('reads the route default, and offers no choice without a usable route', () => {
    expect(readModelRouteHarnessSettings(accountSettings({}), 'agent-a')?.harness).toBe('agent');
    expect(readModelRouteHarnessSettings(accountSettings({ harness: 'opencode', contextWindow: 5000 }), 'agent-a'))
      .toEqual({ harness: 'opencode', contextWindow: 5000 });
    expect(readModelRouteHarnessSettings(accountSettings({ harness: 'unknown' }), 'agent-a')?.harness).toBe('agent');
    expect(readModelRouteHarnessSettings(accountSettings({ providers: [{ ...provider, enabled: false }] }), 'agent-a')).toBeNull();
    expect(readModelRouteHarnessSettings({}, 'agent-a')).toBeNull();
  });

  it('keeps a conversation where it is, then follows the chat, then the route', () => {
    const settings = { harness: 'opencode', contextWindow: 1 } as const;
    const held = metadata({ customAcpSessionId: 's', customAcpSessionControlV1: buildCustomAcpSessionControlV1({ sessionId: 's', resume: true, nativeFork: null, harness: 'opencode' }) });
    expect(resolveSessionModelRouteHarness({ metadata: held, reopens: true, settings: { ...settings, harness: 'agent' } })).toBe('opencode');
    expect(resolveSessionModelRouteHarness({ metadata: null, reopens: true, settings })).toBe('agent');
    expect(resolveSessionModelRouteHarness({ metadata: choose('agent'), reopens: false, settings })).toBe('agent');
    expect(resolveSessionModelRouteHarness({ metadata: choose('gone'), reopens: false, settings })).toBe('opencode');
    expect(resolveSessionModelRouteHarness({ metadata: null, reopens: false, settings })).toBe('opencode');
    expect(resolveSessionModelRouteHarness({ metadata: choose('opencode'), reopens: false, settings: null })).toBe('agent');
  });

  it('points OpenCode at the route and leaves the own program alone', () => {
    const launchEnv = { [MODEL_ROUTE_URL_ENV_KEY]: 'http://127.0.0.1:1/v1', [MODEL_ROUTE_TOKEN_ENV_KEY]: 'token' };
    expect(applyModelRouteHarness({ harness: 'agent', backend, launchEnv, contextWindow: 1 })).toEqual({ backend, launchEnv });

    const launch = applyModelRouteHarness({ harness: 'opencode', backend, launchEnv, contextWindow: 100_000, permissionMode: 'yolo' });
    expect([launch.backend.command, ...launch.backend.args]).toEqual(['/bin/opencode', 'acp']);
    expect(launch.backend.capabilities.supportsLoadSession).toBe(true);
    const config = JSON.parse(launch.launchEnv.OPENCODE_CONFIG_CONTENT ?? '');
    expect(config.permission).toBeDefined();
    const [entry] = Object.values(config.provider) as Array<{ options: object; models: Record<string, { name: string; limit: object }> }>;
    expect(entry?.options).toEqual({ baseURL: 'http://127.0.0.1:1/v1', apiKey: 'token' });
    expect(Object.values(entry?.models ?? {})[0]).toMatchObject({ name: 'Agent A', limit: { context: 100_000, output: 25_000 } });
  });

  it('never forwards its own option, and drops choices OpenCode does not know', () => {
    const options = [{ id: 'model', name: 'Model', type: 'select' as const, currentValue: 'x', options: [{ value: 'x', name: 'X' }] }];
    expect(buildModelRouteHarnessOption(backend, { harness: 'agent', contextWindow: 1 }).options?.map((entry) => entry.name)).toEqual(['Agent A', 'OpenCode']);
    expect(acceptsHarnessOption('agent', MODEL_ROUTE_HARNESS_OPTION_ID, 'opencode', options)).toBe(false);
    expect(acceptsHarnessOption('agent', 'effort', 'high', options)).toBe(true);
    expect(acceptsHarnessOption('opencode', 'effort', 'high', options)).toBe(false);
    expect(acceptsHarnessModel('opencode', 'x', options)).toBe(true);
    expect(acceptsHarnessModel('opencode', 'other', options)).toBe(false);
    expect(acceptsHarnessModel('agent', 'other', options)).toBe(true);
  });
});
