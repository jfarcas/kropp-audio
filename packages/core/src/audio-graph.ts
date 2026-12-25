import type { Track } from './track';
import type { TimeRange } from './types';

export interface TrackSchedule {
  /** Part of the timeline to play. */
  range: TimeRange;
  /** Time of the context at which the range starts to sound. */
  startTime: number;
  loop?: boolean;
}

/**
 * Connects the audio of each track to `destination`, with its effects, volume and pan. Works the
 * same for playback and for offline rendering, so what is heard is what is exported.
 */
export function scheduleTracks(
  tracks: readonly Track[],
  destination: AudioNode,
  { range, startTime, loop = false }: TrackSchedule,
): AudioBufferSourceNode[] {
  const { context } = destination;
  const sources: AudioBufferSourceNode[] = [];

  for (const track of tracks) {
    const clip = track.getClip();
    if (!clip || clip.isEmpty) continue;

    const clipStartMs = clip.getOffsetMs();
    const clipEndMs = clipStartMs + clip.durationMs;
    if (clipEndMs <= range.startMs || clipStartMs >= range.endMs) continue;

    const buffer = track.effects.applyEffects(clip.getAudioBuffer());
    const source = context.createBufferSource();
    connectTrack(source, track, destination);

    if (loop) {
      source.buffer = copyRange(buffer, range, clipStartMs);
      source.loop = true;
      source.start(startTime);
    } else {
      const audibleFromMs = Math.max(clipStartMs, range.startMs);
      source.buffer = buffer;
      source.start(
        startTime + (audibleFromMs - range.startMs) / 1000,
        (audibleFromMs - clipStartMs) / 1000,
      );
      if (clipEndMs > range.endMs) {
        source.stop(startTime + (range.endMs - range.startMs) / 1000);
      }
    }
    sources.push(source);
  }

  return sources;
}

function connectTrack(source: AudioNode, track: Track, destination: AudioNode): void {
  const gain = destination.context.createGain();
  gain.gain.value = track.volume;

  const panner = destination.context.createStereoPanner();
  // With the default configuration, a centred mono track loses 3 dB.
  panner.channelCount = 2;
  panner.channelCountMode = 'explicit';
  panner.pan.value = track.pan;

  source.connect(gain).connect(panner).connect(destination);
}

/**
 * Copies a range of the timeline, with silence where the clip does not reach. All tracks get the
 * same length, so they stay in sync when they repeat.
 */
function copyRange(buffer: AudioBuffer, range: TimeRange, clipStartMs: number): AudioBuffer {
  const { sampleRate, numberOfChannels } = buffer;
  const toSamples = (ms: number) => Math.round((ms / 1000) * sampleRate);
  const start = toSamples(range.startMs - clipStartMs);
  const length = Math.max(1, toSamples(range.endMs - range.startMs));

  const copy = new AudioBuffer({ length, sampleRate, numberOfChannels });
  for (let ch = 0; ch < numberOfChannels; ch++) {
    const samples = buffer.getChannelData(ch).subarray(Math.max(0, start), start + length);
    copy.copyToChannel(samples, ch, Math.max(0, -start));
  }
  return copy;
}
