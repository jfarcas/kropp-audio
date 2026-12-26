import { Clip } from './clip';
import type { Curve } from './curve';
import { BLOCK_SAMPLES, type ClipClock, CurveFollower, SCHEDULED_SECONDS } from './curve-follower';
import {
  createEffectNodes,
  createPanner,
  createSilence,
  getEffectLatency,
  getPreparationSeconds,
  getWarmUpSeconds,
} from './effect-nodes';
import { getDecodedAudio } from './media-audio';
import { getPlayedRanges, toPlayedMs, toTimelineMs } from './played-ranges';
import { getSegmentSamples } from './segment-samples';
import type { Track } from './track';
import { type EffectSound, getTrackSound, type TrackSound } from './track-sound';
import type { TimeRange } from './types';

export interface TrackSchedule {
  /** Part of the timeline to play. */
  range: TimeRange;
  /** Parts of the range that are skipped. They are sorted, disjoint and inside it. */
  gaps?: readonly TimeRange[];
  loop?: boolean;
}

interface PrepareOptions {
  /** The one of the context where the tracks will sound. */
  sampleRate: number;
  /** Makes all the tracks sound, even if they are muted. */
  ignoreMute?: boolean;
}

/** A track with its audio ready to start at once. */
export interface PreparedTrack {
  track: Track;
  /** The clip of the track, whose time is the one of `sound`. */
  trackClip: Clip;
  /** Timeline position of the start of `trackClip`. */
  offsetMs: number;
  sound: TrackSound;
  /** The audio that is played: `trackClip`, or a segment for each range that is repeated. */
  clip: Clip;
  /** Timeline position of the first sample of `clip`. */
  startMs: number;
  endMs: number;
}

export interface ScheduledTrack {
  track: Track;
  trackClip: Clip;
  /** The effects that it goes through, in their order. */
  effectIds: string[];
  /** One for each segment that sounds, and a silent one if its effects delay the audio. */
  sources: AudioBufferSourceNode[];
  /** In the order of `getCurves`. */
  followers: CurveFollower[];
}

interface StartOptions {
  /** Time of the context at which the timeline position `fromMs` sounds. */
  startTime: number;
  fromMs?: number;
  /** The curves are scheduled until this time. See `scheduleCurves`. */
  untilTime?: number;
}

/** Time constant of the changes made while sounding. An instant change would click. */
const SMOOTHING_SECONDS = 0.01;

/** A track is silenced by its mute, or by the solo of another track. */
export function isAudible(track: Track, tracks: readonly Track[]): boolean {
  return tracks.some((t) => t.solo) ? track.solo : !track.muted;
}

/**
 * Gets the audio of the decoded tracks that sound in the range. It can take long enough to be heard, so
 * choose the start time after calling it.
 */
export function prepareTracks(
  tracks: readonly Track[],
  { range, gaps, loop = false }: TrackSchedule,
  { sampleRate, ignoreMute = false }: PrepareOptions,
): PreparedTrack[] {
  const ranges = getPlayedRanges({ range, gaps });
  const prepared: PreparedTrack[] = [];

  for (const track of tracks) {
    const clip = track.getClip();
    if (!clip || clip.isEmpty || clip.media) continue;

    const startMs = clip.getOffsetMs();
    const endMs = startMs + clip.durationMs;
    if (!ranges.some((r) => endMs > r.startMs && startMs < r.endMs)) continue;

    const played = joinForSampleRate(clip, sampleRate);
    prepared.push({
      track,
      trackClip: clip,
      offsetMs: startMs,
      sound: getTrackSound(track, clip, ignoreMute || isAudible(track, tracks)),
      ...(loop
        ? { clip: Clip.join(ranges.map((r) => copyRange(played, r, startMs))), ...range }
        : { clip: played, startMs, endMs }),
    });
  }

  return prepared;
}

/**
 * The original audio is used without copying it, unless its sample rate is another one. Then,
 * segments cannot start on exact samples of the context and would click if not joined.
 */
function joinForSampleRate(clip: Clip, sampleRate: number): Clip {
  return clip.sampleRate === sampleRate ? clip : new Clip(clip.getAudioBuffer());
}

/**
 * How long before the start time the tracks have to be started, in whole blocks. The effects that
 * delay the audio get it before, so all the tracks sound in time.
 */
