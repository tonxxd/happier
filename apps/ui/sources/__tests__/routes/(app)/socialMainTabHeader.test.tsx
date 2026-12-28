import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { renderScreen } from '@/dev/testkit';
import { installNavigationShellCommonModuleMocks } from '@/components/navigation/shell/navigationShellTestHelpers';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const layoutState = vi.hoisted(() => ({ isTablet: false }));

installNavigationShellCommonModuleMocks({
    router: async () => {
        const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
        return createExpoRouterMock().module;
    },
});

vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

vi.mock('@expo/vector-icons', () => ({
    Ionicons: 'Ionicons',
}));

vi.mock('@/utils/platform/responsive', () => ({
    useHeaderHeight: () => 44,
    useIsTablet: () => layoutState.isTablet,
}));

vi.mock('@/hooks/inbox/useRequireInboxAvailable', () => ({
    useRequireInboxAvailable: () => true,
}));

vi.mock('@/hooks/friends/useRequireFriendsEnabled', () => ({
    useRequireFriendsEnabled: () => true,
}));

vi.mock('@/components/navigation/shell/FriendsView', () => ({
    FriendsView: 'FriendsView',
}));

vi.mock('@/components/sessions/shell/useSessionScreenIsFocused', () => ({
    useSessionScreenIsFocused: () => true,
}));

vi.mock('@/components/inbox/useInboxContentModel', () => ({
    useInboxContentModel: () => ({}),
}));

vi.mock('@/components/inbox/InboxContent', () => ({
    InboxContent: 'InboxContent',
}));

beforeEach(() => {
    layoutState.isTablet = false;
});

function findBackAffordances(tree: Awaited<ReturnType<typeof renderScreen>>['tree']) {
    return tree.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === 'common.back');
}

const PAGES = {
    inbox: () => import('@/app/(app)/inbox/index'),
    friends: () => import('@/app/(app)/friends/index'),
};

describe('social page headers', () => {
    it.each(['inbox', 'friends'] as const)('offers the way back to the chats from %s on a phone', async (name) => {
        const Page = (await PAGES[name]()).default;
        const { tree } = await renderScreen(React.createElement(Page));

        expect(findBackAffordances(tree)).toHaveLength(1);
    });

    it.each(['inbox', 'friends'] as const)('leaves the way back from %s to the sidebar on larger screens', async (name) => {
        layoutState.isTablet = true;
        const Page = (await PAGES[name]()).default;
        const { tree } = await renderScreen(React.createElement(Page));

        expect(findBackAffordances(tree)).toHaveLength(0);
    });
});
