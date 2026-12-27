import * as React from 'react';
import { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { renderScreen } from '@/dev/testkit';

import { StepSlider } from './StepSlider';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const steps = [
    { value: 'low', label: 'Low' },
    { value: 'medium', label: 'Medium' },
    { value: 'high', label: 'High' },
] as const;

async function renderSlider(overrides: Partial<React.ComponentProps<typeof StepSlider>> = {}) {
    const onChange = vi.fn();
    const onPreview = vi.fn();
    const screen = await renderScreen(
        <StepSlider
            testID="slider"
            accessibilityLabel="Thinking"
            steps={steps}
            value="medium"
            onChange={onChange}
            onPreview={onPreview}
            {...overrides}
        />,
    );
    const slider = () => screen.findByTestId('slider')!;
    await act(async () => {
        slider().props.onLayout({ nativeEvent: { layout: { width: 300, height: 44 } } });
    });
    const touch = async (handler: string, locationX: number) => {
        await act(async () => {
            slider().props[handler]({ nativeEvent: { locationX } });
        });
    };
    return { onChange, onPreview, slider, touch };
}

describe('StepSlider', () => {
    it('previews each step while dragging and commits only the one it is released on', async () => {
        const { onChange, onPreview, touch } = await renderSlider();

        await touch('onResponderGrant', 150);
        await touch('onResponderMove', 290);
        expect(onPreview).toHaveBeenLastCalledWith('high');
        expect(onChange).not.toHaveBeenCalled();
        await touch('onResponderMove', 10);
        await touch('onResponderRelease', 10);
        expect(onChange.mock.calls).toEqual([['low']]);
        expect(onPreview).toHaveBeenLastCalledWith(null);
    });

    it('does not publish a change when released where it started', async () => {
        const { onChange, touch } = await renderSlider();
        await touch('onResponderGrant', 150);
        await touch('onResponderRelease', 150);
        expect(onChange).not.toHaveBeenCalled();
    });

    it('steps from assistive tech and names the current step', async () => {
        const { onChange, slider } = await renderSlider();
        expect(slider().props.accessibilityValue).toMatchObject({ text: 'Medium' });
        await act(async () => {
            slider().props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
        });
        expect(onChange).toHaveBeenCalledWith('high');
    });

    it('ignores touches while disabled', async () => {
        const { onChange, slider } = await renderSlider({ disabled: true });
        expect(slider().props.onStartShouldSetResponder()).toBe(false);
        await act(async () => {
            slider().props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
        });
        expect(onChange).not.toHaveBeenCalled();
    });
});
