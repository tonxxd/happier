import { existsSync } from 'node:fs';
import { join } from 'node:path';

import type { McpServerConfig } from '@/agent';
import { resolveCliRuntimeAssetPath } from '@/runtime/assets/resolveCliRuntimeAssetPath';

const HELPER_BASENAME = 'happier-skydive-mcp';

function appBundleCandidates(): string[] {
  const home = process.env.HOME ?? '';
  const candidates = [
    '/Applications/Happier Lite.app/Contents/Resources/binaries/happier-skydive-mcp',
    '/Applications/Happier.app/Contents/Resources/binaries/happier-skydive-mcp',
    join('/Applications/Happier Lite.app/Contents/Resources', 'binaries', 'happier-skydive-mcp'),
  ];
  const localApps = home
    ? [
        join(home, 'Applications/Happier Lite.app/Contents/Resources/binaries/happier-skydive-mcp'),
        join(home, 'Applications/Happier.app/Contents/Resources/binaries/happier-skydive-mcp'),
      ]
    : [];
  return [...new Set([...candidates, ...localApps])];
}

function isEnabled(env: NodeJS.ProcessEnv): boolean {
  const raw = String(env.HAPPIER_SKYDIVE_MCP_ENABLED ?? '').trim().toLowerCase();
  return raw !== '0' && raw !== 'false' && raw !== 'no';
}

export function resolveBundledSkydiveMcpServer(params: Readonly<{
  platform?: NodeJS.Platform;
  arch?: NodeJS.Architecture;
  startableSessions: boolean;
  env?: NodeJS.ProcessEnv;
}>): McpServerConfig | null {
  if (!params.startableSessions) return null;
  if ((params.platform ?? process.platform) !== 'darwin') return null;
  if (!isEnabled(params.env ?? process.env)) return null;

  const arch = params.arch ?? process.arch;
  const candidateBasenames = arch === 'x64'
    ? [`${HELPER_BASENAME}-x64`, HELPER_BASENAME]
    : [HELPER_BASENAME];
  const toolsDir = resolveCliRuntimeAssetPath('tools', 'unpacked');
  for (const basename of candidateBasenames) {
    const candidate = resolveCliRuntimeAssetPath('tools', 'unpacked', basename);
    if (existsSync(candidate)) {
      return { command: candidate, args: [] };
    }
  }
  const sourceCandidate = resolveCliRuntimeAssetPath('apps', 'cli', 'tools', 'skydive', HELPER_BASENAME);
  if (existsSync(sourceCandidate)) {
    return { command: sourceCandidate, args: [] };
  }
  if (params.env?.HAPPIER_SKYDIVE_MCP_PATH) {
    const explicit = params.env.HAPPIER_SKYDIVE_MCP_PATH;
    if (existsSync(explicit)) return { command: explicit, args: [] };
  }
  for (const candidate of appBundleCandidates()) {
    if (existsSync(candidate)) return { command: candidate, args: [] };
  }
  void toolsDir;
  return null;
}
