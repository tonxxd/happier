import * as React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { reanimatedMotionTokens as motionTokens } from '@/components/ui/motion/reanimatedMotionTokens';
import { t } from '@/text';

/** Width of the revealed action. Give the element returned by `renderRightActions` the same width. */
export const SWIPE_ACTION_WIDTH = 112;

const ACTIVATE_X_PX = 10;
/** Not above Android's 8 dp scroll slop, so the list always wins a mostly vertical drag. */
const FAIL_Y_PX = 8;
/**
 * Above this release speed, in dp/s, the direction decides. A quick flick has often moved only a few
 * dp by release, because the drag that activates the gesture is not counted.
 */
const FLICK_VELOCITY = 400;

export type SwipeActionRowMethods = Readonly<{ close: () => void }>;

/**
 * A list row that slides left to reveal one action.
 *
 * Used instead of gesture-handler 3's `ReanimatedSwipeable`, which leaves the closed action painted
 * behind the row and takes a scrolling touch away from the list once the finger drifts sideways.
 */
export const SwipeActionRow = React.forwardRef<SwipeActionRowMethods, Readonly<{
    renderRightActions: () => React.ReactNode;
    enabled?: boolean;
    children: React.ReactNode;
}>>(function SwipeActionRow({ renderRightActions, enabled = true, children }, ref) {
    const [open, setOpen] = React.useState(false);
    const translateX = useSharedValue(0);
    const startX = useSharedValue(0);

    const close = React.useCallback(() => {
        setOpen(false);
        translateX.value = withTiming(0, { duration: motionTokens.durationMs.base, easing: motionTokens.easing.standard });
    }, [translateX]);

    React.useImperativeHandle(ref, () => ({ close }), [close]);

    const pan = React.useMemo(() => {
        const gesture = Gesture.Pan()
            .enabled(enabled)
            .failOffsetY([-FAIL_Y_PX, FAIL_Y_PX])
            .onStart(() => {
                'worklet';
                startX.value = translateX.value;
            })
            .onUpdate((event) => {
                'worklet';
                translateX.value = Math.min(0, Math.max(-SWIPE_ACTION_WIDTH, startX.value + event.translationX));
            })
            .onEnd((event, success) => {
                'worklet';
                const flicked = success && Math.abs(event.velocityX) > FLICK_VELOCITY;
                const nextOpen = flicked ? event.velocityX < 0 : startX.value + event.translationX < -SWIPE_ACTION_WIDTH / 2;
                translateX.value = withTiming(nextOpen ? -SWIPE_ACTION_WIDTH : 0, {
                    duration: motionTokens.durationMs.base,
                    easing: motionTokens.easing.standard,
                });
                runOnJS(setOpen)(nextOpen);
            });
        // A closed row only moves left; a drag to the right is not ours.
        return open
            ? gesture.activeOffsetX([-ACTIVATE_X_PX, ACTIVATE_X_PX])
            : gesture.activeOffsetX(-ACTIVATE_X_PX).failOffsetX(ACTIVATE_X_PX);
    }, [enabled, open, startX, translateX]);

    const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: translateX.value }] }));
    // Hidden while closed: rows sit on fractional pixels, so anything painted here shows at their seams.
    const actionsStyle = useAnimatedStyle(() => ({ opacity: translateX.value < 0 ? 1 : 0 }));

    return (
        <GestureDetector gesture={pan}>
            <View collapsable={false} style={styles.container}>
                <Animated.View
                    style={[styles.actions, actionsStyle]}
                    pointerEvents={open ? 'auto' : 'none'}
                    accessibilityElementsHidden={!open}
                    importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
                >
                    {renderRightActions()}
                </Animated.View>
                <Animated.View style={rowStyle}>
                    {children}
                    {open ? (
                        <Pressable
                            style={StyleSheet.absoluteFill}
                            accessibilityRole="button"
                            accessibilityLabel={t('common.close')}
                            onPress={close}
                        />
                    ) : null}
                </Animated.View>
            </View>
        </GestureDetector>
    );
});

const styles = StyleSheet.create({
    container: { overflow: 'hidden' },
    actions: { position: 'absolute', top: 0, right: 0, bottom: 0, width: SWIPE_ACTION_WIDTH },
});