export function getLeadSeconds(prepared: readonly PreparedTrack[], sampleRate: number): number {
  const seconds = prepared.map(({ sound }) =>
    Math.max(
      0,
      ...sound.effects.map(
        ({ type }, i) =>
          getLatency(sound.effects.slice(i), sampleRate) + getPreparationSeconds(type),
      ),
    ),
  );
  const blockSeconds = BLOCK_SAMPLES / sampleRate;
  return Math.ceil(Math.max(0, ...seconds) / blockSeconds) * blockSeconds;
}

/** How much audio before a position is needed to sound as if everything before it had sounded. */
export function getMixWarmUpSeconds(prepared: readonly PreparedTrack[]): number {
  return Math.max(
    0,
    ...prepared.map(({ sound }) =>
      sound.effects.reduce((sum, fx) => sum + getWarmUpSeconds(fx), 0),
    ),
  );
}

/** The audio reaches the first of these effects this long before it sounds. */
function getLatency(effects: readonly EffectSound[], sampleRate: number): number {
  return effects.reduce((sum, { type }) => sum + getEffectLatency(type, sampleRate), 0);
}

/**
 * Connects each track to `destination`, with its effects, volume and pan, and starts it. Works the
 * same for playback and for offline rendering, so what is heard is what is exported. See
 * `getLeadSeconds` for the earliest start time.
 */
