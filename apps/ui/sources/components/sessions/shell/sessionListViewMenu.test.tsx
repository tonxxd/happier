import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { renderScreen } from '@/dev/testkit';
import { installSessionShellCommonModuleMocks } from './sessionShellTestHelpers';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

installSessionShellCommonModuleMocks({});
vi.mock('@/components/ui/forms/dropdown/DropdownMenu', () => ({
    DropdownMenu: (props: Record<string, unknown>) => React.createElement('DropdownMenu', props),
}));

type Item = Readonly<{ id: string; testID?: string; rightElement?: unknown }>;

async function renderMenu(directSessions?: { shown: boolean; onShownChange: (shown: boolean) => void }) {
    const { SessionListViewMenuButton } = await import('./sessionListViewMenu');
    const screen = await renderScreen(
        <SessionListViewMenuButton
            folderViewMode="off"
            onFolderViewModeChange={() => {}}
            orderingMode="custom"
            onOrderingModeChange={() => {}}
            folderSortMode="mixed"
            onFolderSortModeChange={() => {}}
            hideInactiveSessions={false}
            onHideInactiveSessionsChange={() => {}}
            directSessions={directSessions}
        />,
    );
    const menu = screen.findByType('DropdownMenu' as never);
    const item = (menu.props.items as Item[]).find((entry) => entry.testID === 'session-list-show-direct-sessions');
    return { item, select: () => menu.props.onSelect(item?.id) };
}

describe('SessionListViewMenuButton', () => {
    it('switches the list to Direct sessions and back', async () => {
        const onShownChange = vi.fn();
        const happier = await renderMenu({ shown: false, onShownChange });
        expect(happier.item?.rightElement).toBeNull();
        happier.select();
        expect(onShownChange).toHaveBeenLastCalledWith(true);

        const direct = await renderMenu({ shown: true, onShownChange });
        expect(direct.item?.rightElement).toBeTruthy();
        direct.select();
        expect(onShownChange).toHaveBeenLastCalledWith(false);
    });

    it('does not mention Direct sessions when they are off', async () => {
        expect((await renderMenu()).item).toBeUndefined();
    });
});
