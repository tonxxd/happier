import * as React from 'react';
import { useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { StyleSheet } from 'react-native-unistyles';

import { useChromeSafeAreaInsets } from '@/components/ui/layout/useChromeSafeAreaInsets';
import { motionTokens } from '@/components/ui/motion/motionTokens';
import { useReducedMotionPreference } from '@/hooks/ui/useReducedMotionPreference';
import { shadowLevelStyle } from '@/shadowElevation';

import { ModalCardHeader } from './card/ModalCardHeader';

const DISMISS_DISTANCE = 96;
const DISMISS_VELOCITY = 800;
const SHEET_MAX_WIDTH = 640;

/**
 * The drawer of a bottom-placed modal: a handle, a title, and content that may shrink to the room left.
 *
 * The content brings its own padding. Only the header drags it down, so a list inside keeps every vertical swipe to itself.
 */
export function ModalBottomSheet(props: Readonly<{
    title: string;
    onClose: () => void;
    children: React.ReactNode;
}>) {
    const styles = stylesheet;
    const { onClose } = props;
    const insets = useChromeSafeAreaInsets();
    const { height: windowHeight } = useWindowDimensions();
    const reducedMotion = useReducedMotionPreference();
    const dragY = useSharedValue(0);
    const settleMs = reducedMotion ? motionTokens.durationMs.instant : motionTokens.overlay.modal.exitMs;

    const drag = React.useMemo(() => Gesture.Pan()
        .activeOffsetY(8)
        .failOffsetX([-16, 16])
        .onUpdate((event) => {
            'worklet';
            dragY.value = Math.max(0, event.translationY);
        })
        .onEnd((event) => {
            'worklet';
            if (event.translationY > DISMISS_DISTANCE || event.velocityY > DISMISS_VELOCITY) {
                dragY.value = withTiming(windowHeight, { duration: settleMs });
                scheduleOnRN(onClose);
                return;
            }
            dragY.value = withTiming(0, { duration: settleMs });
        }), [dragY, onClose, settleMs, windowHeight]);
    const dragStyle = useAnimatedStyle(() => ({ transform: [{ translateY: dragY.value }] }));

    return (
        <Animated.View testID="modal-bottom-sheet" style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12) }, dragStyle]}>
            <GestureDetector gesture={drag}>
                <View collapsable={false}>
                    <View style={styles.handle} />
                    <ModalCardHeader
                        title={props.title}
                        onClose={onClose}
                        closeButtonTestID="modal-bottom-sheet-close"
                        style={styles.header}
                    />
                </View>
            </GestureDetector>
            <View style={styles.body}>{props.children}</View>
        </Animated.View>
    );
}

const stylesheet = StyleSheet.create((theme) => ({
    sheet: {
        width: '100%',
        maxWidth: SHEET_MAX_WIDTH,
        maxHeight: '88%',
        flexShrink: 1,
        minHeight: 0,
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        backgroundColor: theme.colors.surface.base,
        ...shadowLevelStyle(theme.colors.shadowLevels[4]),
    },
    handle: {
        alignSelf: 'center',
        width: 36,
        height: 4,
        marginTop: 8,
        borderRadius: 2,
        backgroundColor: theme.colors.text.tertiary,
    },
    header: {
        alignItems: 'center',
        paddingTop: 10,
        paddingBottom: 8,
        borderBottomWidth: 0,
    },
    body: {
        flexShrink: 1,
        minHeight: 0,
    },
}));
