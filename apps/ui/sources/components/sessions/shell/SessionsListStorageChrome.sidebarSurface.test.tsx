import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { renderScreen } from '@/dev/testkit';
import { installSessionShellCommonModuleMocks } from './sessionShellTestHelpers';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const routerState = vi.hoisted(() => ({
    push: vi.fn(),
}));

installSessionShellCommonModuleMocks({
    router: async () => ({
        useRouter: () => routerState,
    }),
});

vi.mock('@expo/vector-icons', () => ({
    Ionicons: 'Ionicons',
}));

vi.mock('@/components/sessions/shell/sessionListViewMenu', () => ({
    SessionListEmptyViewMenuButton: (props: Record<string, unknown>) =>
        React.createElement('SessionListEmptyViewMenuButton', props),
}));

vi.mock('@/components/ui/lists/Item', () => ({
    Item: (props: Record<string, unknown>) => React.createElement('Item', props),
}));

vi.mock('@/components/ui/lists/ItemGroup', () => ({
    ItemGroup: (props: Record<string, unknown> & { children?: React.ReactNode }) =>
        React.createElement('ItemGroup', props, props.children),
}));

function flattenStyle(style: unknown): Record<string, unknown> {
    if (Array.isArray(style)) {
        return Object.assign({}, ...style.map((entry) => flattenStyle(entry)));
    }
    if (style && typeof style === 'object') return style as Record<string, unknown>;
    return {};
}

describe('SessionsListStorageChrome sidebar surface', () => {
    it('renders the direct browse action without main-content ItemGroup constraints', async () => {
        const { SessionsListStorageChrome } = await import('./SessionsListStorageChrome');

        const screen = await renderScreen(
            <SessionsListStorageChrome
                directSessionsEnabled
                storageKind="direct"
                onSelectStorageKind={() => {}}
            />,
        );

        const itemGroups = screen.findAllByType('ItemGroup' as never);
        expect(itemGroups).toHaveLength(1);
        expect(itemGroups[0]?.props.constrainToContentWidth).toBe(false);

        const browseContainerStyle = flattenStyle(itemGroups[0]?.props.style);
        expect(browseContainerStyle.marginTop).toBe(-4);
        expect(browseContainerStyle.maxWidth).toBeUndefined();
        expect(browseContainerStyle.backgroundColor).toBeUndefined();

        const browseSurfaceStyle = flattenStyle(itemGroups[0]?.props.containerStyle);
        expect(browseSurfaceStyle.backgroundColor).toBe('transparent');
        expect(browseSurfaceStyle.boxShadow).toBe('none');
        expect(browseSurfaceStyle.shadowOpacity).toBe(0);
        expect(browseSurfaceStyle.elevation).toBe(0);
    });

    async function renderChrome(props: Readonly<{ enabled?: boolean; kind: 'persisted' | 'direct'; empty?: boolean }>) {
        const { SessionsListStorageChrome } = await import('./SessionsListStorageChrome');
        const onSelect = vi.fn();
        const screen = await renderScreen(
            <SessionsListStorageChrome
                directSessionsEnabled={props.enabled ?? true}
                storageKind={props.kind}
                onSelectStorageKind={onSelect}
                listHasNoControls={props.empty}
            />,
        );
        return { screen, onSelect, menu: () => screen.findAllByType('SessionListEmptyViewMenuButton' as never)[0] };
    }

    it('takes no space above a Happier list, nor when Direct sessions are off', async () => {
        expect((await renderChrome({ kind: 'persisted' })).screen.tree.toJSON()).toBeNull();
        expect((await renderChrome({ enabled: false, kind: 'persisted', empty: true })).screen.tree.toJSON()).toBeNull();
    });

    it('returns from Direct to Happier with one tap, also when the Direct list is empty', async () => {
        for (const empty of [false, true]) {
            const { screen, onSelect } = await renderChrome({ kind: 'direct', empty });
            await screen.pressByTestIdAsync('sessions-list-direct-filter');
            expect(onSelect).toHaveBeenCalledWith('persisted');
            expect(screen.findAllByType('Item' as never)[0]?.props.testID).toBe('direct-sessions-browse-button');
        }
    });

    it('still offers Direct sessions from an empty Happier list', async () => {
        const { menu, onSelect, screen } = await renderChrome({ kind: 'persisted', empty: true });
        expect(screen.findByTestId('sessions-list-direct-filter')).toBeNull();
        menu()?.props.directSessions.onShownChange(true);
        expect(onSelect).toHaveBeenCalledWith('direct');
    });
});
