import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreen } from '@/dev/testkit';
import { installConnectionStatusControlCommonModuleMocks } from './connectionStatusControlTestHelpers';


(
    globalThis as typeof globalThis & {
        IS_REACT_ACT_ENVIRONMENT?: boolean;
    }
).IS_REACT_ACT_ENVIRONMENT = true;

const NO_MACHINE = {
    kind: 'no_machine',
    tone: 'attention',
    color: '#ff9900',
    isPulsing: false,
    statusLabelKey: 'status.actionRequired',
    machineLabelKey: 'newSession.noMachinesFound',
};
const HEALTHY = {
    kind: 'healthy',
    tone: 'positive',
    color: '#00ff00',
    isPulsing: false,
    statusLabelKey: 'status.connected',
    machineLabelKey: 'status.online',
};
const healthState = { current: NO_MACHINE };
beforeEach(() => { healthState.current = NO_MACHINE; });

installConnectionStatusControlCommonModuleMocks({
    reactNative: async () => {
        const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
        return createReactNativeWebMock({
            Platform: {
                OS: 'web',
                select: (options: { web?: unknown; default?: unknown; ios?: unknown; android?: unknown }) =>
                    options.web ?? options.default ?? options.ios ?? options.android,
            },
            View: 'View',
            Pressable: 'Pressable',
        });
    },
    unistyles: async () => {
        const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
        return createUnistylesMock({
            theme: {
                colors: {
                    status: {
                        connected: '#00ff00',
                        connecting: '#ffcc00',
                        actionRequired: '#ff9900',
                        disconnected: '#999999',
                        error: '#ff0000',
                        default: '#999999',
                    },
                    text: '#111111',
                    textSecondary: '#666666',
                },
            },
        });
    },
    text: async () => {
        const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
        return createTextModuleMock({ translate: (key) => key });
    },
    storage: async () => {
        const { createStorageModuleStub } = await import('@/dev/testkit/mocks/storage');
        return createStorageModuleStub({
            useSocketStatus: () => ({ status: 'connected' }),
            useSyncError: () => null,
            useLastSyncAt: () => null,
            useSettingMutable: () => [null, vi.fn()],
        });
    },
    router: async () => {
        const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
        return createExpoRouterMock({
            router: { replace: vi.fn(), push: vi.fn() },
        }).module;
    },
});

vi.mock('@expo/vector-icons', () => ({
    Ionicons: 'Ionicons',
}));

vi.mock('@/components/ui/text/Text', () => ({
    Text: (props: any) => React.createElement('Text', props, props.children),
}));

vi.mock('@/components/ui/status/StatusDot', () => ({
    StatusDot: 'StatusDot',
}));

vi.mock('@/components/ui/popover', () => ({
    Popover: () => null,
    PopoverScope: ({ children }: any) => React.createElement(React.Fragment, null, children),
}));

vi.mock('@/components/ui/overlays/FloatingOverlay', () => ({
    FloatingOverlay: ({ children }: any) => React.createElement(React.Fragment, null, children),
}));

vi.mock('@/sync/domains/server/serverConfig', () => ({
    getServerUrl: () => 'https://cloud.example.test',
}));

vi.mock('@/sync/domains/server/serverProfiles', () => ({
    areServerProfileIdentifiersEquivalent: (left: unknown, right: unknown) => String(left ?? '').trim() === String(right ?? '').trim(),
    getActiveServerId: () => 'srv-1',
    getServerProfileById: (id: string) =>
        id === 'srv-1'
            ? { id: 'srv-1', name: 'Happier Cloud', serverUrl: 'https://cloud.example.test' }
            : null,
    listServerProfiles: () => [{ id: 'srv-1', name: 'Happier Cloud', serverUrl: 'https://cloud.example.test' }],
    resolveServerProfileScopeId: (profile: { id: string; serverIdentityId?: string | null }) =>
        profile.serverIdentityId ?? profile.id,
    setActiveServerId: vi.fn(),
}));

vi.mock('@/auth/context/AuthContext', () => ({
    useAuth: () => ({ isAuthenticated: true, refreshFromActiveServer: vi.fn(async () => {}) }),
}));

