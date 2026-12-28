import * as React from 'react';
import { StyleSheet } from 'react-native';
import { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { renderScreen } from '@/dev/testkit';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const motion = vi.hoisted(() => ({
    reduced: false,
    repeats: [] as number[],
    distances: [] as number[],
    finish: null as null | ((finished: boolean) => void),
}));

vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock();
});
vi.mock('react-native-unistyles', async () => {
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return createUnistylesMock();
});
vi.mock('react-native-reanimated', async () => {
    const { createReanimatedModuleMock } = await import('@/dev/testkit/mocks/reanimated');
    const base = createReanimatedModuleMock();
    return {
        ...base,
        withTiming: (value: number) => { if (value < 0) motion.distances.push(-value); return value; },
        withRepeat: (value: number, count: number, _reverse: boolean, done: (finished: boolean) => void) => {
            motion.repeats.push(count);
            motion.finish = done;
            return value;
        },
    };
});
vi.mock('react-native-worklets', () => ({ scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args) }));
vi.mock('@/hooks/ui/useReducedMotionPreference', () => ({ useReducedMotionPreference: () => motion.reduced }));

const NAME = 'deepseek-v4.1-flash-abliterated-fast';

async function renderMarquee(props: Readonly<{ repeat: 'always' | number; playToken?: number }>, widths: { box: number; text: number }) {
    const { MarqueeText } = await import('./MarqueeText');
    const element = (next: typeof props) => <MarqueeText testID="name" {...next}>{NAME}</MarqueeText>;
    const screen = await renderScreen(element(props));
    const layout = async (testID: string, width: number) => {
        await act(async () => { screen.findByTestId(testID)!.props.onLayout({ nativeEvent: { layout: { width, height: 20 } } }); });
    };
    await layout('name', widths.box);
    await layout('name-moving', widths.text);
    return {
        screen,
        update: (next: typeof props) => screen.update(element(next)),
        moving: () => StyleSheet.flatten(screen.findByTestId('name-moving')!.props.style).opacity === 1,
    };
}

describe('MarqueeText', () => {
    beforeEach(() => {
        motion.reduced = false;
        motion.repeats = [];
        motion.distances = [];
        motion.finish = null;
    });

    it('keeps moving a name that does not fit, by exactly the part that is cut off', async () => {
        const { moving } = await renderMarquee({ repeat: 'always' }, { box: 120, text: 200 });
        expect(moving()).toBe(true);
        expect(motion.repeats).toEqual([-1]);
        expect(motion.distances).toEqual([80]);
    });

    it('leaves a name that fits alone', async () => {
        const { moving } = await renderMarquee({ repeat: 'always' }, { box: 200, text: 200 });
        expect(moving()).toBe(false);
        expect(motion.repeats).toEqual([]);
    });

    it('stays still when the reader asked for less motion', async () => {
        motion.reduced = true;
        const { moving } = await renderMarquee({ repeat: 'always' }, { box: 120, text: 200 });
        expect(moving()).toBe(false);
    });

    it('plays a set number of times per press, then rests', async () => {
        const { moving, update } = await renderMarquee({ repeat: 2, playToken: 0 }, { box: 120, text: 200 });
        expect(moving()).toBe(false);

        await update({ repeat: 2, playToken: 1 });
        expect(moving()).toBe(true);
        expect(motion.repeats).toEqual([2]);

        await act(async () => { motion.finish?.(true); });
        expect(moving()).toBe(false);

        await update({ repeat: 2, playToken: 2 });
        expect(moving()).toBe(true);
    });
});
