import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir } from 'node:fs/promises';

export function resolveSkydiveHelperSourcePath(repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')) {
  return join(repoRoot, 'apps', 'cli', 'tools', 'skydive', 'happier-skydive-mcp.swift');
}

export function resolveSkydiveHelperOutputPath({ srcTauriDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src-tauri'), targetArch = process.arch } = {}) {
  void targetArch;
  return join(srcTauriDir, 'binaries', 'happier-skydive-mcp');
}

export async function prepareSkydiveHelper({
  repoRoot,
  srcTauriDir,
  targetArch = process.arch,
  platform = process.platform,
  spawnSyncImpl = spawnSync,
} = {}) {
  if (platform !== 'darwin') return null;
  if (!targetArch || !['arm64', 'x64'].includes(targetArch)) return null;

  const source = resolveSkydiveHelperSourcePath(repoRoot);
  const output = resolveSkydiveHelperOutputPath({ srcTauriDir, targetArch });
  await mkdir(dirname(output), { recursive: true });
  const swiftArch = targetArch === 'x64' ? 'x86_64' : 'arm64';
  const result = spawnSyncImpl('xcrun', [
    'swiftc', '-O', '-target', `${swiftArch}-apple-macos13.0`, source, '-o', output,
  ], { stdio: 'inherit' });
  if (result?.error) throw result.error;
  if ((result?.status ?? 1) !== 0) {
    throw new Error(`[skydive] failed to compile helper for ${platform}-${targetArch}`);
  }
  return output;
}

async function run() {
  const targetArch = process.env.TAURI_ENV_TARGET_TRIPLE?.includes('x86_64') ? 'x64' : process.arch;
  await prepareSkydiveHelper({ targetArch });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  run().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
