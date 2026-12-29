import * as React from 'react';
import { View } from 'react-native';
import { usePathname } from 'expo-router';
import { useIsFocused } from 'expo-router/build/react-navigation/native/index';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { SessionGettingStartedGuidance } from '@/components/sessions/guidance/SessionGettingStartedGuidance';
import { useSessionListStorageKind } from '@/components/sessions/model/useSessionListStorageKind';
import { SessionsListStorageChrome } from '@/components/sessions/shell/SessionsListStorageChrome';
import {
    useVisibleSessionListPaneState,
    type VisibleSessionListViewDataOptions,
} from '@/hooks/session/useVisibleSessionListViewData';
import { HiddenInactiveSessionsEmptyState } from '@/components/sessions/guidance/HiddenInactiveSessionsEmptyState';
import { SessionsListContent } from '@/components/sessions/shell/SessionsList';
import { ActivitySpinner, HERO_SPINNER_SIZE } from '@/components/ui/feedback/ActivitySpinner';
import { readSessionIdFromPathname } from '@/components/sessions/shell/readSessionIdFromPathname';
import {
    resolvePhoneRootSessionListSurfaceDataActive,
    resolveSessionListSurfaceOwnership,
    SESSION_LIST_SURFACE_OWNER_PHONE_ROOT,
} from '@/components/sessions/shell/surface/sessionListSurfaceOwnership';
import { useSurfaceAnchorPathname } from '@/components/sessions/shell/surface/sessionSurfaceAnchorPathname';
import {
    areRetainedSessionListPaneStatesEqual,
    readRetainedSessionListPaneSnapshot,
    retainSessionListPaneSnapshot,
    updateRetainedSessionListPaneActiveSessionId,
    useSessionListPaneSourceScopeKey,
} from '@/components/sessions/shell/surface/sessionListPaneRetention';
import { useNewSessionDraftProjections } from '@/components/sessions/shell/NewSessionDraftsSection';
import { LeavingFoot } from '@/components/sessions/keepOrLetGo/LeavingFoot';
import { LeavingSessionsProvider } from '@/components/sessions/keepOrLetGo/leavingSessionsView';

const stylesheet = StyleSheet.create((theme) => ({
    container: {
        flex: 1,
        backgroundColor: theme.colors.background.canvas,
    },
    loadingContainerWrapper: {
        flex: 1,
        flexBasis: 0,
        flexGrow: 1,
        backgroundColor: theme.colors.background.canvas,
    },
    loadingContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingBottom: 32,
    },
    emptyStateContainer: {
        flex: 1,
        flexBasis: 0,
        flexGrow: 1,
        flexDirection: 'column',
        backgroundColor: theme.colors.background.canvas,
    },
    emptyStateContentContainer: {
        flex: 1,
        flexBasis: 0,
        flexGrow: 1,
    },
}));

type SessionsListWrapperProps = Readonly<{
    pathname?: string;
    surfaceRoutePathname?: string;
}>;

type SessionsListPaneState = ReturnType<typeof useVisibleSessionListPaneState>;

const EMPTY_SESSIONS_LIST_PANE_STATE: SessionsListPaneState = Object.freeze({
    sessionListViewData: null,
    visibleSessionCount: 0,
    hasHiddenInactiveSessions: false,
});

export const SessionsListWrapper = React.memo((props: SessionsListWrapperProps) => {
    if (props.pathname !== undefined) {
        return (
            <RouteBoundSessionsListWrapperContent
                pathname={props.pathname}
                surfaceRoutePathname={props.surfaceRoutePathname}
            />
        );
    }
    return <RouteBoundSessionsListWrapperContent />;
});

const RouteBoundSessionsListWrapperContent = React.memo((props: SessionsListWrapperProps) => {
    const routePathname = usePathname();
    // The foreground surface route is the anchor, not the raw pathname: an overlay route such as
    // /new is shown *over* the current screen, so the list must keep the route it was showing.
    const anchorPathname = useSurfaceAnchorPathname(routePathname);
    return (
        <SessionsListWrapperContent
            pathname={props.pathname ?? routePathname}
            surfaceRoutePathname={props.surfaceRoutePathname ?? anchorPathname}
        />
    );
});

