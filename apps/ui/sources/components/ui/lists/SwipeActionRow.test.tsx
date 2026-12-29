import * as React from 'react';
import { act } from 'react-test-renderer';
import { StyleSheet, View } from 'react-native';
import { describe, expect, it } from 'vitest';

import { findGestureByKind, renderScreen } from '@/dev/testkit';
import { t } from '@/text';

import { SwipeActionRow, type SwipeActionRowMethods } from './SwipeActionRow';

async function renderRow(ref?: React.Ref<SwipeActionRowMethods>) {
    const element = () => (
        <SwipeActionRow ref={ref} renderRightActions={() => <View testID="action" />}>
            <View testID="row" />
        </SwipeActionRow>
    );
    const screen = await renderScreen(element());
    const pan = () => findGestureByKind(screen.findByType('GestureDetector' as any).props.gesture, 'pan')!;
    const panel = () => {
        let node = screen.findByTestId('action')!.parent!;
        while (node.props.importantForAccessibility === undefined) node = node.parent!;
        return { ...node.props, opacity: StyleSheet.flatten(node.props.style).opacity };
    };
    const drag = async (translationX: number, velocityX = 0, success = true) => {
        await act(async () => {
            pan().__handlers.onStart({});
            pan().__handlers.onUpdate({ translationX });
            pan().__handlers.onEnd({ translationX, velocityX }, success);
        });
        await screen.update(element());
    };
    return { screen, pan, panel, drag };
}

describe('SwipeActionRow', () => {
    it('keeps the action invisible and unreachable until the row is swiped open', async () => {
        const { panel, drag } = await renderRow();
        expect(panel()).toMatchObject({ opacity: 0, pointerEvents: 'none', importantForAccessibility: 'no-hide-descendants' });

        await drag(-100);

        expect(panel()).toMatchObject({ opacity: 1, pointerEvents: 'auto', importantForAccessibility: 'auto' });
    });

    it('leaves a vertical drag to the list before the sideways drift can claim it', async () => {
        const { pan } = await renderRow();
        const { activeOffsetX, failOffsetX, failOffsetY } = pan().__config as Record<string, any>;

        // Android starts scrolling after 8 dp of vertical movement.
        expect(failOffsetY).toEqual([-8, 8]);
        expect(activeOffsetX).toBe(-10);
        expect(failOffsetX).toBe(10);
    });

    it.each([
        ['a short drag', -30, 0, true, 0],
        ['a drag past half way', -70, 0, true, 1],
        ['a short fast flick', -4, -600, true, 1],
        ['a drag thrown back', -70, 600, true, 0],
        ['a cancelled short drag', -30, -1200, false, 0],
    ])('settles after %s', async (_name, translationX, velocityX, success, opacity) => {
        const { panel, drag } = await renderRow();
        await drag(translationX, velocityX, success);
        expect(panel().opacity).toBe(opacity);
    });

    it('closes from its handle and from a tap on the open row', async () => {
        const ref = React.createRef<SwipeActionRowMethods>();
        const { screen, panel, drag } = await renderRow(ref);

        await drag(-100);
        await act(async () => { screen.findByProps({ accessibilityLabel: t('common.close') }).props.onPress(); });
        expect(panel()).toMatchObject({ opacity: 0, pointerEvents: 'none' });

        await drag(-100);
        await act(async () => { ref.current!.close(); });
        expect(panel()).toMatchObject({ opacity: 0, pointerEvents: 'none' });
    });
});
