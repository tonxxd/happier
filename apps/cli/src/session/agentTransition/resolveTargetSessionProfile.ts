import {
  buildBackendTargetKey,
  isProfileCompatibleWithBackendTarget,
  resolveBackendProfile,
  type AIBackendProfile,
  type BackendTargetRefV1,
} from '@happier-dev/protocol';

export const PROFILE_BY_BACKEND_TARGET_METADATA_KEY = 'profileIdByBackendTargetV1';
export const DEFAULT_PROFILE_BY_BACKEND_TARGET_SETTING_KEY = 'defaultProfileIdByBackendTargetV1';

function readProfileId(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function readProfileIdsByTarget(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? { ...value } : {};
}

/**
 * The profile a Session runs under once another Agent takes over.
 *
 * A profile the arriving Agent cannot use would refuse its start and strand the Session, so it is
 * set aside and remembered for the Agent that had it. That Agent gets it back when it returns.
 * An Agent the Session has no usable profile for starts on the account's default for it, if any.
 */
export function resolveTargetSessionProfile(params: Readonly<{
  metadata: Record<string, unknown>;
  source: BackendTargetRefV1;
  target: BackendTargetRefV1;
  customProfiles: ReadonlyArray<AIBackendProfile>;
  accountSettings?: Readonly<Record<string, unknown>>;
}>): Record<string, unknown> {
  const stored = params.metadata[PROFILE_BY_BACKEND_TARGET_METADATA_KEY];
  const remembered = readProfileIdsByTarget(stored);
  const compatibility = (profileId: string): 'compatible' | 'incompatible' | 'unknown' => {
    const resolved = resolveBackendProfile({ query: profileId, customProfiles: params.customProfiles });
    if (!resolved.ok) return 'unknown';
    return isProfileCompatibleWithBackendTarget(resolved.profile, params.target) ? 'compatible' : 'incompatible';
  };

  const current = readProfileId(params.metadata.profileId);
  const targetKey = buildBackendTargetKey(params.target);
  const returning = readProfileId(remembered[targetKey]);
  const byDefault = readProfileId(readProfileIdsByTarget(params.accountSettings?.[DEFAULT_PROFILE_BY_BACKEND_TARGET_SETTING_KEY])[targetKey]);
  const sourceKey = buildBackendTargetKey(params.source);
  if (current) remembered[sourceKey] = current;
  else delete remembered[sourceKey];

  // A current profile nobody can find any more is kept, so the start still names it in its error.
  const next = returning && compatibility(returning) === 'compatible'
    ? returning
    : current && compatibility(current) !== 'incompatible'
      ? current
      : byDefault && compatibility(byDefault) === 'compatible' ? byDefault : null;
  return {
    ...(current || next ? { profileId: next } : {}),
    ...(Object.keys(remembered).length > 0 || stored !== undefined ? { [PROFILE_BY_BACKEND_TARGET_METADATA_KEY]: remembered } : {}),
  };
}
