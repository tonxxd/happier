import { describe, expect, it, vi } from 'vitest';
import { join } from 'node:path';

vi.mock('@/agent/runtime/createHappierMcpBridge', () => ({
  createHappierMcpBridge: vi.fn(async () => ({
    happierMcpServer: { url: 'http://127.0.0.1:4000', stop: () => undefined },
    mcpServers: { happier: { command: '/tmp/happier-mcp' } },
  })),
}));

vi.mock('@/mcp/servers/resolveBundledSkydiveMcpServer', () => ({
  resolveBundledSkydiveMcpServer: vi.fn((params: { startableSessions: boolean }) => (
    params.startableSessions
      ? { command: join('/runtime', 'tools', 'unpacked', 'happier-skydive-mcp'), args: [] }
      : null
  )),
}));

describe('Skydive MCP inclusion', () => {
  it('adds the bundled Skydive server for macOS GPT sessions', async () => {
    const { resolveRunnerMcpServers } = await import('./resolveRunnerMcpServers');

    const result = await resolveRunnerMcpServers({
      session: {} as any,
      credentials: { encryption: { type: 'legacy', secret: new Uint8Array(32).fill(7) } } as any,
      accountSettings: null,
      machineId: 'machine-1',
      directory: '/tmp/repo',
      sessionMetadata: { os: 'darwin', flavor: 'codex' },
      env: {},
      tmpDir: null,
    });

    expect(result.mcpServers.skydive).toEqual({
      command: join('/runtime', 'tools', 'unpacked', 'happier-skydive-mcp'),
      args: [],
    });
  });

  it('does not add Skydive off macOS or for a non-GPT session', async () => {
    const { resolveRunnerMcpServers } = await import('./resolveRunnerMcpServers');
    const base = {
      session: {} as any,
      credentials: { encryption: { type: 'legacy', secret: new Uint8Array(32).fill(7) } } as any,
      accountSettings: null,
      machineId: 'machine-1',
      directory: '/tmp/repo',
      env: {},
      tmpDir: null,
    };

    expect((await resolveRunnerMcpServers({ ...base, sessionMetadata: { os: 'linux', flavor: 'codex' } })).mcpServers.skydive).toBeUndefined();
    expect((await resolveRunnerMcpServers({ ...base, sessionMetadata: { os: 'darwin', flavor: 'claude' } })).mcpServers.skydive).toBeUndefined();
  });
});
