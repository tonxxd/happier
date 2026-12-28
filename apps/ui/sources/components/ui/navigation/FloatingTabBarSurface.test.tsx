import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { installNavigationCommonModuleMocks } from './navigationTestHelpers';
import { renderScreen } from '@/dev/testkit';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

installNavigationCommonModuleMocks({
    reactNative: async () => {
        const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
        return createReactNativeWebMock({
            View: ({ children, ...props }: any) => React.createElement('View', props, children),
        });
    },
});

vi.mock('expo-blur', () => ({
    BlurView: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) =>
        React.createElement('BlurView', props, children),
}));

vi.mock('@/components/ui/layout/layout', () => ({
    layout: { maxWidth: 960 },
}));

describe('FloatingTabBarSurface', () => {
    it('keeps the bar as the positioner\'s direct child', async () => {
        const { FloatingTabBarSurface } = await import('./FloatingTabBarSurface');

        const screen = await renderScreen(
            <FloatingTabBarSurface bottomInset={0} testID="tab-bar-surface">
                {React.createElement('TabRow')}
            </FloatingTabBarSurface>,
        );

        // Every other bottom bar renders through this component, and the chrome host
        // publishes the measured height of whatever it renders. An extra layout layer
        // here would move five downstream consumers, so the default tree stays flat.
        const positioner = screen.tree.toJSON() as any;
        expect(positioner.children).toHaveLength(1);
        expect(positioner.children[0].children[0].props.testID).toBe('tab-bar-surface');
    });
});
