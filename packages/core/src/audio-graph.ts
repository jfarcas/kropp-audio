import { Clip } from './clip';
import { getSegmentSamples } from './segment-samples';
import type { Track } from './track';
import type { TimeRange } from './types';

export interface TrackSchedule {
  /** Part of the timeline to play. */
  range: TimeRange;
  loop?: boolean;
}

interface PrepareOptions {
  /** The one of the context where the tracks will sound. */
  sampleRate: number;
}

/** A track with its audio ready to start at once. */
export interface PreparedTrack {
  track: Track;
  audible: boolean;
  volume: number;
  pan: number;
  /** What sounds, with the effects applied. */
  clip: Clip;
  /** Timeline position of the first sample of `clip`. */
  startMs: number;
  endMs: number;
}

export interface ScheduledTrack {
  track: Track;
  channels: number;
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
    const { volume, pan } = track;
    const played = applyEffects(track, clip, options);
    prepared.push({
      track,
      audible,
      volume,
      pan,
      ...(loop
        ? { clip: copyRange(played, range, startMs), ...range }
        : { clip: played, startMs, endMs }),
    });
  }

  return prepared;
}

/**
 * The original audio is used without copying it, unless the track has effects to apply. With another
 * sample rate, segments cannot start on exact samples of the context and would click if not joined.
 */
function applyEffects(track: Track, clip: Clip, { sampleRate }: PrepareOptions): Clip {
  if (clip.sampleRate === sampleRate && !track.effects.hasActiveEffects) return clip;
  return new Clip(track.effects.applyEffects(clip.getAudioBuffer()));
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

  for (const preparedTrack of prepared) {
    const { track, clip, startMs, endMs } = preparedTrack;
    if (endMs <= fromMs) continue;

    const audibleFromMs = Math.max(startMs, fromMs);
    const time = startTime + (audibleFromMs - fromMs) / 1000;
    const { input, ...nodes } = connectTrack(preparedTrack, destination);
    const sources = loop
      ? [startLoop(input, clip.getAudioBuffer(), time, (audibleFromMs - startMs) / 1000)]
      : startSegments(input, clip, time, {
          startMs: audibleFromMs - startMs,
          endMs: Math.min(endMs, range.endMs) - startMs,
        });
    scheduled.push({ track, channels: clip.channels, sources, ...nodes });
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

/** Plays a range of the clip. Everything starts on exact samples, so joins are clean. */
function startSegments(
  input: AudioNode,
  { sampleRate, segments }: Clip,
  time: number,
  { startMs, endMs }: TimeRange,
): AudioBufferSourceNode[] {
  const contextRate = input.context.sampleRate;
  const startTime = Math.round(time * contextRate) / contextRate;
  const rangeStart = Math.round((startMs / 1000) * sampleRate);
  const rangeEnd = Math.round((endMs / 1000) * sampleRate);

  const sources: AudioBufferSourceNode[] = [];
  let position = 0;
  for (const { source: buffer, startSample, endSample } of segments) {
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

/** Stops the tracks at a time of their context, or now. */
export function stopTracks(scheduled: readonly ScheduledTrack[], time?: number): void {
  for (const { sources } of scheduled) {
    for (const source of sources) source.stop(time);
  }
}

/** Applies the current volume, pan, mute and solo of the tracks to what is already sounding. */
export function updateMix(scheduled: readonly ScheduledTrack[], tracks: readonly Track[]): void {
  for (const { track, channels, gain, panner } of scheduled) {
    changeSmoothly(gain, gain.gain, getGain(track, isAudible(track, tracks), channels));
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
function getGain(
  { volume, pan }: Pick<Track, 'volume' | 'pan'>,
  audible: boolean,
  channels: number,
): number {
  if (!audible) return 0;
  if (channels !== 1) return volume;
  return volume / (1 + Math.sin((Math.abs(pan) * Math.PI) / 2));
}

function connectTrack(
  { volume, pan, audible, clip }: PreparedTrack,
  destination: AudioNode,
): { input: AudioNode; gain: GainNode; panner: StereoPannerNode } {
  const { context } = destination;
  const gain = context.createGain();
  gain.gain.value = getGain({ volume, pan }, audible, clip.channels);

  const panner = context.createStereoPanner();
  // With the default configuration, a centred mono track loses 3 dB.
  panner.channelCount = 2;
  panner.channelCountMode = 'explicit';
  panner.pan.value = pan;

  gain.connect(panner).connect(destination);
  return { input: gain, gain, panner };
}

/**
 * Copies a range of the timeline, with silence where the clip does not reach. All tracks get the
 * same length, so they stay in sync when they repeat.
 */
export function copyRange(clip: Clip, range: TimeRange, clipStartMs: number): Clip {
  const { sampleRate, channels, segments } = clip;
  const toSamples = (ms: number) => Math.round((ms / 1000) * sampleRate);
  const start = toSamples(range.startMs - clipStartMs);
  const length = Math.max(1, toSamples(range.endMs - range.startMs));

  const copy = new AudioBuffer({ length, sampleRate, numberOfChannels: channels });
  for (let ch = 0; ch < channels; ch++) {
    let position = -start;
    for (const segment of segments) {
      const samples = getSegmentSamples(segment, ch);
      const from = Math.max(0, position);
      const to = Math.min(position + samples.length, length);
      if (to > from) copy.copyToChannel(samples.subarray(from - position, to - position), ch, from);
      position += samples.length;
    }
  }
  return new Clip(copy);
}