vi.mock('@/auth/storage/tokenStorage', () => ({
    TokenStorage: { getCredentialsForServerUrl: vi.fn(async () => ({ token: 't', secret: 's' })) },
}));

vi.mock('@/sync/runtime/orchestration/connectionManager', () => ({
    switchConnectionToActiveServer: vi.fn(async () => {}),
}));

vi.mock('@/sync/domains/server/selection/serverSelectionResolver', () => ({
    listServerSelectionTargets: () => [],
}));

vi.mock('@/sync/domains/server/selection/serverSelectionResolution', () => ({
    resolveActiveServerSelectionFromRawSettings: () => ({ activeTarget: { kind: 'server', id: 'srv-1' } }),
}));

vi.mock('@/sync/domains/server/url/serverUrlDisplay', () => ({
    toServerUrlDisplay: (value: string) => value,
}));

vi.mock('@/components/navigation/connection/useConnectionTargetActions', () => ({
    useConnectionTargetActions: () => [],
}));

vi.mock('@/components/navigation/connection/ConnectionTargetList', () => ({
    ConnectionTargetList: () => null,
}));

vi.mock('@/components/settings/server/modals/ServerSwitchAuthPrompt', () => ({
    promptSignedOutServerSwitchConfirmation: vi.fn(async () => true),
}));

vi.mock('@/components/navigation/connectionStatus/useConnectionHealth', () => ({
    useConnectionHealth: () => healthState.current,
}));

describe('ConnectionStatusControl (label)', () => {
    it('shows only a dot in the phone header while everything is connected', async () => {
        healthState.current = HEALTHY;
        const { ConnectionStatusControl } = await import('./ConnectionStatusControl');

        const screen = await renderScreen(React.createElement(ConnectionStatusControl, { variant: 'header' }));
        expect(screen.getTextContent()).toBe('');
        expect(screen.findByType('StatusDot' as any).props.color).toBe('#00ff00');
        const trigger = screen.findByProps({ accessibilityRole: 'button' });
        expect(trigger.props.accessibilityLabel).toContain('status.connected');
        expect(trigger.props.accessibilityLabel).toContain('Happier Cloud');
    });

    it('names the problem in the phone header when something is wrong', async () => {
        const { ConnectionStatusControl } = await import('./ConnectionStatusControl');

        const screen = await renderScreen(React.createElement(ConnectionStatusControl, { variant: 'header' }));
        expect(screen.getTextContent()).toBe('status.actionRequired');
    });

    it('shows the active server name in the sidebar', async () => {
        const { ConnectionStatusControl } = await import('./ConnectionStatusControl');

        const screen = await renderScreen(React.createElement(ConnectionStatusControl, { variant: 'sidebar' }));
        expect(screen.getTextContent()).toContain('Happier Cloud');
    });

    it('uses a single-line tail ellipsis contract for long sidebar server labels', async () => {
        const { ConnectionStatusControl } = await import('./ConnectionStatusControl');

        const screen = await renderScreen(React.createElement(ConnectionStatusControl, { variant: 'sidebar' }));

        const trigger = screen.findByProps({ accessibilityRole: 'button' });
        expect(trigger.props.style).toMatchObject({
            flexShrink: 1,
            maxWidth: '100%',
            minWidth: 0,
        });
        expect(trigger.props.style.width).toBeUndefined();

        const label = screen.findByType('Text' as any);
        expect(label).toBeTruthy();
        expect(label!.props.numberOfLines).toBe(1);
        expect(label!.props.ellipsizeMode).toBe('tail');
        expect(label!.props.style).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    flexGrow: 0,
                    flexShrink: 1,
                    minWidth: 0,
                }),
            ]),
        );
    });

    it('uses the action-required status color when the server is connected but no machines are available', async () => {
        const { ConnectionStatusControl } = await import('./ConnectionStatusControl');

        const screen = await renderScreen(React.createElement(ConnectionStatusControl, { variant: 'header' }));

        const dot = screen.findByType('StatusDot' as any);
        expect(dot.props.color).toBe('#ff9900');
    });
});
