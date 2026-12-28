import type { SessionForkPoint } from '@happier-dev/protocol';

import { buildNewSessionSourceContextNavigation } from '@/components/sessions/new/navigation/newSessionSourceContextNavigation';
import { resolveUnchosenSessionAccount } from '@/components/sessions/new/modules/connectedServicesNewSessionBindings';
import { getAgentCore, resolveAgentIdFromFlavor } from '@/agents/catalog/catalog';
import { storage } from '@/sync/domains/state/storage';
import {
    resolveSessionForkStrategyAvailability,
    type SessionForkSupportSource,
} from '@/sync/domains/sessionFork/forkUiSupport';
import type { SessionForkOperationRoute } from '@/sync/domains/sessionFork/sessionForkStrategy';
import {
    resolveSessionForkReplayOptions,
    type SessionForkReplaySettingsSource,
} from '@/sync/domains/sessionFork/resolveSessionForkReplayOptions';

import {
    openSessionForkStrategyModal,
    type OpenSessionForkStrategyModalParams,
} from './openSessionForkStrategyModal';

export type OpenSessionForkStrategyFlowParams = Readonly<{
    sessionId: string;
    /** The interaction-derived fork source; a read-only transcript supplies null. */
    forkSupportSource: SessionForkSupportSource | null | undefined;
    serverId: string | null;
    machineId: string | null;
    forkPoint: SessionForkPoint;
    settings: SessionForkReplaySettingsSource | null | undefined;
    replayEnabled: boolean | null | undefined;
    executionRunsEnabled: boolean;
    /**
     * The caller's already-resolved `sessions.agentSwitching` decision for THIS
     * Session's server. Required, not optional: source-context continuation is
     * the switching capability reached from the fork surface, and an omitted
     * decision is how the second entry point escaped the gate in the first place.
     */
    agentSwitchingEnabled: boolean;
    restoredDraftText?: string | null;
    sourceMessageId?: string | null;
    sourcePreview?: string | null;
    writeForkInitialPrompt?: boolean;
    /** A route already chosen by the tap that opened the flow (a notice's one-tap action). */
    initialRoute?: SessionForkOperationRoute | null;
    navigateToSession: (childSessionId: string, options?: Readonly<{ serverId?: string }>) => void | Promise<void>;
    navigateToNewSession: (
        route: Readonly<{ pathname: '/new'; params: Readonly<Record<string, string>> }>,
    ) => void;
}>;

function isChildLaunchIncompleteWithoutNewSession(sessionId: string): boolean {
    const state = storage.getState();
    const metadata = state.sessions[sessionId]?.metadata;
    if (!metadata) return false;
    if (metadata.profileId) return true;
    const agentId = resolveAgentIdFromFlavor(metadata.flavor);
    return agentId !== null && resolveUnchosenSessionAccount({
        sessionMetadata: metadata,
        agentId,
        agentCore: getAgentCore(agentId),
        accountProfileConnectedServicesV2: state.profile.connectedServicesV2,
        settings: state.settings,
        // New Session applies the real gates; a pool in the Account is enough to send the reader there.
        connectedServicesFeatureEnabled: true,
        accountGroupsFeatureEnabled: true,
    }) !== null;
}

/**
 * The single UI entry into forking. Every fork surface — the Session header, the
 * Session info screen and a transcript message — routes through here, so no
 * surface can commit a fork before the user has chosen a strategy.
 *
 * Returns the modal id, or `null` when this Session/cutoff offers no route at
 * all — not merely no *usable* one — or when the source went straight to
 * New Session because the child would start without its profile or account. A route the user cannot take today is still
 * a route the modal explains: an Agent without native fork opens the modal with
 * the Native card disabled and its reason shown, rather than leaving the reader
 * with an affordance that does nothing or no affordance at all.
 */
export function openSessionForkStrategyFlow(params: OpenSessionForkStrategyFlowParams): string | null {
    const availability = resolveSessionForkStrategyAvailability({
        session: params.forkSupportSource,
        forkPoint: params.forkPoint,
        replayEnabled: params.replayEnabled,
        agentSwitchingEnabled: params.agentSwitchingEnabled,
    });
    if (!availability.native && !availability.replay && !availability.configure) return null;

    const configureNewSession = !availability.configure ? null : () => {
        // Read the Session at the moment the user chooses Configure, so the
        // seed reflects current configuration rather than menu-open state.
        const session = storage.getState().sessions[params.sessionId] ?? null;
        if (!session) return;
        params.navigateToNewSession(buildNewSessionSourceContextNavigation({
            session,
            sourceSessionId: params.sessionId,
            forkPoint: params.forkPoint,
            serverId: params.serverId,
            machineId: params.machineId,
            restoredDraftText: params.restoredDraftText ?? null,
        }));
    };

    // Replay copies the source's account but not everything its launch had, and a child
    // cannot change either before its first turn. New Session is the route that
    // keeps a profile, and that gives an account to a source that never had one.
    // A native child instead starts exactly like its parent, on a daemon that says so.
    const nativeKeepsLaunch = availability.native && params.machineId !== null
        && storage.getState().machines[params.machineId]?.metadata?.daemonNativeForkKeepsLaunchSupported === true;
    if (configureNewSession && !nativeKeepsLaunch && isChildLaunchIncompleteWithoutNewSession(params.sessionId)) {
        configureNewSession();
        return null;
    }

    const replayOptions = resolveSessionForkReplayOptions({
        settings: params.settings,
        executionRunsEnabled: params.executionRunsEnabled,
    });

    const modalParams: OpenSessionForkStrategyModalParams = {
        availability,
        sourcePreview: params.sourcePreview ?? null,
        request: {
            parentSessionId: params.sessionId,
            serverId: params.serverId,
            machineId: params.machineId,
            forkPoint: params.forkPoint,
            restoredDraftText: params.restoredDraftText ?? null,
            sourceMessageId: params.sourceMessageId ?? null,
            writeForkInitialPrompt: params.writeForkInitialPrompt === true,
            ...replayOptions,
        },
        navigate: params.navigateToSession,
        initialRoute: params.initialRoute ?? null,
        // Configure new Session is the one route here that continues this
        // conversation with another Agent. The decision is not re-derived here:
        // `availability.configure` IS the caller's `sessions.agentSwitching`
        // decision, resolved beside Native and Replay so this flow and the entry
        // points that decide whether to render an affordance at all can never
        // disagree about how many routes exist.
        configureNewSession,
    };

    return openSessionForkStrategyModal(modalParams);
}
