import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderScreen } from '@/dev/testkit';
import { Icon } from '@/components/ui/icons/Icon';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock({
        View: 'View',
        Pressable: ({ children, ...props }: any) => React.createElement('Pressable', props, typeof children === 'function' ? children({ pressed: false }) : children),
    });
});

vi.mock('react-native-unistyles', async () => {
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return createUnistylesMock({
        theme: { colors: { fab: { background: '#000', backgroundPressed: '#111', icon: '#fff', gradient: { colors: ['#000', '#111'] } } } },
    });
});

vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: 'LinearGradient' }));

describe('FAB', () => {
    it('keeps its bare SVG icon in a positioned box, so the web gradient cannot paint over it', async () => {
        const { FAB } = await import('./FAB');
        const screen = await renderScreen(<FAB onPress={() => {}} accessibilityLabel="New" />);
        const box = screen.root.findByType(Icon).parent!;
        expect(screen.root.findAllByType('LinearGradient' as never)).toHaveLength(1);
        expect(box.type).toBe('View');
        expect(box.findAllByType('LinearGradient' as never)).toHaveLength(0);
    });
});
