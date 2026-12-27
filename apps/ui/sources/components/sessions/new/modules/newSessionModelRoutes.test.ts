import { describe, expect, it } from 'vitest';

import type { ResolvedBackendCatalogEntry } from '@/agents/backendCatalog/getResolvedBackendCatalogEntries';
import type { AgentId } from '@/agents/catalog/catalog';
import { DEFAULT_PROFILES, getBuiltInProfile } from '@/sync/domains/profiles/profileUtils';
import type { AIBackendProfile } from '@/sync/domains/profiles/profileCompatibility';

import { resolveNewSessionModelRoutes } from './newSessionModelRoutes';

function entry(agentId: AgentId, title: string): ResolvedBackendCatalogEntry {
    return {
        target: { kind: 'builtInAgent', agentId },
        targetKey: `agent:${agentId}`,
        family: 'builtInAgent',
        providerAgentId: agentId,
        builtInAgentId: agentId,
        iconAgentId: agentId,
        title,
        subtitle: agentId,
    };
}

function codexProfile(id: string, name: string): AIBackendProfile {
    const template = getBuiltInProfile(DEFAULT_PROFILES[0]!.id)!;
    return {
        ...template,
        id,
        name,
        isBuiltIn: false,
        compatibility: { claude: false, codex: true },
        compatibilityByTargetKey: {},
        defaultEnabled: true,
    } as AIBackendProfile;
}

const entries = [entry('claude', 'Claude'), entry('codex', 'Codex')];
const profiles = [
    ...DEFAULT_PROFILES.map(({ id }) => getBuiltInProfile(id)!),
    codexProfile('work', 'Work'),
    codexProfile('open-models', 'Open models'),
];

describe('resolveNewSessionModelRoutes', () => {
    it('offers an engine once per custom profile and leaves engines without one on the account default', () => {
        const routes = resolveNewSessionModelRoutes({ entries, useProfiles: true, profiles });
        expect(routes.map((route) => [route.entry.targetKey, route.profileId, route.description])).toEqual([
            ['agent:claude', null, 'Claude'],
            ['agent:codex', 'work', 'Codex · Work'],
            ['agent:codex', 'open-models', 'Codex · Open models'],
        ]);
        expect(new Set(routes.map((route) => route.key)).size).toBe(3);
    });

    it('ignores disabled profiles, and every profile when profiles are turned off', () => {
        expect(resolveNewSessionModelRoutes({
            entries, useProfiles: true, profiles, profileEnabledById: { work: false },
        }).map((route) => route.profileId)).toEqual([null, 'open-models']);
        expect(resolveNewSessionModelRoutes({ entries, useProfiles: false, profiles })
            .map((route) => route.profileId)).toEqual([null, null]);
    });
});
