import type { AudioRecording } from './audioRecording';

/** Quieter than this reads as silence: room noise sits around here on phone microphones. */
const SILENCE_DB = -50;
const LOUD_DB = -6;

export type RecordingLevelMeter = Readonly<{
  /** How loud the microphone is right now, from 0 (silence) to 1 (loud speech). */
  read: () => number;
  close: () => void;
}>;

export function normalizeRecordingLevel(decibels: number | null | undefined): number {
  if (typeof decibels !== 'number' || Number.isNaN(decibels)) return 0;
  return Math.min(1, Math.max(0, (decibels - SILENCE_DB) / (LOUD_DB - SILENCE_DB)));
}

/** Expo's web recorder reports no level, so the browser build listens to the same stream itself. */
function createWebLevelMeter(stream: MediaStream): RecordingLevelMeter {
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 2048;
  context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  return {
    read: () => {
      analyser.getFloatTimeDomainData(samples);
      const peak = samples.reduce((highest, sample) => Math.max(highest, Math.abs(sample)), 0);
      return normalizeRecordingLevel(20 * Math.log10(peak));
    },
    close: () => { void context.close().catch(() => {}); },
  };
}

export function createRecordingLevelMeter(recording: AudioRecording): RecordingLevelMeter {
  const stream = (recording as unknown as { mediaRecorder?: { stream?: MediaStream } | null }).mediaRecorder?.stream;
  if (stream && typeof AudioContext !== 'undefined') {
    try {
      return createWebLevelMeter(stream);
    } catch {
      // The drawing is optional; the recording itself is not affected.
    }
  }
  return {
    read: () => {
      try {
        return normalizeRecordingLevel(recording.getStatus().metering);
      } catch {
        return 0;
      }
    },
    close: () => {},
  };
}
