import * as React from 'react';
import { useUnistyles } from 'react-native-unistyles';
import { formatBadgeCount, type GitTabBadge } from '@/components/ui/navigation/tabBadge/tabBadgeModel';
import type { SessionMobileSurface } from '@/components/workspaceCockpit/session/sessionCockpitState';
import { useSessionCockpitTabDefinitions } from './bars/useSessionCockpitTabDefinitions';
import type { MobileBottomChromeModel } from './mobileBottomChromeTypes';
import { SystemTabBar } from './SystemTabBar';

type Props = Readonly<{
    model: Exclude<MobileBottomChromeModel, { kind: 'hidden' }>;
    openDetailsTabCount: number;
    hidden: boolean;
    onSurfacePress: (surface: SessionMobileSurface) => void;
}>;

type TabPresentation = Pick<React.ComponentProps<typeof SystemTabBar>, 'items' | 'selectedId' | 'onPress'>;

export function SystemMobileBottomChrome(props: Props) {
    const [presentation, setPresentation] = React.useState<TabPresentation | null>(null);
    const { theme } = useUnistyles();
    return <>
        <CockpitTabPresentation model={props.model} openDetailsTabCount={props.openDetailsTabCount} onPress={props.onSurfacePress} onPresentation={setPresentation} />
        {presentation ? <SystemTabBar {...presentation} hidden={props.hidden} tintColor={theme.colors.accent.blue} /> : null}
    </>;
}

function nativeBadge(badge: GitTabBadge | Readonly<{ kind: 'dot' }> | undefined): string | undefined {
    if (!badge) return undefined;
    if (badge.kind === 'dot') return '';
    if (badge.kind === 'count') return formatBadgeCount(badge.value);
    if (badge.added === 0 && badge.removed === 0) return formatBadgeCount(badge.modifiedCount, 999);
    return [badge.added > 0 ? `+${formatBadgeCount(badge.added, 999)}` : '', badge.removed > 0 ? `−${formatBadgeCount(badge.removed, 999)}` : ''].filter(Boolean).join(' ');
}

// Memoization prevents the presentation publication from re-running its producer.
const CockpitTabPresentation = React.memo(function CockpitTabPresentation(props: Readonly<{
    model: Extract<MobileBottomChromeModel, { kind: 'sessionCockpit' }>;
    openDetailsTabCount: number;
    onPress: (surface: SessionMobileSurface) => void;
    onPresentation: (presentation: TabPresentation) => void;
}>) {
    const tabs = useSessionCockpitTabDefinitions({
        sessionId: props.model.sessionId,
        terminalTabAvailable: props.model.terminalTabAvailable,
        openDetailsTabCount: props.openDetailsTabCount,
    });
    const onPress = React.useCallback((id: string) => {
        const tab = tabs.find(tab => tab.id === id);
        if (tab) props.onPress(tab.id);
    }, [props.onPress, tabs]);
    React.useLayoutEffect(() => {
        props.onPresentation({
            items: tabs.map(tab => ({ id: tab.id, title: tab.label, sfSymbol: tab.sfSymbol, badge: nativeBadge(tab.badge) })),
            selectedId: props.model.surface,
            onPress,
        });
    }, [tabs, onPress, props.model.surface, props.onPresentation]);
    return null;
});
