import { AudioModule, RecordingPresets } from 'expo-audio';

import { requestMicrophonePermission, showMicrophonePermissionDeniedAlert } from '@/utils/platform/microphonePermissions';

export type AudioRecording = InstanceType<typeof AudioModule.AudioRecorder>;

/**
 * Asks for the microphone and starts recording to a file. Resolves to null when permission is
 * denied, after telling the user; rejects when the recorder itself cannot start.
 */
export async function startAudioRecording(): Promise<AudioRecording | null> {
  const permission = await requestMicrophonePermission();
  if (!permission.granted) {
    showMicrophonePermissionDeniedAlert(permission.canAskAgain);
    return null;
  }

  // Expo's types describe the native module; its web namespace exposes AudioRecorderWeb.
  const audioModule = AudioModule as typeof AudioModule & {
    AudioRecorderWeb?: typeof AudioModule.AudioRecorder;
  };
  const Recorder = audioModule.AudioRecorderWeb ?? audioModule.AudioRecorder;
  const recording = new Recorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  try {
    await recording.prepareToRecordAsync();
    recording.record();
    return recording;
  } catch (error) {
    try {
      await recording.stop?.();
    } catch {
      // best-effort
    }
    throw error;
  }
}
