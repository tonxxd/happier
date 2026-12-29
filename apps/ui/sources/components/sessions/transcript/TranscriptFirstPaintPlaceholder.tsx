import * as React from 'react';
import { Animated, Easing, Platform, View, type ViewStyle } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { useLayoutMaxWidth } from '@/components/ui/layout/layout';

const PLACEHOLDER_TOP_PADDING_PX = 18;
const PLACEHOLDER_HORIZONTAL_PADDING_PX = 16;
const PLACEHOLDER_ROW_GAP_PX = 28;
const PLACEHOLDER_BUBBLE_PADDING_PX = 14;
const PLACEHOLDER_LINE_GAP_PX = 12;
const PLACEHOLDER_LINE_HEIGHT_PX = 10;
const PLACEHOLDER_LINE_RADIUS_PX = 5;
// The surface tokens sit within a few percent of the background in every theme, which made the
// lines invisible. A text token is readable by definition; this only softens it to a stand-in.
const PLACEHOLDER_LINE_OPACITY = 0.36;
const PLACEHOLDER_PULSE_MS = 900;
const PLACEHOLDER_MIN_OPACITY = 0.48;
const PLACEHOLDER_MAX_OPACITY = 0.86;

// Shaped like the transcript it stands for: the reader's messages in bubbles, agent text without.
const PLACEHOLDER_ROWS: ReadonlyArray<Readonly<{
    author: 'user' | 'agent';
    lineWidths: readonly `${number}%`[];
}>> = [
    { author: 'user', lineWidths: ['100%', '62%'] },
    { author: 'agent', lineWidths: ['94%', '100%', '88%', '56%'] },
    { author: 'user', lineWidths: ['78%'] },
    { author: 'agent', lineWidths: ['98%', '90%', '100%', '84%', '40%'] },
];

const stylesheet = StyleSheet.create((theme) => ({
    overlay: {
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        backgroundColor: theme.colors.surface.base,
        paddingTop: PLACEHOLDER_TOP_PADDING_PX,
        paddingHorizontal: PLACEHOLDER_HORIZONTAL_PADDING_PX,
    },
    rows: {
        width: '100%',
        alignSelf: 'center',
        gap: PLACEHOLDER_ROW_GAP_PX,
    },
    agentText: {
        width: '100%',
        gap: PLACEHOLDER_LINE_GAP_PX,
    },
    userBubble: {
        alignSelf: 'flex-end',
        width: '64%',
        borderRadius: theme.borderRadius.xl,
        backgroundColor: theme.colors.message.user.background,
        padding: PLACEHOLDER_BUBBLE_PADDING_PX,
        gap: PLACEHOLDER_LINE_GAP_PX,
    },
    line: {
        height: PLACEHOLDER_LINE_HEIGHT_PX,
        borderRadius: PLACEHOLDER_LINE_RADIUS_PX,
        backgroundColor: theme.colors.text.tertiary,
        opacity: PLACEHOLDER_LINE_OPACITY,
    },
    staticSurface: {
        flex: 1,
        opacity: 0.72,
    },
    activeSurface: {
        flex: 1,
    },
}));

export type TranscriptFirstPaintPlaceholderProps = Readonly<{
    reducedMotion: boolean;
}>;

type WebPulseStyle = ViewStyle & {
    animationDirection?: 'alternate';
    animationDuration?: string;
    animationIterationCount?: string;
    animationName?: string;
    animationTimingFunction?: string;
};

// Web pulses through the compositor: react-native-web runs `Animated` on the JS driver, which
// re-rendered this surface through React on every frame of the very load it covers (issue #864).
// Keyframes `happierTranscriptFirstPaintPulse` live in `theme.css`, between the same two opacities.
const webPulseStyle: WebPulseStyle = {
    animationDirection: 'alternate',
    animationDuration: `${PLACEHOLDER_PULSE_MS}ms`,
    animationIterationCount: 'infinite',
    animationName: 'happierTranscriptFirstPaintPulse',
    // CSS equivalent of the native `Easing.inOut(Easing.cubic)`.
    animationTimingFunction: 'cubic-bezier(0.65, 0, 0.35, 1)',
};

export function TranscriptFirstPaintPlaceholder(
    props: TranscriptFirstPaintPlaceholderProps,
): React.ReactElement {
    const styles = stylesheet;
    useUnistyles();
    const contentMaxWidth = useLayoutMaxWidth();
    const opacity = React.useRef(new Animated.Value(PLACEHOLDER_MIN_OPACITY)).current;
    React.useEffect(() => {
        if (Platform.OS === 'web') return;
        if (props.reducedMotion) {
            opacity.setValue(PLACEHOLDER_MAX_OPACITY);
            return;
        }
        opacity.setValue(PLACEHOLDER_MIN_OPACITY);
        if (typeof Animated.sequence !== 'function') {
            opacity.setValue(PLACEHOLDER_MAX_OPACITY);
            return;
        }
        const animation = Animated.loop(
            Animated.sequence([
                Animated.timing(opacity, {
                    toValue: PLACEHOLDER_MAX_OPACITY,
                    duration: PLACEHOLDER_PULSE_MS,
                    easing: Easing.inOut(Easing.cubic),
                    useNativeDriver: true,
                }),
                Animated.timing(opacity, {
                    toValue: PLACEHOLDER_MIN_OPACITY,
                    duration: PLACEHOLDER_PULSE_MS,
                    easing: Easing.inOut(Easing.cubic),
                    useNativeDriver: true,
                }),
            ]),
        );
        animation.start();
        return () => {
            animation.stop();
        };
    }, [opacity, props.reducedMotion]);

    const rows = (
        <View
            testID="transcript-first-paint-placeholder:rows"
            style={[styles.rows, { maxWidth: contentMaxWidth }]}
        >
            {PLACEHOLDER_ROWS.map((row, rowIndex) => (
                <View
                    key={rowIndex}
                    style={row.author === 'user' ? styles.userBubble : styles.agentText}
                >
                    {row.lineWidths.map((width, lineIndex) => (
                        <View
                            key={lineIndex}
                            style={[styles.line, { width }]}
                        />
                    ))}
                </View>
            ))}
        </View>
    );

    return (
        <View
            testID="transcript-first-paint-placeholder"
            pointerEvents="none"
            style={styles.overlay}
            aria-hidden={true}
            accessibilityElementsHidden={true}
            importantForAccessibility="no-hide-descendants"
        >
            {props.reducedMotion ? (
                <View
                    testID="transcript-first-paint-placeholder:static"
                    style={styles.staticSurface}
                >
                    {rows}
                </View>
            ) : Platform.OS === 'web' ? (
                <View
                    testID="transcript-first-paint-placeholder:active"
                    style={[styles.activeSurface, webPulseStyle]}
                >
                    {rows}
                </View>
            ) : (
                <Animated.View
                    testID="transcript-first-paint-placeholder:active"
                    style={[styles.activeSurface, { opacity }]}
                >
                    {rows}
                </Animated.View>
            )}
        </View>
    );
}