const ActiveSessionsListPaneStateSubscriber = React.memo((props: Readonly<{
    storageKind: Parameters<typeof useVisibleSessionListPaneState>[0];
    options: VisibleSessionListViewDataOptions;
    onPaneState: (paneState: SessionsListPaneState) => void;
}>) => {
    const paneState = useVisibleSessionListPaneState(props.storageKind, props.options);

    React.useLayoutEffect(() => {
        props.onPaneState(paneState);
    }, [paneState, props.onPaneState]);

    return null;
});

const SessionsListWrapperContent = React.memo((props: { pathname: string; surfaceRoutePathname: string }) => {
    const { theme } = useUnistyles();
    const isFocused = useIsFocused();
    const { directSessionsEnabled, storageKind: activeTab, storageFilter: storageKind, setStorageKind } = useSessionListStorageKind();
    const newSessionDrafts = useNewSessionDraftProjections();
    const pathname = props.pathname;
    const surfaceRoutePathname = props.surfaceRoutePathname;
    const sourceScopeKey = useSessionListPaneSourceScopeKey();
    // The live route, NOT `props.pathname`: the phone tab renders this wrapper with a hard-coded
    // `/` so it always represents the root list, and the surface route is the anchor BEHIND any
    // overlay — so neither prop ever names the overlay that is actually open. Used only to answer
    // "is an overlay up", which is what keeps a blurred-but-visible list data-active.
    const liveRoutePathname = usePathname();
    const surfaceOwnership = React.useMemo(
        () => resolveSessionListSurfaceOwnership({
            ownerKey: SESSION_LIST_SURFACE_OWNER_PHONE_ROOT,
            interactiveOwnerKey: SESSION_LIST_SURFACE_OWNER_PHONE_ROOT,
            visible: true,
            dataActive: resolvePhoneRootSessionListSurfaceDataActive({
                surfaceRoutePathname,
                routePathname: liveRoutePathname,
                isFocused,
            }),
        }),
        [isFocused, liveRoutePathname, surfaceRoutePathname],
    );
    const routeActiveSessionId = React.useMemo(() => readSessionIdFromPathname(pathname), [pathname]);
    const foregroundRouteSessionId = React.useMemo(
        () => readSessionIdFromPathname(surfaceRoutePathname),
        [surfaceRoutePathname],
    );
    // The list a pane state belongs to is part of the state: two empty lists hold equal content, and
    // switching between them must still render the one now selected.
    const [ownedPaneState, setOwnedPaneState] = React.useState<Readonly<{
        paneState: SessionsListPaneState;
        storageKind: typeof storageKind | null;
        sourceScopeKey: string | null;
    }>>({ paneState: EMPTY_SESSIONS_LIST_PANE_STATE, storageKind: null, sourceScopeKey: null });
    const paneState = ownedPaneState.paneState;
    const handlePaneState = React.useCallback((nextPaneState: SessionsListPaneState) => {
        retainSessionListPaneSnapshot({
            activeSessionId: routeActiveSessionId,
            paneState: nextPaneState,
            pathname,
            sourceScopeKey,
            storageKind,
        });
        setOwnedPaneState((current) => (
            current.storageKind === storageKind
            && current.sourceScopeKey === sourceScopeKey
            && areRetainedSessionListPaneStatesEqual(current.paneState, nextPaneState)
                ? current
                : { paneState: nextPaneState, storageKind, sourceScopeKey }
        ));
    }, [pathname, routeActiveSessionId, sourceScopeKey, storageKind]);
    React.useEffect(() => {
        if (surfaceOwnership.dataActive) return;
        if (
            ownedPaneState.storageKind === storageKind
            && ownedPaneState.sourceScopeKey === sourceScopeKey
        ) {
            retainSessionListPaneSnapshot({
                activeSessionId: foregroundRouteSessionId,
                paneState,
                pathname,
                sourceScopeKey,
                storageKind,
            });
        }
        updateRetainedSessionListPaneActiveSessionId({ pathname, sourceScopeKey, storageKind }, foregroundRouteSessionId);
    }, [foregroundRouteSessionId, ownedPaneState, paneState, pathname, sourceScopeKey, storageKind, surfaceOwnership.dataActive]);
    const retainedPaneStateForActivationCandidate = surfaceOwnership.dataActive
        ? readRetainedSessionListPaneSnapshot({ pathname, sourceScopeKey, storageKind })
        : null;
    const retainedPaneStateForActivation = retainedPaneStateForActivationCandidate;
    const paneStateMatchesSource = ownedPaneState.sourceScopeKey === null
        || ownedPaneState.sourceScopeKey === sourceScopeKey;
    const paneStateMatchesStorageKind = ownedPaneState.storageKind === null
        || ownedPaneState.storageKind === storageKind;
    const previousSurfaceDataActiveRef = React.useRef(surfaceOwnership.dataActive);
    const isReactivatingRetainedSurface = surfaceOwnership.dataActive
        && previousSurfaceDataActiveRef.current === false;
    React.useLayoutEffect(() => {
        previousSurfaceDataActiveRef.current = surfaceOwnership.dataActive;
    }, [surfaceOwnership.dataActive]);
    const shouldSeedRetainedSessionListViewData = retainedPaneStateForActivation !== null
        && (
            !paneStateMatchesStorageKind
            || !paneStateMatchesSource
            || paneState.sessionListViewData === null
            || (isReactivatingRetainedSurface && paneStateMatchesStorageKind && paneStateMatchesSource)
        );
    const paneStateOptions = React.useMemo<VisibleSessionListViewDataOptions>(() => {
        const retainedSessionListViewData = shouldSeedRetainedSessionListViewData
            ? retainedPaneStateForActivation?.paneState.sessionListViewData ?? null
            : null;
        return {
            activeSessionId: routeActiveSessionId ?? retainedPaneStateForActivation?.activeSessionId ?? null,
            ...(retainedSessionListViewData
                ? { retainedSessionListViewData }
                : {}),
            sessionListSurfaceDataActive: true,
        };
    }, [retainedPaneStateForActivation, routeActiveSessionId, shouldSeedRetainedSessionListViewData]);
    const retainedDisplayPaneState = !surfaceOwnership.dataActive
        ? readRetainedSessionListPaneSnapshot({ pathname, sourceScopeKey, storageKind })?.paneState ?? null
        : null;
    const displayPaneState = retainedDisplayPaneState
        ?? (paneStateMatchesStorageKind && paneStateMatchesSource ? paneState : EMPTY_SESSIONS_LIST_PANE_STATE);
    const { sessionListViewData, visibleSessionCount, hasHiddenInactiveSessions } = displayPaneState;
    const styles = stylesheet;
    // Drafts alone still show the list, which brings its own search row and view options.
    const listIsEmpty = sessionListViewData !== null && visibleSessionCount === 0 && newSessionDrafts.length === 0;
    const storageChrome = (
        <SessionsListStorageChrome
            directSessionsEnabled={directSessionsEnabled}
            storageKind={activeTab}
            onSelectStorageKind={setStorageKind}
            listHasNoControls={listIsEmpty}
        />
    );
    const sessionListContent = React.useMemo(
        () => (
            <SessionsListContent
                storageKind={storageKind}
                data={sessionListViewData}
                pathname={pathname}
                surfaceOwnership={surfaceOwnership}
            />
        ),
        [pathname, sessionListViewData, storageKind, surfaceOwnership],
    );

    if (!surfaceOwnership.visible) {
        return <View style={styles.container} />;
    }

    let content: React.ReactNode;
    if (sessionListViewData === null) {
        content = (
            <View style={styles.container}>
                {storageChrome}
                <View style={styles.loadingContainerWrapper}>
                    <View style={styles.loadingContainer}>
                        <ActivitySpinner size={HERO_SPINNER_SIZE} color={theme.colors.text.secondary} />
                    </View>
                </View>
            </View>
        );
    } else if (listIsEmpty) {
        content = (
            <View style={styles.container}>
                {storageChrome}
                <View style={styles.emptyStateContainer}>
                    <View style={styles.emptyStateContentContainer}>
                        {hasHiddenInactiveSessions ? (
                            <HiddenInactiveSessionsEmptyState />
                        ) : (
                            <SessionGettingStartedGuidance variant="phone" />
                        )}
                    </View>
                </View>
                <LeavingFoot />
            </View>
        );
    } else {
        content = (
            <View style={styles.container}>
                {storageChrome}
                {sessionListContent}
                <LeavingFoot />
            </View>
        );
    }

    // The leaving foot sits below the list, never inside it, so it stays put while the list scrolls
    // and its arrival never shifts a row. Only the Happier (cloud) tab has sessions that leave.
    return (
        <LeavingSessionsProvider enabled={activeTab === 'persisted'}>
            {surfaceOwnership.dataActive ? (
                <ActiveSessionsListPaneStateSubscriber
                    storageKind={storageKind}
                    options={paneStateOptions}
                    onPaneState={handlePaneState}
                />
            ) : null}
            {content}
        </LeavingSessionsProvider>
    );
});
