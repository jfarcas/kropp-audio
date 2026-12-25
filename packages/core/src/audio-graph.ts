import type { Clip, ClipSegment } from './clip';
import { encodeWAV } from './local-processor';
import type { Track } from './track';
import type { TimeRange } from './types';

export interface TrackSchedule {
  /** Part of the timeline to play. */
  range: TimeRange;
  loop?: boolean;
}

/** Stretches of a buffer that sound one after another, without gaps. */
interface SegmentedAudio {
  buffer: AudioBuffer;
  segments: readonly ClipSegment[];
}

interface PrepareOptions {
  /** The one of the context where the tracks will sound. */
  sampleRate: number;
  /**
   * Copies the segments into a single one. Rendering offline takes longer with each segment, while
   * live playback has to start without waiting for the copy.
   */
  joinSegments?: boolean;
}

/** A track with its audio ready to start at once. */
export interface PreparedTrack extends SegmentedAudio {
  track: Track;
  audible: boolean;
  /** Timeline position of the first sample of the first segment. */
  startMs: number;
  endMs: number;
}

export interface ScheduledTrack {
  track: Track;
  buffer: AudioBuffer;
  /** One for each segment that sounds. */
  sources: AudioBufferSourceNode[];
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
 * Gets the audio of the tracks that sound in the range. It can take long enough to be heard, so
 * choose the start time after calling it.
 */
export function prepareTracks(
  tracks: readonly Track[],
  { range, loop = false }: TrackSchedule,
  options: PrepareOptions,
): PreparedTrack[] {
  const prepared: PreparedTrack[] = [];

  for (const track of tracks) {
    const clip = track.getClip();
    if (!clip || clip.isEmpty) continue;

    const startMs = clip.getOffsetMs();
    const endMs = startMs + clip.durationMs;
    if (endMs <= range.startMs || startMs >= range.endMs) continue;

    const audible = isAudible(track, tracks);
    const audio = getAudioWithEffects(track, clip, options);
    prepared.push(
      loop
        ? { track, audible, ...copyRange(audio, range, startMs), ...range }
        : { track, audible, ...audio, startMs, endMs },
    );
  }

  return prepared;
}

/**
 * The original audio is used without copying it, unless the track has effects to apply. With another
 * sample rate, segments cannot start on exact samples of the context and would click if not joined.
 */
function getAudioWithEffects(
  track: Track,
  clip: Clip,
  { sampleRate, joinSegments = false }: PrepareOptions,
): SegmentedAudio {
  const mustJoin = joinSegments || clip.sampleRate !== sampleRate;
  if (!mustJoin && !track.effects.hasActiveEffects) {
    return { buffer: clip.sourceBuffer, segments: clip.segments };
  }
  return toSingleSegment(track.effects.applyEffects(clip.getAudioBuffer()));
}

function toSingleSegment(buffer: AudioBuffer): SegmentedAudio {
  return { buffer, segments: [{ startSample: 0, endSample: buffer.length }] };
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

  for (const { track, audible, buffer, segments, startMs, endMs } of prepared) {
    if (endMs <= fromMs) continue;

    const audibleFromMs = Math.max(startMs, fromMs);
    const time = startTime + (audibleFromMs - fromMs) / 1000;
    const { input, ...nodes } = connectTrack(track, audible, buffer, destination);
    const sources = loop
      ? [startLoop(input, buffer, time, (audibleFromMs - startMs) / 1000)]
      : startSegments(input, { buffer, segments }, time, {
          startMs: audibleFromMs - startMs,
          endMs: Math.min(endMs, range.endMs) - startMs,
        });
    scheduled.push({ track, buffer, sources, ...nodes });
  }

  return scheduled;
}

function startLoop(
  input: AudioNode,
  buffer: AudioBuffer,
  time: number,
  offsetSeconds: number,
): AudioBufferSourceNode {
  const source = createSource(input, buffer);
  source.loop = true;
  source.start(time, offsetSeconds);
  return source;
}

/** Plays a range of the joined segments. Everything starts on exact samples, so joins are clean. */
function startSegments(
  input: AudioNode,
  { buffer, segments }: SegmentedAudio,
  time: number,
  { startMs, endMs }: TimeRange,
): AudioBufferSourceNode[] {
  const { sampleRate } = buffer;
  const contextRate = input.context.sampleRate;
  const startTime = Math.round(time * contextRate) / contextRate;
  const rangeStart = Math.round((startMs / 1000) * sampleRate);
  const rangeEnd = Math.round((endMs / 1000) * sampleRate);

  const sources: AudioBufferSourceNode[] = [];
  let position = 0;
  for (const { startSample, endSample } of segments) {
    const from = Math.max(position, rangeStart);
    const to = Math.min(position + endSample - startSample, rangeEnd);
    if (to > from) {
      const source = createSource(input, buffer);
      source.start(
        startTime + (from - rangeStart) / sampleRate,
        (startSample + from - position) / sampleRate,
        (to - from) / sampleRate,
      );
      sources.push(source);
    }
    position += endSample - startSample;
  }
  return sources;
}

function createSource(input: AudioNode, buffer: AudioBuffer): AudioBufferSourceNode {
  const source = input.context.createBufferSource();
  source.buffer = buffer;
  source.connect(input);
  return source;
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

  const prepared = prepareTracks(tracks, { range }, { sampleRate, joinSegments: true }).map(
    (p) => ({
      ...p,
      audible: true,
    }),
  );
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

/** Stops the tracks at a time of their context, or now. */
export function stopTracks(scheduled: readonly ScheduledTrack[], time?: number): void {
  for (const { sources } of scheduled) {
    for (const source of sources) source.stop(time);
  }
}

/** Applies the current volume, pan, mute and solo of the tracks to what is already sounding. */
export function updateMix(scheduled: readonly ScheduledTrack[], tracks: readonly Track[]): void {
  for (const { track, buffer, gain, panner } of scheduled) {
    changeSmoothly(gain, gain.gain, getGain(track, isAudible(track, tracks), buffer));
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
function getGain(track: Track, audible: boolean, buffer: AudioBuffer): number {
  if (!audible) return 0;
  if (buffer.numberOfChannels !== 1) return track.volume;
  return track.volume / (1 + Math.sin((Math.abs(track.pan) * Math.PI) / 2));
}

function connectTrack(
  track: Track,
  audible: boolean,
  buffer: AudioBuffer,
  destination: AudioNode,
): { input: AudioNode; gain: GainNode; panner: StereoPannerNode } {
  const { context } = destination;
  const gain = context.createGain();
  gain.gain.value = getGain(track, audible, buffer);

  const panner = context.createStereoPanner();
  // With the default configuration, a centred mono track loses 3 dB.
  panner.channelCount = 2;
  panner.channelCountMode = 'explicit';
  panner.pan.value = track.pan;

  gain.connect(panner).connect(destination);
  return { input: gain, gain, panner };
}

/**
 * Copies a range of the timeline, with silence where the clip does not reach. All tracks get the
 * same length, so they stay in sync when they repeat.
 */
function copyRange(
  { buffer, segments }: SegmentedAudio,
  range: TimeRange,
  clipStartMs: number,
): SegmentedAudio {
  const { sampleRate, numberOfChannels } = buffer;
  const toSamples = (ms: number) => Math.round((ms / 1000) * sampleRate);
  const start = toSamples(range.startMs - clipStartMs);
  const length = Math.max(1, toSamples(range.endMs - range.startMs));

  const copy = new AudioBuffer({ length, sampleRate, numberOfChannels });
  for (let ch = 0; ch < numberOfChannels; ch++) {
    const source = buffer.getChannelData(ch);
    let position = -start;
    for (const { startSample, endSample } of segments) {
      const from = Math.max(0, position);
      const to = Math.min(position + endSample - startSample, length);
      const toSource = startSample - position;
      if (to > from) copy.copyToChannel(source.subarray(from + toSource, to + toSource), ch, from);
      position += endSample - startSample;
    }
  }
  return toSingleSegment(copy);
}
