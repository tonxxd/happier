import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { prepareSkydiveHelper, resolveSkydiveHelperOutputPath } from './prepareSkydiveHelper.mjs';

test('always stages the canonical resource name for the Mac app bundle', () => {
  assert.match(resolveSkydiveHelperOutputPath({ srcTauriDir: '/src-tauri', targetArch: 'arm64' }), /happier-skydive-mcp$/);
  assert.match(resolveSkydiveHelperOutputPath({ srcTauriDir: '/src-tauri', targetArch: 'x64' }), /happier-skydive-mcp$/);
});

test('compiles the helper only on macOS and invokes xcrun swiftc', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'skydive-helper-test-'));
  try {
    const calls = [];
    const output = await prepareSkydiveHelper({
      repoRoot: '/repo',
      srcTauriDir: dir,
      targetArch: 'arm64',
      platform: 'darwin',
      spawnSyncImpl: (cmd, args) => {
        calls.push([cmd, ...args]);
        return { status: 0 };
      },
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], 'xcrun');
    assert.equal(calls[0][1], 'swiftc');
    assert.ok(calls[0].includes('-O'));
    assert.match(output, /happier-skydive-mcp$/);
    assert.equal(await prepareSkydiveHelper({ platform: 'linux', spawnSyncImpl: () => ({ status: 0 }) }), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('both Mac app configs bundle the Skydive helper resource', async () => {
  for (const file of ['tauri.conf.json', 'tauri.fork.conf.json']) {
    const config = JSON.parse(await readFile(new URL(`../src-tauri/${file}`, import.meta.url), 'utf8'));
    assert.ok(
      Array.isArray(config?.bundle?.resources) && config.bundle.resources.includes('binaries/happier-skydive-mcp'),
      `${file} must bundle binaries/happier-skydive-mcp`,
    );
  }
});
