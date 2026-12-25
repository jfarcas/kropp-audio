import { encodeWAV } from './local-processor';
import type { Track } from './track';
import type { TimeRange } from './types';

export interface TrackSchedule {
  /** Part of the timeline to play. */
  range: TimeRange;
  loop?: boolean;
}

/** A track with its audio ready to start at once. */
export interface PreparedTrack {
  track: Track;
  audible: boolean;
  buffer: AudioBuffer;
  /** Timeline position of the first sample of `buffer`. */
  startMs: number;
  endMs: number;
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
 * Joins the cuts and applies the effects of the tracks that sound in the range. It can take long
 * enough to be heard, so choose the start time after calling it.
 */
export function prepareTracks(
  tracks: readonly Track[],
  { range, loop = false }: TrackSchedule,
): PreparedTrack[] {
  const prepared: PreparedTrack[] = [];

  for (const track of tracks) {
    const clip = track.getClip();
    if (!clip || clip.isEmpty) continue;

    const startMs = clip.getOffsetMs();
    const endMs = startMs + clip.durationMs;
    if (endMs <= range.startMs || startMs >= range.endMs) continue;

    const audible = isAudible(track, tracks);
    const buffer = track.effects.applyEffects(clip.getAudioBuffer());
    prepared.push(
      loop
        ? { track, audible, buffer: copyRange(buffer, range, startMs), ...range }
        : { track, audible, buffer, startMs, endMs },
    );
  }

  return prepared;
}

/**
 * Connects each track to `destination`, with its volume and pan, and starts it. `startTime` is the
 * time of the context at which the timeline position `fromMs` sounds. Works the same for playback
 * and for offline rendering, so what is heard is what is exported.
 */
export function startTracks(
  prepared: readonly PreparedTrack[],
  destination: AudioNode,
  { range, loop = false }: TrackSchedule,
  { startTime, fromMs = range.startMs }: { startTime: number; fromMs?: number },
): ScheduledTrack[] {
  const scheduled: ScheduledTrack[] = [];

  for (const { track, audible, buffer, startMs, endMs } of prepared) {
    if (endMs <= fromMs) continue;

    const nodes = connectTrack(track, audible, buffer, destination);
    const { source } = nodes;
    source.loop = loop;

    const audibleFromMs = Math.max(startMs, fromMs);
    source.start(startTime + (audibleFromMs - fromMs) / 1000, (audibleFromMs - startMs) / 1000);
    if (endMs > range.endMs) {
      source.stop(startTime + (range.endMs - fromMs) / 1000);
    }
    scheduled.push(nodes);
  }

  return scheduled;
}

/**
 * Renders a range of the timeline with the given tracks, even if they are muted. The result has
 * one channel if all of them are mono and centred, and two otherwise.
 */
export async function renderTracks(
  tracks: readonly Track[],
  { startMs, endMs }: TimeRange,
  sampleRate: number,
): Promise<AudioBuffer> {
  // Audio that starts between two samples may be interpolated, which alters it.
  const startSample = Math.round((startMs / 1000) * sampleRate);
  const endSample = Math.round((endMs / 1000) * sampleRate);
  const range = {
    startMs: (startSample / sampleRate) * 1000,
    endMs: (endSample / sampleRate) * 1000,
  };

  const prepared = prepareTracks(tracks, { range }).map((p) => ({ ...p, audible: true }));
  if (endSample <= startSample || prepared.length === 0) {
    throw new Error('Export region contains no audio');
  }

  const isMono = prepared.every(({ track, buffer }) => {
    return buffer.numberOfChannels === 1 && track.pan === 0;
  });
  const context = new OfflineAudioContext(isMono ? 1 : 2, endSample - startSample, sampleRate);
  startTracks(prepared, context.destination, { range }, { startTime: 0 });
  return context.startRendering();
}

/**
 * Decoding filters the audio when it changes its rate. A source node in a context with another rate
 * only interpolates in Chrome, which adds false tones and dulls the high ones.
 */
export async function resample(buffer: AudioBuffer, sampleRate: number): Promise<AudioBuffer> {
  if (buffer.sampleRate === sampleRate) return buffer;

  const context = new OfflineAudioContext(1, 1, sampleRate);
  return context.decodeAudioData(await encodeWAV(buffer, 32).arrayBuffer());
}

/** Applies the current volume, pan, mute and solo of the tracks to what is already sounding. */
export function updateMix(scheduled: readonly ScheduledTrack[], tracks: readonly Track[]): void {
  for (const { track, source, gain, panner } of scheduled) {
    changeSmoothly(gain, gain.gain, getGain(track, isAudible(track, tracks), source.buffer));
    changeSmoothly(panner, panner.pan, track.pan);
  }
}

export function changeSmoothly(node: AudioNode, param: AudioParam, value: number): void {
  param.setTargetAtTime(value, node.context.currentTime, SMOOTHING_SECONDS);
}

/**
 * The panner adds the channel it moves away to the other one. In a mono track both are the same
 * audio, so this compensates the sum to keep its level on the side it is panned to.
 */
function getGain(track: Track, audible: boolean, buffer: AudioBuffer | null): number {
  if (!audible) return 0;
  if (buffer?.numberOfChannels !== 1) return track.volume;
  return track.volume / (1 + Math.sin((Math.abs(track.pan) * Math.PI) / 2));
}

function connectTrack(
  track: Track,
  audible: boolean,
  buffer: AudioBuffer,
  destination: AudioNode,
): ScheduledTrack {
  const { context } = destination;
  const source = context.createBufferSource();
  source.buffer = buffer;
  const gain = context.createGain();
  gain.gain.value = getGain(track, audible, buffer);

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
