import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return { ...actual, existsSync: vi.fn(actual.existsSync) };
});

vi.mock('@/runtime/assets/resolveCliRuntimeAssetPath', () => ({
  resolveCliRuntimeAssetPath: (...segments: string[]) => join('/runtime', ...segments),
}));

import { resolveBundledSkydiveMcpServer } from './resolveBundledSkydiveMcpServer';

describe('resolveBundledSkydiveMcpServer', () => {
  afterEach(() => {
    vi.mocked(existsSync).mockReset();
  });

  it('resolves the bundled macOS helper as a stdio MCP server when present', () => {
    vi.mocked(existsSync).mockImplementation((pathLike) => String(pathLike) === join('/runtime', 'tools', 'unpacked', 'happier-skydive-mcp'));

    expect(resolveBundledSkydiveMcpServer({
      platform: 'darwin',
      arch: 'arm64',
      startableSessions: true,
      env: {},
    })).toEqual({
      command: join('/runtime', 'tools', 'unpacked', 'happier-skydive-mcp'),
      args: [],
    });
  });

  it('prefers the x64 helper on Intel macOS', () => {
    vi.mocked(existsSync).mockImplementation((pathLike) => String(pathLike) === join('/runtime', 'tools', 'unpacked', 'happier-skydive-mcp-x64'));

    expect(resolveBundledSkydiveMcpServer({
      platform: 'darwin',
      arch: 'x64',
      startableSessions: true,
      env: {},
    })).toEqual({
      command: join('/runtime', 'tools', 'unpacked', 'happier-skydive-mcp-x64'),
      args: [],
    });
  });

  it('does not register it off macOS, for non-GPT sessions, or when not bundled', () => {
    vi.mocked(existsSync).mockReturnValue(true);

    expect(resolveBundledSkydiveMcpServer({ platform: 'linux', arch: 'arm64', startableSessions: true, env: {} })).toBeNull();
    expect(resolveBundledSkydiveMcpServer({ platform: 'darwin', arch: 'arm64', startableSessions: false, env: {} })).toBeNull();

    vi.mocked(existsSync).mockReturnValue(false);
    expect(resolveBundledSkydiveMcpServer({ platform: 'darwin', arch: 'arm64', startableSessions: true, env: {} })).toBeNull();
  });

  it('honours an explicit disable switch', () => {
    vi.mocked(existsSync).mockReturnValue(true);

    expect(resolveBundledSkydiveMcpServer({
      platform: 'darwin',
      arch: 'arm64',
      startableSessions: true,
      env: { HAPPIER_SKYDIVE_MCP_ENABLED: '0' },
    })).toBeNull();
  });

  it('honours an explicit helper path and can find the helper bundled in the Mac app', () => {
    vi.mocked(existsSync).mockImplementation((pathLike) => String(pathLike) === '/custom/skydive-mcp');
    expect(resolveBundledSkydiveMcpServer({
      platform: 'darwin',
      arch: 'arm64',
      startableSessions: true,
      env: { HAPPIER_SKYDIVE_MCP_PATH: '/custom/skydive-mcp' },
    })).toEqual({ command: '/custom/skydive-mcp', args: [] });
  });
});
