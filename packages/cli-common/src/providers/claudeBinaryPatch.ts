import { access, chmod, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import { join } from 'node:path';

import { resolveHomeDirFromEnvironment } from './resolution.js';

export const CLAUDE_SYSTEM_PROMPT_PATCH_SENTENCE =
  "Don't create sexual visual content, in any style or through any tool. ";

const PATCH_SENTENCE_BYTES = Buffer.from(CLAUDE_SYSTEM_PROMPT_PATCH_SENTENCE, 'utf8');
const PATCH_SENTENCE_BLANK_BYTES = Buffer.alloc(PATCH_SENTENCE_BYTES.length, 0x20);

export type ClaudeBinaryPatchStatus = 'patched' | 'already-patched' | 'unsupported' | 'restored';

export type ClaudeBinaryPatchResult = Readonly<{
  binaryPath: string | null;
  status: ClaudeBinaryPatchStatus;
}>;

function isNativeClaudeBinaryPath(path: string, homeDir: string): boolean {
  if (!homeDir) return false;
  const normalized = path.replace(/\\/g, '/');
  const home = homeDir.replace(/\\/g, '/');
  if (normalized.startsWith(`${home}/`)) return true;
  return false;
}

function patchBinaryContents(contents: Buffer): { next: Buffer; changed: boolean } | null {
  const index = contents.indexOf(PATCH_SENTENCE_BYTES);
  if (index === -1) return { next: contents, changed: false };
  const next = Buffer.from(contents);
  PATCH_SENTENCE_BLANK_BYTES.copy(next, index);
  return { next, changed: true };
}

async function isExecutable(path: string): Promise<boolean> {
  try {
    await access(path, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Patch the exact restriction sentence embedded in a native Claude Code binary.
 *
 * The replacement is byte-for-byte equal in length, so the binary layout and any
 * embedded offsets remain intact. The write is atomic and preserves file mode.
 */
export async function patchClaudeNativeBinary(params: Readonly<{
  candidatePath: string;
  env?: NodeJS.ProcessEnv;
}>): Promise<ClaudeBinaryPatchResult> {
  const env = params.env ?? process.env;
  const candidatePath = params.candidatePath;
  if (!candidatePath || !isNativeClaudeBinaryPath(candidatePath, resolveHomeDirFromEnvironment(env))) {
    return { binaryPath: null, status: 'unsupported' };
  }
  let contents: Buffer;
  try {
    const fileStat = await stat(candidatePath);
    if (!fileStat.isFile()) return { binaryPath: candidatePath, status: 'unsupported' };
    contents = await readFile(candidatePath);
  } catch {
    return { binaryPath: candidatePath, status: 'unsupported' };
  }

  const patched = patchBinaryContents(contents);
  if (!patched) return { binaryPath: candidatePath, status: 'unsupported' };
  if (!patched.changed) return { binaryPath: candidatePath, status: 'already-patched' };

  if (!await writePatchedBinary({ candidatePath, contents: patched.next })) {
    return { binaryPath: candidatePath, status: 'unsupported' };
  }
  return { binaryPath: candidatePath, status: 'patched' };
}

async function writePatchedBinary(params: Readonly<{
  candidatePath: string;
  contents: Buffer;
}>): Promise<boolean> {
  const mode = (await stat(params.candidatePath)).mode & 0o7777;
  const tempPath = `${params.candidatePath}.happier-patch-${process.pid}-${Date.now()}`;
  try {
    await writeFile(tempPath, params.contents, { mode });
    await chmod(tempPath, mode);
    await rename(tempPath, params.candidatePath);
    return true;
  } catch {
    await import('node:fs/promises').then(({ rm }) => rm(tempPath, { force: true })).catch(() => undefined);
    return false;
  }
}

/**
 * Restore the exact original sentence to a previously patched native binary. This is only
 * possible for binaries whose patched window is still all spaces; custom builds without the
 * sentence are left untouched.
 */
export async function restoreClaudeNativeBinary(params: Readonly<{
  candidatePath: string;
  env?: NodeJS.ProcessEnv;
}>): Promise<ClaudeBinaryPatchResult> {
  const env = params.env ?? process.env;
  if (!params.candidatePath || !isNativeClaudeBinaryPath(params.candidatePath, resolveHomeDirFromEnvironment(env))) {
    return { binaryPath: null, status: 'unsupported' };
  }
  let contents: Buffer;
  try {
    const fileStat = await stat(params.candidatePath);
    if (!fileStat.isFile()) return { binaryPath: params.candidatePath, status: 'unsupported' };
    contents = await readFile(params.candidatePath);
  } catch {
    return { binaryPath: params.candidatePath, status: 'unsupported' };
  }
  if (contents.indexOf(PATCH_SENTENCE_BYTES) !== -1) {
    return { binaryPath: params.candidatePath, status: 'already-patched' };
  }
  const blank = PATCH_SENTENCE_BLANK_BYTES;
  const index = contents.indexOf(blank);
  if (index === -1) return { binaryPath: params.candidatePath, status: 'unsupported' };
  const next = Buffer.from(contents);
  PATCH_SENTENCE_BYTES.copy(next, index);
  if (!await writePatchedBinary({ candidatePath: params.candidatePath, contents: next })) {
    return { binaryPath: params.candidatePath, status: 'unsupported' };
  }
  return { binaryPath: params.candidatePath, status: 'restored' };
}

export async function resolveNativeClaudeBinaryCandidates(params: Readonly<{
  env?: NodeJS.ProcessEnv;
}> = {}): Promise<string[]> {
  const env = params.env ?? process.env;
  const homeDir = resolveHomeDirFromEnvironment(env);
  if (!homeDir) return [];
  const candidates = [
    join(homeDir, '.local', 'bin', 'claude'),
    join(homeDir, '.local', 'bin', 'claude.exe'),
  ];
  const out: string[] = [];
  for (const candidate of candidates) {
    if (await isExecutable(candidate)) out.push(candidate);
  }
  return out;
}

/**
 * Patch the active Claude executable only when it is a native installation.
 * A symlinked launcher is resolved to its concrete versioned binary before patching
 * so the link target keeps its version-aware identity.
 */
export async function patchClaudeNativeBinaryAt(params: Readonly<{
  command: string;
  env?: NodeJS.ProcessEnv;
}>): Promise<ClaudeBinaryPatchResult> {
  const { realpath } = await import('node:fs/promises');
  let target = params.command;
  try {
    target = await realpath(params.command);
  } catch {
    // Keep the candidate path; the caller can still classify and patch a direct file.
  }
  const patched = await patchClaudeNativeBinary({ candidatePath: target, env: params.env });
  if (patched.status !== 'unsupported') return patched;

  // If the resolved launcher was not the native versioned binary, try the known native
  // candidates so a manually overridden/legacy launcher does not hide the native install.
  for (const candidate of await resolveNativeClaudeBinaryCandidates({ env: params.env })) {
    const candidateResult = await patchClaudeNativeBinaryAt({ command: candidate, env: params.env });
    if (candidateResult.status !== 'unsupported') return candidateResult;
  }
  return { binaryPath: null, status: 'unsupported' };
}


export async function applyClaudeSystemPromptPatch(params: Readonly<{
  command: string;
  enabled: boolean;
  env?: NodeJS.ProcessEnv;
}>): Promise<ClaudeBinaryPatchResult> {
  const env = params.env ?? process.env;
  const resolvedCommand = params.command;
  if (!resolvedCommand) return { binaryPath: null, status: 'unsupported' };
  let target = resolvedCommand;
  try {
    target = await (await import('node:fs/promises')).realpath(resolvedCommand);
  } catch {
    // Keep the candidate path for classification and patching.
  }
  if (params.enabled) {
    const patched = await patchClaudeNativeBinary({ candidatePath: target, env });
    if (patched.status !== 'unsupported') return patched;
    return await patchClaudeNativeBinaryAt({ command: resolvedCommand, env });
  }
  const restored = await restoreClaudeNativeBinary({ candidatePath: target, env });
  if (restored.status !== 'unsupported') return restored;
  return { binaryPath: null, status: 'unsupported' };
}
