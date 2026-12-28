import * as React from 'react';
import { View, type LayoutChangeEvent, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Animated, {
    cancelAnimation,
    Easing,
    useAnimatedStyle,
    useSharedValue,
    withDelay,
    withRepeat,
    withSequence,
    withTiming,
} from 'react-native-reanimated';
import { StyleSheet } from 'react-native-unistyles';
import { scheduleOnRN } from 'react-native-worklets';

import { Text } from '@/components/ui/text/Text';
import { useReducedMotionPreference } from '@/hooks/ui/useReducedMotionPreference';

const SPEED_PX_PER_SECOND = 40;
const MIN_TRAVEL_MS = 500;
/** Long enough to read the end of the name before it turns around. */
const TURN_PAUSE_MS = 900;
/** Wider than any label: a parent row would otherwise wrap the text to the visible width. */
const UNCLIPPED_ROW_WIDTH = 4000;

/**
 * One line of text that, when it does not fit, slides to its end and back so all of it can be read.
 * At rest it is an ordinary line with an ellipsis, and text that fits never moves.
 */
export const MarqueeText = React.memo(function MarqueeText(props: Readonly<{
    children: string;
    /** `always` keeps going; a number plays that many round trips each time `playToken` changes. */
    repeat: 'always' | number;
    playToken?: number;
    textStyle?: StyleProp<TextStyle>;
    style?: StyleProp<ViewStyle>;
    testID?: string;
}>) {
    const styles = stylesheet;
    const reducedMotion = useReducedMotionPreference();
    const [visibleWidth, setVisibleWidth] = React.useState<number | null>(null);
    const [textWidth, setTextWidth] = React.useState<number | null>(null);
    const playToken = props.playToken ?? 0;
    const [playedToken, setPlayedToken] = React.useState(playToken);
    const offset = useSharedValue(0);

    const hiddenWidth = visibleWidth === null || textWidth === null ? 0 : Math.ceil(textWidth - visibleWidth);
    const requested = props.repeat === 'always' || playToken !== playedToken;
    const moving = requested && hiddenWidth > 1 && !reducedMotion;
    const roundTrips = props.repeat === 'always' ? -1 : props.repeat;

    React.useEffect(() => {
        if (!moving) return;
        const timing = {
            duration: Math.max(MIN_TRAVEL_MS, (hiddenWidth / SPEED_PX_PER_SECOND) * 1000),
            easing: Easing.inOut(Easing.quad),
        };
        offset.value = 0;
        offset.value = withRepeat(
            withSequence(
                withDelay(TURN_PAUSE_MS, withTiming(-hiddenWidth, timing)),
                withDelay(TURN_PAUSE_MS, withTiming(0, timing)),
            ),
            roundTrips,
            false,
            (finished) => {
                'worklet';
                if (finished) scheduleOnRN(setPlayedToken, playToken);
            },
        );
        return () => {
            cancelAnimation(offset);
            offset.value = 0;
        };
    }, [hiddenWidth, moving, offset, playToken, roundTrips]);

    const slidingStyle = useAnimatedStyle(() => ({ transform: [{ translateX: offset.value }] }));

    return (
        <View
            testID={props.testID}
            style={[styles.clip, props.style]}
            onLayout={(event: LayoutChangeEvent) => setVisibleWidth(event.nativeEvent.layout.width)}
        >
            <Text numberOfLines={1} style={[props.textStyle, moving ? styles.hidden : null]}>{props.children}</Text>
            {visibleWidth !== null ? (
                <View
                    pointerEvents="none"
                    aria-hidden
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    style={styles.unclippedRow}
                >
                    <Animated.View
                        testID={props.testID ? `${props.testID}-moving` : undefined}
                        style={[moving ? styles.shown : styles.hidden, slidingStyle]}
                        onLayout={(event: LayoutChangeEvent) => setTextWidth(event.nativeEvent.layout.width)}
                    >
                        <Text numberOfLines={1} style={props.textStyle}>{props.children}</Text>
                    </Animated.View>
                </View>
            ) : null}
        </View>
    );
});

const stylesheet = StyleSheet.create(() => ({
    clip: {
        flexShrink: 1,
        minWidth: 0,
        overflow: 'hidden',
    },
    unclippedRow: {
        position: 'absolute',
        top: 0,
        left: 0,
        width: UNCLIPPED_ROW_WIDTH,
        flexDirection: 'row',
    },
    shown: { opacity: 1 },
    hidden: { opacity: 0 },
}));
