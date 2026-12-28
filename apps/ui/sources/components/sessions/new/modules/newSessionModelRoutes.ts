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
 *
 * Profiles and connected accounts belong to the user, not to a computer. Once any engine has one,
 * only such engines are offered, so the list is the same on every computer. Without any, the list
 * is what is installed on the selected computer. The engine in use is always listed.
 */
export function resolveNewSessionModelRoutes(params: Readonly<{
    entries: readonly ResolvedBackendCatalogEntry[];
    useProfiles: boolean;
    profiles: Iterable<AIBackendProfile>;
    profileEnabledById?: Readonly<Record<string, boolean>> | null;
    selectedBackendTargetKey?: string | null;
    isInstalled?: (entry: ResolvedBackendCatalogEntry) => boolean;
    hasConnectedAccount?: (entry: ResolvedBackendCatalogEntry) => boolean;
}>): readonly NewSessionModelRoute[] {
    const profiles = params.useProfiles
        ? [...params.profiles].filter((profile) => (
            getBuiltInProfile(profile.id) === null && isProfileEnabled(profile, params.profileEnabledById)
        ))
        : [];

    const candidates = params.entries.map((entry) => ({
        entry,
        compatible: profiles.filter((profile) => isProfileCompatibleWithBackendTarget(profile, entry.target)),
    }));
    const isConfigured = ({ entry, compatible }: typeof candidates[number]) => (
        compatible.length > 0 || (params.hasConnectedAccount?.(entry) ?? true)
    );
    const anyConfigured = candidates.some(isConfigured);
    const offered = candidates.filter((candidate) => (
        candidate.entry.targetKey === params.selectedBackendTargetKey
        || (anyConfigured ? isConfigured(candidate) : (params.isInstalled?.(candidate.entry) ?? true))
    ));

    return offered.flatMap(({ entry, compatible }): NewSessionModelRoute[] => {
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
