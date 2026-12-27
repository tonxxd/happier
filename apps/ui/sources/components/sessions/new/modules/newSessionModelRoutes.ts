import type { ResolvedBackendCatalogEntry } from '@/agents/backendCatalog/getResolvedBackendCatalogEntries';
import {
    isProfileCompatibleWithBackendTarget,
    type AIBackendProfile,
} from '@/sync/domains/profiles/profileCompatibility';
import { isProfileEnabled } from '@/sync/domains/profiles/profileEnablement';
import { getBuiltInProfile } from '@/sync/domains/profiles/profileUtils';

/** One place a model can run: an engine, and the profile that configures it (if any). */
export type NewSessionModelRoute = Readonly<{
    key: string;
    entry: ResolvedBackendCatalogEntry;
    profileId: string | null;
    /** Human-readable origin, shown under each model and matched by search. */
    description: string;
}>;

/**
 * An engine the user configured through their own profiles is offered once per such profile, so
 * choosing a model also chooses the account behind it. Any other engine is offered as-is.
 * Built-in profiles are templates rather than configured accounts and never create a route.
 */
export function resolveNewSessionModelRoutes(params: Readonly<{
    entries: readonly ResolvedBackendCatalogEntry[];
    useProfiles: boolean;
    profiles: Iterable<AIBackendProfile>;
    profileEnabledById?: Readonly<Record<string, boolean>> | null;
}>): readonly NewSessionModelRoute[] {
    const profiles = params.useProfiles
        ? [...params.profiles].filter((profile) => (
            getBuiltInProfile(profile.id) === null && isProfileEnabled(profile, params.profileEnabledById)
        ))
        : [];

    return params.entries.flatMap((entry): NewSessionModelRoute[] => {
        const compatible = profiles.filter((profile) => isProfileCompatibleWithBackendTarget(profile, entry.target));
        if (compatible.length === 0) {
            return [{ key: entry.targetKey, entry, profileId: null, description: entry.title }];
        }
        return compatible.map((profile) => ({
            key: `${entry.targetKey}\x1f${profile.id}`,
            entry,
            profileId: profile.id,
            description: `${entry.title} · ${profile.name}`,
        }));
    });
}
