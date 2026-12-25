import type { Track } from './track';
import type { TimeRange } from './types';

export interface TrackSchedule {
  /** Part of the timeline to play. */
  range: TimeRange;
  /** Time of the context at which the range starts to sound. */
  startTime: number;
  loop?: boolean;
}

export interface ScheduledTrack {
  track: Track;
  source: AudioBufferSourceNode;
  gain: GainNode;
  panner: StereoPannerNode;
}

/** Time constant of the changes made while sounding. An instant change would click. */
const SMOOTHING_SECONDS = 0.01;

/** A track is silenced by its mute, or by the solo of another track. */
export function isAudible(track: Track, tracks: readonly Track[]): boolean {
  return tracks.some((t) => t.solo) ? track.solo : !track.muted;
}

/**
 * Connects the audio of each track to `destination`, with its effects, volume and pan. Works the
 * same for playback and for offline rendering, so what is heard is what is exported.
 */
export function scheduleTracks(
  tracks: readonly Track[],
  destination: AudioNode,
  { range, startTime, loop = false }: TrackSchedule,
): ScheduledTrack[] {
  const scheduled: ScheduledTrack[] = [];

  for (const track of tracks) {
    const clip = track.getClip();
    if (!clip || clip.isEmpty) continue;

    const clipStartMs = clip.getOffsetMs();
    const clipEndMs = clipStartMs + clip.durationMs;
    if (clipEndMs <= range.startMs || clipStartMs >= range.endMs) continue;

    const buffer = track.effects.applyEffects(clip.getAudioBuffer());
    const nodes = connectTrack(track, isAudible(track, tracks), destination);
    const { source } = nodes;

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
    scheduled.push(nodes);
  }

  return scheduled;
}

/** Applies the current volume, pan, mute and solo of the tracks to what is already sounding. */
export function updateMix(scheduled: readonly ScheduledTrack[], tracks: readonly Track[]): void {
  for (const { track, gain, panner } of scheduled) {
    changeSmoothly(gain, gain.gain, isAudible(track, tracks) ? track.volume : 0);
    changeSmoothly(panner, panner.pan, track.pan);
  }
}

export function changeSmoothly(node: AudioNode, param: AudioParam, value: number): void {
  param.setTargetAtTime(value, node.context.currentTime, SMOOTHING_SECONDS);
}

function connectTrack(track: Track, audible: boolean, destination: AudioNode): ScheduledTrack {
  const { context } = destination;
  const source = context.createBufferSource();
  const gain = context.createGain();
  gain.gain.value = audible ? track.volume : 0;

  const panner = context.createStereoPanner();
  // With the default configuration, a centred mono track loses 3 dB.
  panner.channelCount = 2;
  panner.channelCountMode = 'explicit';
  panner.pan.value = track.pan;

  source.connect(gain).connect(panner).connect(destination);
  return { track, source, gain, panner };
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
