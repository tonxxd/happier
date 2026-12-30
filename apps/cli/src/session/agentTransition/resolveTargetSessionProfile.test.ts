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
});
