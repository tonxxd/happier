import type { AccountProfile } from '@happier-dev/protocol';

import type { DirectBrowseSourceOption } from '@/agents/registry/registryUiBehavior';
import { resolveConnectedServiceDisplayName } from '@/components/settings/connectedServices/model/resolveConnectedServiceDisplayName';
import { resolveConnectedServiceProfileLabel } from '@/sync/domains/connectedServices/connectedServiceProfilePreferences';
import type { Settings } from '@/sync/domains/settings/settings';
import { t } from '@/text';

type DirectBrowseSettings = Pick<Settings, 'connectedServicesProfileLabelByKey'> & Partial<Pick<Settings, 'profiles'>>;

function resolveCodexConnectedServiceOptions(params: Readonly<{
    profile: Pick<AccountProfile, 'connectedServicesV2'> | null | undefined;
    settings: DirectBrowseSettings;
}>): DirectBrowseSourceOption[] {
    const service = params.profile?.connectedServicesV2.find((entry) => entry.serviceId === 'openai-codex');
    if (!service || service.profiles.length === 0) return [];

    return service.profiles.map((profile) => ({
        key: `codex:connected-service:${service.serviceId}:${profile.profileId}`,
        label: t('directSessions.browseSourceCodexConnectedServices', {
            service: resolveConnectedServiceDisplayName(service.serviceId, t),
        }),
        detail: resolveConnectedServiceProfileLabel({
            labelsByKey: params.settings.connectedServicesProfileLabelByKey,
            serviceId: service.serviceId,
            profileId: profile.profileId,
        }) ?? profile.profileId,
        source: {
            kind: 'codexHome',
            home: 'connectedService',
            connectedServiceId: service.serviceId,
            connectedServiceProfileId: profile.profileId,
        },
    }));
}

// Only literal, non-secret absolute homes can be sent to the selected machine.
// Relative paths and shell expansions would resolve differently in the daemon.
function resolveProfileHomeOptions(settings: DirectBrowseSettings): DirectBrowseSourceOption[] {
    return (settings.profiles ?? []).flatMap((profile) => {
        const entries = profile.environmentVariables.filter((entry) => entry.name === 'CODEX_HOME');
        if (entries.length !== 1 || entries[0].isSecret === true) return [];
        const homePath = entries[0].value;
        if (homePath !== homePath.trim() || !/^(?:\/|[A-Za-z]:[\\/])/.test(homePath) || /[$\0]/.test(homePath)) return [];
        return [{
            key: `codex:profile-home:${profile.id}`,
            label: profile.name,
            detail: homePath,
            source: { kind: 'codexHome' as const, home: 'user' as const, homePath },
        }];
    });
}

export function resolveCodexBrowseSourceOptions(params: Readonly<{
    profile: Pick<AccountProfile, 'connectedServicesV2'> | null | undefined;
    settings: DirectBrowseSettings;
}>): readonly DirectBrowseSourceOption[] {
    const out: DirectBrowseSourceOption[] = [{
        key: 'codex:user',
        label: t('directSessions.browseSourceCodexUserHome'),
        source: { kind: 'codexHome', home: 'user' },
    }];

    out.push(...resolveCodexConnectedServiceOptions(params));
    out.push(...resolveProfileHomeOptions(params.settings));

    return out;
}
