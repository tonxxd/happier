import { realpath } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

import { resolveClaudeConnectedServiceCandidatePersistedSessionFile } from '../connectedServices/resolveClaudeConnectedServiceCandidatePersistedSessionFile';
import { verifyResumeReachableClaude } from '../connectedServices/verifyResumeReachableClaude';
import {
  readRecordedClaudeDirectSessionSource,
  resolveClaudeDirectSessionFile,
} from '../directSessions/resolveClaudeDirectSessionFile';
import { resolveConfiguredClaudeConfigDir } from '../utils/resolveConfiguredClaudeConfigDir';
import { resolvePathForComparison } from '@/utils/path/normalizePathForComparison';

export type ClaudeForkSource = Readonly<{
  claudeSessionId: string;
  /** The parent's own transcript. Only ever read. */
  transcriptPath: string;
  /** The config home the child runs in: always the one the parent's launch resolves to. */
  configDir: string;
  /** Set when the child must be told its config home because the daemon's own environment names another. */
  pinConfigDir: boolean;
  projectId: string;
}>;

function readSafeClaudeSessionId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const id = value.trim();
  return id && !/[\\/]/.test(id) ? id : null;
}

function readDirectSession(metadata: Record<string, unknown>): Record<string, unknown> | null {
  const direct = metadata.directSessionV1;
  if (!direct || typeof direct !== 'object' || Array.isArray(direct)) return null;
  const record = direct as Record<string, unknown>;
  return record.providerId === undefined || record.providerId === 'claude' ? record : null;
}

export function readClaudeForkSessionId(metadata: Record<string, unknown>): string | null {
  return readSafeClaudeSessionId(metadata.claudeSessionId)
    ?? readSafeClaudeSessionId(readDirectSession(metadata)?.remoteSessionId);
}

async function resolveTranscriptPath(params: Readonly<{
  claudeSessionId: string;
  metadata: Record<string, unknown>;
  env: NodeJS.ProcessEnv;
}>): Promise<string | null> {
  const recorded = resolveClaudeConnectedServiceCandidatePersistedSessionFile({
    metadata: { ...params.metadata, claudeSessionId: params.claudeSessionId },
  });
  if (recorded) return recorded;

  const linked = readRecordedClaudeDirectSessionSource(
    readDirectSession(params.metadata),
    params.claudeSessionId,
    params.metadata.claudeSessionId,
  );
  if (linked) {
    const file = await resolveClaudeDirectSessionFile({
      source: linked,
      env: params.env,
      remoteSessionId: params.claudeSessionId,
      lookup: 'recorded-project',
    });
    if (file) return file.filePath;
  }

  const reachable = await verifyResumeReachableClaude({
    vendorResumeId: params.claudeSessionId,
    processEnv: params.env,
    targetStrict: true,
  });
  return reachable.ok ? reachable.resolvedPath : null;
}

/** Null means Claude has no transcript on this machine to fork. */
export async function resolveClaudeForkSource(params: Readonly<{
  metadata: Record<string, unknown>;
  /** The environment the parent's own launch resolves to, connected account included. */
  env: NodeJS.ProcessEnv;
  usesConnectedAccount: boolean;
}>): Promise<ClaudeForkSource | null> {
  const claudeSessionId = readClaudeForkSessionId(params.metadata);
  if (!claudeSessionId) return null;
  const transcriptPath = await resolveTranscriptPath({ claudeSessionId, metadata: params.metadata, env: params.env });
  if (!transcriptPath) return null;

  const projectId = basename(dirname(transcriptPath));
  const launchConfigDir = resolve(resolveConfiguredClaudeConfigDir({ env: params.env }));
  // A connected account owns its home, so the child's transcript goes there even
  // when the parent's file was recorded through another path to the same store.
  if (params.usesConnectedAccount) {
    return { claudeSessionId, transcriptPath, configDir: launchConfigDir, pinConfigDir: false, projectId };
  }

  const recordedConfigDir = dirname(dirname(dirname(transcriptPath)));
  const [recordedRoot, launchRoot] = await Promise.all([
    resolvePathForComparison(recordedConfigDir),
    resolvePathForComparison(launchConfigDir),
  ]);
  const sameHome = recordedRoot === launchRoot;
  return {
    claudeSessionId,
    transcriptPath,
    configDir: sameHome ? launchConfigDir : recordedConfigDir,
    pinConfigDir: !sameHome,
    projectId,
  };
}

/** Where Claude reads the child's transcript from. Follows a shared `projects` link to its real store. */
export async function resolveClaudeForkProjectDir(source: ClaudeForkSource): Promise<string> {
  const projectsDir = join(source.configDir, 'projects');
  const projectsRoot = await realpath(projectsDir).catch(() => projectsDir);
  return join(projectsRoot, source.projectId);
}
