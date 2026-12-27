import * as React from 'react';
import { Platform, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { StyleSheet } from 'react-native-unistyles';

import { resolveSlideTransitionSpring } from '@/components/ui/motion/slideTransitionTokens';
import { hapticsSelection } from '@/components/ui/theme/haptics';
import { useReducedMotionPreference } from '@/hooks/ui/useReducedMotionPreference';

export type StepSliderStep = Readonly<{ value: string; label: string }>;

export type StepSliderProps = Readonly<{
    steps: ReadonlyArray<StepSliderStep>;
    value: string;
    /** Called once, when the thumb is released on a different step. */
    onChange: (value: string) => void;
    /** The step under the finger while dragging, then `null`. Lets a caption follow the thumb. */
    onPreview?: (value: string | null) => void;
    accessibilityLabel: string;
    disabled?: boolean;
    testID?: string;
}>;

const TOUCH_HEIGHT = Platform.OS === 'android' ? 48 : 44;
const TRACK_HEIGHT = 34;
const THUMB_SIZE = 28;
const THUMB_INSET = (TRACK_HEIGHT - THUMB_SIZE) / 2;
const DOT_SIZE = 5;

const stylesheet = StyleSheet.create((theme) => ({
    touchArea: {
        height: TOUCH_HEIGHT,
        justifyContent: 'center',
        ...Platform.select({ web: { cursor: 'pointer', touchAction: 'none', userSelect: 'none' } as object }),
    },
    disabled: {
        opacity: 0.4,
    },
    track: {
        height: TRACK_HEIGHT,
        borderRadius: TRACK_HEIGHT / 2,
        overflow: 'hidden',
        backgroundColor: theme.colors.surface.inset,
    },
    fill: {
        position: 'absolute',
        top: 0,
        bottom: 0,
        left: 0,
        borderRadius: TRACK_HEIGHT / 2,
        backgroundColor: theme.colors.switch.track.active,
    },
    dot: {
        position: 'absolute',
        top: (TRACK_HEIGHT - DOT_SIZE) / 2,
        width: DOT_SIZE,
        height: DOT_SIZE,
        borderRadius: DOT_SIZE / 2,
        backgroundColor: theme.colors.text.tertiary,
    },
    dotFilled: {
        backgroundColor: theme.colors.switch.thumb.active,
        opacity: 0.6,
    },
    thumb: {
        position: 'absolute',
        top: THUMB_INSET,
        left: THUMB_INSET,
        width: THUMB_SIZE,
        height: THUMB_SIZE,
        borderRadius: THUMB_SIZE / 2,
        backgroundColor: theme.colors.switch.thumb.active,
    },
}));

/** A short ordered choice on a track with one stop per step. */
export function StepSlider(props: StepSliderProps) {
    const styles = stylesheet;
    const { disabled = false, onChange, onPreview, steps } = props;
    const reducedMotion = useReducedMotionPreference();
    const [width, setWidth] = React.useState(0);
    const [dragIndex, setDragIndex] = React.useState<number | null>(null);
    const dragIndexRef = React.useRef<number | null>(null);
    const lastIndex = steps.length - 1;
    const valueIndex = Math.max(0, steps.findIndex((step) => step.value === props.value));
    const shownIndex = dragIndex ?? valueIndex;

    const travel = Math.max(0, width - THUMB_SIZE - THUMB_INSET * 2);
    const offsetAt = (index: number) => (lastIndex > 0 ? (travel * index) / lastIndex : 0);
    const targetOffset = offsetAt(shownIndex);
    const thumbOffset = useSharedValue(targetOffset);
    const placedRef = React.useRef(false);
    React.useEffect(() => {
        if (width <= 0) return;
        // The first placement is where the thumb already is, not a movement.
        thumbOffset.value = placedRef.current
            ? withSpring(targetOffset, resolveSlideTransitionSpring('compact', { reducedMotion }))
            : targetOffset;
        placedRef.current = true;
    }, [reducedMotion, targetOffset, thumbOffset, width]);
    const thumbStyle = useAnimatedStyle(() => ({ transform: [{ translateX: thumbOffset.value }] }));
    const fillStyle = useAnimatedStyle(() => ({ width: thumbOffset.value + THUMB_SIZE + THUMB_INSET * 2 }));

    const moveTo = (event: GestureResponderEvent) => {
        if (travel <= 0) return;
        const ratio = (event.nativeEvent.locationX - THUMB_INSET - THUMB_SIZE / 2) / travel;
        const index = Math.min(lastIndex, Math.max(0, Math.round(ratio * lastIndex)));
        if (dragIndexRef.current === index) return;
        if (index !== (dragIndexRef.current ?? valueIndex)) void hapticsSelection();
        dragIndexRef.current = index;
        setDragIndex(index);
        onPreview?.(steps[index]!.value);
    };
    const finishDrag = (commit: boolean) => {
        const index = dragIndexRef.current;
        dragIndexRef.current = null;
        setDragIndex(null);
        onPreview?.(null);
        if (commit && index !== null && index !== valueIndex) onChange(steps[index]!.value);
    };
    const stepBy = (delta: number) => {
        const index = Math.min(lastIndex, Math.max(0, valueIndex + delta));
        if (disabled || index === valueIndex) return;
        onChange(steps[index]!.value);
    };

    const webKeyboardProps = Platform.OS === 'web' ? {
        tabIndex: disabled ? -1 as const : 0 as const,
        onKeyDown: (event: { key?: string; preventDefault?: () => void }) => {
            const delta = event.key === 'ArrowRight' || event.key === 'ArrowUp'
                ? 1
                : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -1 : 0;
            if (delta === 0) return;
            event.preventDefault?.();
            stepBy(delta);
        },
    } : null;

    return (
        <View
            testID={props.testID}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={props.accessibilityLabel}
            accessibilityState={{ disabled }}
            accessibilityValue={{ min: 0, max: lastIndex, now: shownIndex, text: steps[shownIndex]?.label }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={(event) => {
                if (event.nativeEvent.actionName === 'increment') stepBy(1);
                if (event.nativeEvent.actionName === 'decrement') stepBy(-1);
            }}
            onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
            onStartShouldSetResponder={() => !disabled}
            onMoveShouldSetResponder={() => !disabled}
            // Once the thumb is held, a surrounding scroller may not take the drag away.
            onResponderTerminationRequest={() => false}
            onResponderGrant={moveTo}
            onResponderMove={moveTo}
            onResponderRelease={() => finishDrag(true)}
            onResponderTerminate={() => finishDrag(false)}
            style={[styles.touchArea, disabled ? styles.disabled : null]}
            {...webKeyboardProps}
        >
            {/* Touch positions are read relative to the touched view, so only the outer one may be touched. */}
            <View pointerEvents="none" style={styles.track}>
                {width > 0 ? (
                    <>
                        <Animated.View style={[styles.fill, fillStyle]} />
                        {steps.map((step, index) => (
                            <View
                                key={step.value}
                                style={[
                                    styles.dot,
                                    index < shownIndex ? styles.dotFilled : null,
                                    { left: THUMB_INSET + (THUMB_SIZE - DOT_SIZE) / 2 + offsetAt(index) },
                                ]}
                            />
                        ))}
                        <Animated.View style={[styles.thumb, thumbStyle]} />
                    </>
                ) : null}
            </View>
        </View>
    );
}
