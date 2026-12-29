import { useRouter } from 'expo-router';
import * as React from 'react';
import { Pressable, View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { ActivitySpinner } from '@/components/ui/feedback/ActivitySpinner';
import { Icon } from '@/components/ui/icons/Icon';
import { hapticsLight } from '@/components/ui/theme/haptics';
import { ESCAPE_LAYER_PRIORITIES, useEscapeLayer } from '@/keyboard/escape';
import { Modal } from '@/modal';
import { storage } from '@/sync/domains/state/storage';
import { t } from '@/text';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { startAudioRecording, type AudioRecording } from '@/voice/input/audioRecording';
import { MissingSttBaseUrlError, transcribeRecordedAudioWithHttpStt } from '@/voice/input/HttpSttController';
import { resolveSttFailureCode } from '@/voice/input/sttRequestError';
import { formatLocalVoiceErrorMessage } from '@/voice/local/localVoiceErrorMessage';
import { resolveLocalVoiceAdapterSettings } from '@/voice/local/localVoiceSettings';
import { stopReadAloud } from '@/voice/local/readAloudState';
import { DictationWaveform } from './DictationWaveform';

/** A dictated message can be minutes long; a conversation turn's timeout would cut it off. */
const DICTATION_TIMEOUT_MS = 60_000;
const HIT_SLOP = { top: 6, bottom: 10, left: 4, right: 0 } as const;

type DictationPhase = 'idle' | 'starting' | 'recording' | 'transcribing';

function reportFailure(errorCode: string): void {
    Modal.alert(t('settingsVoice.dictation.title'), formatLocalVoiceErrorMessage({ errorCode }).message);
}

/**
 * Speech to text for the composer. Tap to record, tap again to turn it into text at the cursor.
 * Escape throws the recording away.
 * It uses the speech-to-text server from Dictation settings whatever model or voice mode is selected,
 * and never sends anything by itself.
 */
export const AgentInputDictationButton = React.memo(function AgentInputDictationButton(props: Readonly<{
    disabled?: boolean;
    onTranscript: (text: string) => void;
    /** While recording, the waveform needs the room the composer's other controls take. */
    onRecordingChange?: (recording: boolean) => void;
}>) {
    const styles = stylesheet;
    const { theme } = useUnistyles();
    const router = useRouter();
    const [phase, setPhase] = React.useState<DictationPhase>('idle');
    const recordingRef = React.useRef<AudioRecording | null>(null);
    const mountedRef = React.useRef(true);
    const onTranscriptRef = React.useRef(props.onTranscript);
    onTranscriptRef.current = props.onTranscript;

    React.useEffect(() => {
        mountedRef.current = true;
        return () => {
            // Leaving the composer discards what was said instead of recording unseen.
            mountedRef.current = false;
            const recording = recordingRef.current;
            recordingRef.current = null;
            if (recording) fireAndForget(recording.stop(), { tag: 'AgentInputDictationButton.discard' });
        };
    }, []);

    const start = async () => {
        const { config } = resolveLocalVoiceAdapterSettings(storage.getState().settings);
        if (!config.stt?.openaiCompat?.baseUrl?.trim()) {
            router.push('/settings/dictation');
            return;
        }
        setPhase('starting');
        stopReadAloud();
        try {
            const recording = await startAudioRecording();
            if (!mountedRef.current) {
                await recording?.stop();
                return;
            }
            recordingRef.current = recording;
            setPhase(recording ? 'recording' : 'idle');
        } catch {
            if (!mountedRef.current) return;
            setPhase('idle');
            reportFailure('recording_start_failed');
        }
    };

    const finish = async (recording: AudioRecording) => {
        recordingRef.current = null;
        setPhase('transcribing');
        try {
            await recording.stop();
            if (!recording.uri) throw new Error('recording_stop_failed');
        } catch {
            if (!mountedRef.current) return;
            setPhase('idle');
            reportFailure('recording_stop_failed');
            return;
        }
        try {
            const text = await transcribeRecordedAudioWithHttpStt({
                uri: recording.uri,
                settings: storage.getState().settings,
                timeoutMs: DICTATION_TIMEOUT_MS,
            });
            if (!mountedRef.current) return;
            if (text) onTranscriptRef.current(text);
        } catch (error) {
            if (mountedRef.current) {
                reportFailure(error instanceof MissingSttBaseUrlError ? 'missing_stt_base_url' : resolveSttFailureCode(error));
            }
        } finally {
            if (mountedRef.current) setPhase('idle');
        }
    };

    const handlePress = () => {
        const recording = recordingRef.current;
        hapticsLight();
        fireAndForget(recording ? finish(recording) : start(), { tag: 'AgentInputDictationButton.press' });
    };

    const recording = phase === 'recording';
    const { onRecordingChange } = props;
    React.useEffect(() => {
        if (!recording) return;
        onRecordingChange?.(true);
        return () => onRecordingChange?.(false);
    }, [onRecordingChange, recording]);
    useEscapeLayer({
        priority: ESCAPE_LAYER_PRIORITIES.dictation,
        enabled: recording,
        allowEditableTarget: true,
        onEscape: () => {
            const discarded = recordingRef.current;
            if (!discarded) return false;
            recordingRef.current = null;
            setPhase('idle');
            fireAndForget(discarded.stop(), { tag: 'AgentInputDictationButton.discard' });
        },
    });
    const busy = phase === 'starting' || phase === 'transcribing';
    // A recording that is already running can always be stopped.
    const disabled = busy || (props.disabled === true && !recording);
    return (
        <View style={recording ? styles.recordingRow : styles.idleRow}>
        {recording && recordingRef.current ? <DictationWaveform recording={recordingRef.current} /> : null}
        <Pressable
            testID="agent-input-dictation"
            accessibilityRole="button"
            accessibilityLabel={t(recording
                ? 'settingsVoice.dictation.stop'
                : phase === 'transcribing' ? 'settingsVoice.dictation.transcribing' : 'settingsVoice.dictation.start')}
            accessibilityState={{ disabled, busy }}
            disabled={disabled}
            hitSlop={HIT_SLOP}
            onPress={handlePress}
            style={({ pressed }) => [styles.button, pressed ? styles.pressed : null]}
        >
            {/* Android drops an idle view without visible styles and brings it back without its radius. */}
            <View collapsable={false} style={[styles.circle, recording ? styles.circleRecording : null]}>
                {busy ? (
                    <ActivitySpinner size="small" color={theme.colors.composer.chipTint} />
                ) : recording ? (
                    <Icon name="stop" size={16} weight="fill" color={theme.colors.button.primary.tint} />
                ) : (
                    <Icon name="microphone" size={20} color={theme.colors.composer.chipTint} />
                )}
            </View>
        </Pressable>
        </View>
    );
});

const stylesheet = StyleSheet.create((theme) => ({
    idleRow: {
        flexShrink: 0,
    },
    recordingRow: {
        flex: 1,
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'center',
    },
    button: {
        width: 40,
        height: 32,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
    },
    pressed: {
        opacity: 0.7,
    },
    circle: {
        width: 32,
        height: 32,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
    },
    circleRecording: {
        backgroundColor: theme.colors.button.primary.background,
    },
}));
