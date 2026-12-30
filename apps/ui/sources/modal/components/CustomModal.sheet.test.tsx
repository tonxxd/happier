import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { renderScreen } from '@/dev/testkit';
import type { CustomModalInjectedProps } from '../types';
import { installModalComponentCommonModuleMocks } from './modalComponentTestHelpers';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

installModalComponentCommonModuleMocks({
    reactNative: async () => {
        const { createReactNativeNativeMock } = await import('@/dev/testkit/mocks/reactNative');
        return createReactNativeNativeMock({ platformOS: 'android' }, {
            useWindowDimensions: () => ({ width: 390, height: 844 }),
        });
    },
});

vi.mock('react-native-safe-area-context', async () => {
    const { createSafeAreaContextMock } = await import('@/dev/testkit/mocks/nativeEnvironment');
    return createSafeAreaContextMock({
        keyboard: { isVisible: false, height: 0 },
        safeArea: { top: 24, right: 0, bottom: 34, left: 0 },
    });
});

function Content(_props: CustomModalInjectedProps) {
    return React.createElement('Content');
}

describe('CustomModal as a bottom drawer', () => {
    it('holds the content, closes from its button and keeps clear of the bottom safe area', async () => {
        const { CustomModal } = await import('./CustomModal');
        const onClose = vi.fn();
        const screen = await renderScreen(
            <CustomModal
                visible
                onClose={onClose}
                config={{ id: 'drawer', type: 'custom', component: Content, chrome: { kind: 'sheet', title: 'Select model' } }}
            />,
        );

        const sheet = screen.findByTestId('modal-bottom-sheet');
        expect(sheet?.findAll((node) => (node.type as unknown) === 'Content')).toHaveLength(1);
        expect(Object.assign({}, ...[sheet?.props.style].flat(5).filter(Boolean))).toMatchObject({ paddingBottom: 34 });

        await screen.pressByTestIdAsync('modal-bottom-sheet-close');
        expect(onClose).toHaveBeenCalledTimes(1);
        await screen.unmount();
    });
});
