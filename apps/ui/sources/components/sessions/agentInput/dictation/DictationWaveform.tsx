import * as React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

import { Text } from '@/components/ui/text/Text';
import type { AudioRecording } from '@/voice/input/audioRecording';
import { createRecordingLevelMeter } from '@/voice/input/recordingLevel';

const SAMPLE_INTERVAL_MS = 80;
const BAR_WIDTH = 3;
const BAR_GAP = 3;
const BAR_MIN_HEIGHT = 3;
const BAR_MAX_HEIGHT = 26;

function formatElapsed(milliseconds: number): string {
    const seconds = Math.floor(milliseconds / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** The last few seconds of what the microphone hears, newest on the right, and how long it has been on. */
export const DictationWaveform = React.memo(function DictationWaveform(props: Readonly<{ recording: AudioRecording }>) {
    const styles = stylesheet;
    const [barCount, setBarCount] = React.useState(0);
    const [startedAt] = React.useState(() => Date.now());
    const [{ levels, elapsed }, setSample] = React.useState<{ levels: readonly number[]; elapsed: number }>({ levels: [], elapsed: 0 });

    React.useEffect(() => {
        if (barCount === 0) return;
        const meter = createRecordingLevelMeter(props.recording);
        const timer = setInterval(() => {
            const level = meter.read();
            setSample((previous) => ({
                levels: [...previous.levels, level].slice(-barCount),
                elapsed: Date.now() - startedAt,
            }));
        }, SAMPLE_INTERVAL_MS);
        return () => {
            clearInterval(timer);
            meter.close();
        };
    }, [barCount, props.recording, startedAt]);

    return (
        <View
            testID="agent-input-dictation-waveform"
            aria-hidden
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={styles.container}
        >
            <View
                style={styles.bars}
                testID="agent-input-dictation-bars"
                onLayout={(event) => setBarCount(Math.floor((event.nativeEvent.layout.width + BAR_GAP) / (BAR_WIDTH + BAR_GAP)))}
            >
                {Array.from({ length: barCount }, (_, index) => {
                    const level = levels[levels.length - barCount + index] ?? 0;
                    return (
                        <View
                            key={index}
                            testID="agent-input-dictation-bar"
                            style={[
                                styles.bar,
                                level === 0 ? styles.barSilent : null,
                                { height: BAR_MIN_HEIGHT + level * (BAR_MAX_HEIGHT - BAR_MIN_HEIGHT) },
                            ]}
                        />
                    );
                })}
            </View>
            <Text style={styles.elapsed}>{formatElapsed(elapsed)}</Text>
        </View>
    );
});

const stylesheet = StyleSheet.create((theme) => ({
    container: {
        flex: 1,
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingLeft: 8,
    },
    bars: {
        flex: 1,
        minWidth: 0,
        height: BAR_MAX_HEIGHT,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: BAR_GAP,
        overflow: 'hidden',
    },
    bar: {
        width: BAR_WIDTH,
        borderRadius: BAR_WIDTH / 2,
        backgroundColor: theme.colors.text.primary,
    },
    barSilent: {
        opacity: 0.3,
    },
    elapsed: {
        fontSize: 13,
        color: theme.colors.text.secondary,
        fontVariant: ['tabular-nums'],
    },
}));