export function startTracks(
  prepared: readonly PreparedTrack[],
  destination: AudioNode,
  { range, gaps, loop = false }: TrackSchedule,
  { startTime, fromMs = range.startMs, untilTime = startTime + SCHEDULED_SECONDS }: StartOptions,
): ScheduledTrack[] {
  const scheduled: ScheduledTrack[] = [];
  const ranges = getPlayedRanges({ range, gaps });
  const toPlayed = (ms: number) => toPlayedMs(ranges, ms);

  for (const preparedTrack of prepared) {
    const { track, trackClip, offsetMs, sound, clip, startMs, endMs } = preparedTrack;
    if (endMs <= fromMs) continue;

    const playedFromMs = toPlayed(Math.max(startMs, fromMs));
    // A clip that starts in a gap is heard from the end of the gap.
    const audibleFromMs = toTimelineMs(ranges, playedFromMs);
    const time = startTime + (playedFromMs - toPlayed(fromMs)) / 1000;
    const clock: ClipClock = {
      startTime: time,
      startMs: audibleFromMs - offsetMs,
      ranges: ranges.map((r, i) => {
        const rangeStartMs = r.startMs - offsetMs;
        // What repeats has whole samples.
        const durationMs = loop
          ? (clip.segments[i].endSample / clip.sampleRate) * 1000
          : r.endMs - r.startMs;
        return { startMs: rangeStartMs, endMs: rangeStartMs + durationMs };
      }),
      loop,
    };
    const { input, followers } = connectTrack(preparedTrack, destination, clock);
    for (const follower of followers) follower.scheduleUntil(untilTime);

    const { sampleRate } = destination.context;
    const latency = getLatency(sound.effects, sampleRate);
    const sourceTime = time - latency;
    const sources = loop
      ? [startLoop(input, clip.getAudioBuffer(), sourceTime, playedFromMs / 1000)]
      : startSegments(
          input,
          clip,
          sourceTime,
          ranges.map((r) => ({
            startMs: Math.max(r.startMs, audibleFromMs) - startMs,
            endMs: Math.min(r.endMs, endMs) - startMs,
          })),
        );
    if (!loop && latency > 0) {
      // The effects only output the audio that they have delayed while they get more.
      const silence = createSilence(destination.context, latency + BLOCK_SAMPLES / sampleRate);
      silence.connect(input);
      const playedMs = toPlayed(endMs) - playedFromMs;
      silence.start(roundToSample(sourceTime + playedMs / 1000, sampleRate));
      sources.push(silence);
    }
    const effectIds = sound.effects.map(({ id }) => id);
    scheduled.push({ track, trackClip, effectIds, sources, followers });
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
  const { sampleRate } = input.context;
  source.start(roundToSample(time, sampleRate), roundToSample(offsetSeconds, sampleRate));
  return source;
}

function roundToSample(seconds: number, sampleRate: number): number {
  return Math.round(seconds * sampleRate) / sampleRate;
}

/**
 * Plays ranges of the clip one right after another, without the ones that are empty. Everything
 * starts on exact samples, so joins are clean.
 */
function startSegments(
  input: AudioNode,
  { sampleRate, segments }: Clip,
  time: number,
  ranges: readonly TimeRange[],
): AudioBufferSourceNode[] {
  const startTime = roundToSample(time, input.context.sampleRate);

  const sources: AudioBufferSourceNode[] = [];
  let playedSamples = 0;
  for (const { startMs, endMs } of ranges) {
    const rangeStart = Math.round((startMs / 1000) * sampleRate);
    const rangeEnd = Math.round((endMs / 1000) * sampleRate);
    if (rangeEnd <= rangeStart) continue;

    let position = 0;
    for (const { source: clipSource, startSample, endSample } of segments) {
      const from = Math.max(position, rangeStart);
      const to = Math.min(position + endSample - startSample, rangeEnd);
      if (to > from) {
        const source = createSource(input, getDecodedAudio(clipSource));
        source.start(
          startTime + (playedSamples + from - rangeStart) / sampleRate,
          (startSample + from - position) / sampleRate,
          (to - from) / sampleRate,
        );
        sources.push(source);
      }
      position += endSample - startSample;
    }
    playedSamples += rangeEnd - rangeStart;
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

/**
 * Applies the current sound of the tracks to what is already sounding. `now` is the time of the
 * context, and has to be read once so everything changes together. Returns false if the
 * effects of a track are not the same ones, or not in the same order. Then it has to start again.
 */
export function updateMix(
  scheduled: readonly ScheduledTrack[],
  tracks: readonly Track[],
  now: number,
): boolean {
  let isUpdated = true;
  for (const { track, trackClip, effectIds, followers } of scheduled) {
    const sound = getTrackSound(track, trackClip, isAudible(track, tracks));
    const isSameChain =
      sound.effects.length === effectIds.length &&
      sound.effects.every(({ id }, i) => id === effectIds[i]);
    if (!isSameChain) {
      isUpdated = false;
      continue;
    }
    getCurves(sound).forEach((curve, i) => {
      followers[i].follow(curve, now);
    });
  }
  return isUpdated;
}

/** Has to be called every few seconds while the tracks sound, or they stop following the curves. */
export function scheduleCurves(scheduled: readonly ScheduledTrack[], now: number): void {
  for (const { followers } of scheduled) {
    for (const follower of followers) follower.keepScheduled(now);
  }
}

function getCurves({ effects, level, pan }: TrackSound): Curve[] {
  return [...effects.flatMap(({ values }) => values), level, pan];
}

export function changeSmoothly(node: AudioNode, param: AudioParam, value: number): void {
  param.setTargetAtTime(value, node.context.currentTime, SMOOTHING_SECONDS);
}

/** Connects the effects, the volume and the pan of a track, which follow its clip. */
function connectTrack(
  { sound, trackClip }: PreparedTrack,
  destination: AudioNode,
  clock: ClipClock,
): { input: AudioNode; followers: CurveFollower[] } {
  const { context } = destination;
  const { effects } = sound;
  const latencies = effects.map((_, i) => getLatency(effects.slice(i), context.sampleRate));
  const chain = effects.map((effect) => createEffectNodes(effect, context));
  // The filters lose their state if the number of channels changes from one segment to another.
  for (const { input } of chain.slice(0, 1)) {
    input.channelCount = trackClip.channels;
    input.channelCountMode = 'explicit';
  }

  const gain = context.createGain();
  const panner = createPanner(context);
  gain.connect(panner).connect(destination);
  const inputs = [...chain.map(({ input }) => input), gain];
  chain.forEach(({ output }, i) => {
    output.connect(inputs[i + 1]);
  });

  // The curves of an effect are applied before the delay of that effect and of the next ones.
  const targets: { param: AudioParam; latency: number; changesAtOnce?: boolean }[] = [
    ...chain.flatMap(({ params, changesAtOnce }, i) =>
      params.map((param) => ({ param, changesAtOnce, latency: latencies[i] })),
    ),
    { param: gain.gain, latency: 0 },
    { param: panner.pan, latency: 0 },
  ];
  const followers = getCurves(sound).map((curve, i) => {
    const { param, latency, changesAtOnce } = targets[i];
    const startTime = clock.startTime - latency;
    return new CurveFollower(
      param,
      curve,
      { ...clock, startTime },
      {
        sampleRate: context.sampleRate,
        changesAtOnce,
      },
    );
  });
  return { input: inputs[0], followers };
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
