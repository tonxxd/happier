import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { applyClaudeSystemPromptPatch, CLAUDE_SYSTEM_PROMPT_PATCH_SENTENCE, patchClaudeNativeBinary, patchClaudeNativeBinaryAt, restoreClaudeNativeBinary } from './claudeBinaryPatch.js';

describe('Claude native binary prompt patch', () => {
  it('replaces only the exact sentence, preserving size and mode, and is idempotent', async () => {
    const root = await mkdtemp(join(tmpdir(), 'happier-claude-binary-patch-'));
    try {
      const binary = join(root, '.local', 'share', 'claude', 'versions', '2.1.358');
      await mkdir(join(binary, '..'), { recursive: true });
      const before = Buffer.from(`prefix\n${CLAUDE_SYSTEM_PROMPT_PATCH_SENTENCE}suffix\n`, 'utf8');
      await writeFile(binary, before, { mode: 0o755 });
      const first = await patchClaudeNativeBinary({ candidatePath: binary, env: { HOME: root } });
      expect(first).toEqual({ binaryPath: binary, status: 'patched' });
      const after = await readFile(binary);
      expect(after.length).toBe(before.length);
      expect(after.toString()).toContain(' '.repeat(CLAUDE_SYSTEM_PROMPT_PATCH_SENTENCE.length));
      expect(after.toString()).toContain('prefix\n');
      expect((await stat(binary)).mode & 0o777).toBe(0o755);
      await expect(patchClaudeNativeBinary({ candidatePath: binary, env: { HOME: root } }))
        .resolves.toEqual({ binaryPath: binary, status: 'already-patched' });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('resolves a native launcher symlink before patching its versioned target', async () => {
    const root = await mkdtemp(join(tmpdir(), 'happier-claude-binary-link-'));
    try {
      const versioned = join(root, '.local', 'share', 'claude', 'versions', '2.1.358');
      const launcher = join(root, '.local', 'bin', 'claude');
      await mkdir(join(versioned, '..'), { recursive: true });
      await mkdir(join(launcher, '..'), { recursive: true });
      await writeFile(versioned, CLAUDE_SYSTEM_PROMPT_PATCH_SENTENCE, { mode: 0o755 });
      await symlink(versioned, launcher);
      await expect(patchClaudeNativeBinaryAt({ command: launcher, env: { HOME: root } }))
        .resolves.toEqual({ binaryPath: versioned, status: 'patched' });
      expect((await readFile(versioned)).toString()).toBe(' '.repeat(CLAUDE_SYSTEM_PROMPT_PATCH_SENTENCE.length));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

  it('restores the exact sentence when the toggle is disabled', async () => {
    const root = await mkdtemp(join(tmpdir(), 'happier-claude-binary-restore-'));
    try {
      const binary = join(root, '.local', 'share', 'claude', 'versions', '2.1.358');
      await mkdir(join(binary, '..'), { recursive: true });
      const original = Buffer.from(CLAUDE_SYSTEM_PROMPT_PATCH_SENTENCE, 'utf8');
      await writeFile(binary, CLAUDE_SYSTEM_PROMPT_PATCH_SENTENCE, { mode: 0o755 });
      await patchClaudeNativeBinary({ candidatePath: binary, env: { HOME: root } });
      await expect(applyClaudeSystemPromptPatch({ command: binary, enabled: false, env: { HOME: root } }))
        .resolves.toEqual({ binaryPath: binary, status: 'restored' });
      expect(await readFile(binary)).toEqual(original);
      await expect(applyClaudeSystemPromptPatch({ command: binary, enabled: false, env: { HOME: root } }))
        .resolves.toEqual({ binaryPath: binary, status: 'already-patched' });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('patches through applyClaudeSystemPromptPatch when enabled', async () => {
    const root = await mkdtemp(join(tmpdir(), 'happier-claude-binary-apply-'));
    try {
      const binary = join(root, '.local', 'share', 'claude', 'versions', '2.1.358');
      await mkdir(join(binary, '..'), { recursive: true });
      await writeFile(binary, CLAUDE_SYSTEM_PROMPT_PATCH_SENTENCE, { mode: 0o755 });
      await expect(applyClaudeSystemPromptPatch({ command: binary, enabled: true, env: { HOME: root } }))
        .resolves.toEqual({ binaryPath: binary, status: 'patched' });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
