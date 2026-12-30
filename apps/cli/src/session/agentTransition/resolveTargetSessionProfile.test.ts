import { AIBackendProfileSchema, type BackendTargetRefV1 } from '@happier-dev/protocol';
import { describe, expect, it } from 'vitest';

import { resolveTargetSessionProfile } from './resolveTargetSessionProfile';

const claude: BackendTargetRefV1 = { kind: 'builtInAgent', agentId: 'claude' };
const codex: BackendTargetRefV1 = { kind: 'builtInAgent', agentId: 'codex' };
const custom: BackendTargetRefV1 = { kind: 'configuredAcpBackend', backendId: 'router' };
const profile = (id: string, targets: Record<string, boolean>) => AIBackendProfileSchema.parse({ id, name: id, compatibilityByTargetKey: targets });
const customProfiles = [
  profile('codex-only', { 'agent:claude': false, 'agent:codex': true, 'agent:customAcp': false }),
  profile('router-only', { 'agent:claude': false, 'agent:codex': false, 'acpBackend:router': true }),
  profile('everyone', {}),
];
const move = (metadata: Record<string, unknown>, source: BackendTargetRefV1, target: BackendTargetRefV1) => ({
  ...metadata,
  ...resolveTargetSessionProfile({ metadata, source, target, customProfiles }),
});

describe('resolveTargetSessionProfile', () => {
  it.each([['codex-only', codex], ['router-only', custom]] as const)('sets %s aside for an Agent it excludes and gives it back', (profileId, home) => {
    const away = move({ profileId }, home, claude);
    expect(away.profileId).toBeNull();
    expect(move(away, claude, home).profileId).toBe(profileId);
  });

  it('keeps a profile the arriving Agent can use', () => {
    expect(move({ profileId: 'everyone' }, codex, claude).profileId).toBe('everyone');
  });

  it('leaves a Session without a profile alone', () => {
    expect(resolveTargetSessionProfile({ metadata: {}, source: claude, target: codex, customProfiles })).toEqual({});
  });

  it('does not bring back a profile that was deleted meanwhile', () => {
    const away = move({ profileId: 'codex-only' }, codex, claude);
    expect(resolveTargetSessionProfile({ metadata: away, source: claude, target: codex, customProfiles: [] }).profileId).toBeUndefined();
  });

  describe('with a default profile for the arriving Agent', () => {
    const withDefault = (metadata: Record<string, unknown>, profileId: string, source: BackendTargetRefV1 = claude, target: BackendTargetRefV1 = codex) => resolveTargetSessionProfile({
      metadata, source, target, customProfiles, accountSettings: { defaultProfileIdByBackendTargetV1: { 'agent:codex': profileId } },
    }).profileId;

    it('uses it when the Session has no profile that Agent can use', () => {
      expect(withDefault({}, 'codex-only')).toBe('codex-only');
      expect(withDefault({ profileId: 'router-only' }, 'codex-only', custom)).toBe('codex-only');
    });

    it('prefers the profile the Session already has or had for that Agent', () => {
      expect(withDefault({ profileId: 'everyone' }, 'codex-only')).toBe('everyone');
      expect(withDefault({ profileIdByBackendTargetV1: { 'agent:codex': 'everyone' } }, 'codex-only')).toBe('everyone');
    });

    it('ignores one that Agent cannot use, that is gone, or that is for another Agent', () => {
      expect(withDefault({}, 'router-only')).toBeUndefined();
      expect(withDefault({}, 'deleted')).toBeUndefined();
      expect(withDefault({}, 'codex-only', codex, claude)).toBeUndefined();
    });
  });
});
