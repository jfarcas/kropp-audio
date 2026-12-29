import {
  changeSmoothly,
  getLeadSeconds,
  getMixWarmUpSeconds,
  isAudible,
  type PreparedTrack,
  prepareTracks,
  type ScheduledTrack,
  scheduleCurves,
  startTracks,
  stopTracks,
  type TrackSchedule,
  updateMix,
} from './audio-graph';
import { Clip } from './clip';
import { Decoder } from './decoder';
import { measureCompressor } from './effect-nodes';
import type { Effect } from './effects';
import type { IEventBus } from './event-bus';
import { EventBus } from './event-bus';
import { MediaAudio, type MediaAudioSource, NotDecodedError } from './media-audio';
import { MediaPlayer } from './media-player';
import { mergeIntervals } from './merge-intervals';
import { createMixdown } from './mixdown';
import { PeakProvider } from './peak-provider';
import { getDurationMs, getPlayedRanges, toPlayedMs, toTimelineMs } from './played-ranges';
import type { Region } from './region';
import { Timeline } from './timeline';
import { Track, type TrackOwner } from './track';
import type {
  ExportOptions,
  KroppAudioEngineOptions,
  PlaySelectionOptions,
  TimeRange,
  TrackOptions,
} from './types';
import { type ApplyEdit, UndoStack } from './undo-stack';
import { createWAV, encodeWAVHeader, encodeWAVSamples } from './wav';

const DEFAULT_SAMPLE_RATE = 44100;

/** Margin for all the tracks to start at the same instant. */
const START_MARGIN_SECONDS = 0.02;
/** The one of a change while they sound. It is longer, because a late change would click. */
const CHANGE_MARGIN_SECONDS = 0.05;

/** The tracks that replace the ones that sound come in gradually. An instant change would click. */
const REPLACEMENT_SECONDS = 0.01;
/** The longest time that the effects process audio before they are heard after a change. */
const MAX_WARM_UP_SECONDS = 0.1;

/** With more tracks, playback and editing can be slow. It is not a limit. */
const RECOMMENDED_MAX_TRACKS = 16;

export interface KroppAudioEvents {
  'engine:ready': undefined;
  'engine:destroy': undefined;
  'track:added': { track: Track; index: number };
  'track:removed': { track: Track; index: number };
  'track:reordered': { tracks: Track[] };
  /** Name, mix, clip, offset, effects or regions. An edit can emit it several times. */
  'track:changed': { track: Track };
  /** Adding a track has just passed the recommended number. Undo and redo do not emit it. */
  'track:count-high': { count: number; recommendedMax: number };
  /** Duration, playhead, zoom or scroll. */
  'timeline:changed': undefined;
  'selection:changed': { trackId: string; region: Region | null };
  'selections:changed': { trackId: string; regions: Region[] };
  'selections:cleared': { trackId: string };
  'playback:started': undefined;
  'playback:paused': { timeMs: number };
  'playback:stopped': undefined;
  'playback:time': { timeMs: number };
  'playback:ended': undefined;
  /** The audio of `addTrackFromMedia` cannot start or stops arriving. Playback has been paused. */
  'playback:error': { error: Error };
  'edit:cut': { trackId: string; regions: Region[] };
  'edit:trim': { trackId: string; regions: Region[] };
  'edit:split': { trackId: string; timeMs: number };
  'edit:undo': { action: string };
  'edit:redo': { action: string };
  'export:start': { format: string };
  'export:progress': { percent: number };
  'export:complete': { blob: Blob; duration: number };
  'export:error': { error: Error };
  'decode:start': { trackId: string };
  'decode:progress': { trackId: string; percent: number };
  'decode:complete': { trackId: string; duration: number };
  'decode:error': { trackId: string; error: Error };
  'effect:added': { trackId: string; effect: Effect };
  'effect:removed': { trackId: string; effect: Effect };
  'effect:updated': { trackId: string; effect: Effect };
  'effect:bypassed': { trackId: string; effect: Effect; bypassed: boolean };
}

type EventBusMap = KroppAudioEvents & Record<string, unknown>;

interface Playback {
  range: TimeRange;
  /** Parts of the range that are skipped. */
  gaps: readonly TimeRange[];
  loop: boolean;
  /** The range ends where the timeline ends, also if its duration changes. */
  untilTimelineEnd: boolean;
  /** Time of the audio context at which the position `fromMs` sounds. */
  startTime: number;
  fromMs: number;
  /** The tracks or their audio have changed, and what sounds has to be updated. */
  isStale: boolean;
  output: GainNode;
  /** Between the tracks and `output`, to replace all the tracks at once. */
  tracksOutput: GainNode;
  /** Time of the audio context at which the current tracks have replaced the previous ones. */
  replacedAt: number;
  scheduledTracks: ScheduledTrack[];
  /** It plays instead of the scheduled tracks when the audio is not decoded. */
  mediaPlayer: MediaPlayer | null;
  timer: ReturnType<typeof setInterval>;
}

type PlaybackOptions = TrackSchedule & Partial<Pick<Playback, 'untilTimelineEnd'>>;

export class KroppAudioEngine {
  private tracks: Map<string, Track> = new Map();
  private trackOrder: string[] = [];
  private timeline: Timeline;
  private decoder: Decoder;
  private peakProvider: PeakProvider;
  private eventBus: EventBus<EventBusMap>;
  private undoStack: UndoStack;
  private audioContext: AudioContext | null = null;
  private readonly sampleRate: number;
  private _masterVolume = 1;
  private playback: Playback | null = null;
  /** Calls to play() and playSelection() that wait for the audio context. */
  private readonly pendingStarts = new Set<symbol>();
  private trackOwner: TrackOwner = {
    applyEdit: (...edit) => this.applyEdit(...edit),
    clipChanged: () => this.updateTracksAudio(),
    mixChanged: () => {
      // The scheduled tracks can have another clip, and refreshing them also applies the mix.
      if (!this.playback || this.playback.isStale) return;
      const { currentTime } = this.getAudioContext();
      const isUpdated = updateMix(this.playback.scheduledTracks, this.getAllTracks(), currentTime);
      this.playback.isStale = !isUpdated;
    },
    trackChanged: (track) => {
      if (this.tracks.has(track.id)) this.eventBus.emit('track:changed', { track });
    },
  };

  constructor(options?: KroppAudioEngineOptions) {
    this.eventBus = new EventBus<EventBusMap>();
    this.timeline = new Timeline(() => this.eventBus.emit('timeline:changed', undefined as never));
    this.sampleRate = options?.sampleRate ?? DEFAULT_SAMPLE_RATE;
    this.decoder = new Decoder(() => this.getAudioContext());
    this.peakProvider = new PeakProvider();
    this.undoStack = new UndoStack(options?.maxUndoLevels);

    const isAvailable = typeof AudioContext !== 'undefined';
    if (isAvailable && options?.autoCreateAudioContext !== false) {
      this.getAudioContext();
    }

    // Deferred so that listeners added right after creating the engine receive it.
    queueMicrotask(() => this.eventBus.emit('engine:ready', undefined as never));
  }

  private getAudioContext(): AudioContext {
    this.audioContext ??= new AudioContext({ sampleRate: this.sampleRate });
    return this.audioContext;
  }

  /** Listening volume, from 0 to 1. It does not affect the export. */
  get masterVolume(): number {
    return this._masterVolume;
  }

  set masterVolume(value: number) {
    this._masterVolume = Math.max(0, Math.min(1, value));
    if (this.playback) {
      const { output } = this.playback;
      changeSmoothly(output, output.gain, this._masterVolume);
    }
  }

  async addTrackFromFile(file: File, options?: TrackOptions): Promise<Track> {
    return this.addTrackFromFiles([file], options);
  }

  /**
   * Joins the files in one track, one after another in the given order, so a cut can go from one to
   * the next. If one of them cannot be loaded, no track is added.
   *
   * Create the engine with the `sampleRate` of the files. With another one, the browser converts
   * each file on its own, which can leave a small click where two of them join.
   */
  async addTrackFromFiles(files: readonly File[], options?: TrackOptions): Promise<Track> {
    const trackId = crypto.randomUUID();
    this.eventBus.emit('decode:start', { trackId });

    try {
      // One at a time: the bytes of each file are released before reading the next one.
      const clips: Clip[] = [];
      for (const file of files) {
        const { audioBuffer } = await this.decoder.decodeFile(file, (filePercent) => {
          const percent = Math.round((clips.length * 100 + filePercent) / files.length);
          this.eventBus.emit('decode:progress', { trackId, percent });
        });
        clips.push(new Clip(audioBuffer));
      }

      return this.addDecodedTrack(trackId, Clip.join(clips), options);
    } catch (error) {
      this.eventBus.emit('decode:error', { trackId, error: error as Error });
      throw error;
    }
  }

  async addTrackFromUrl(url: string, options?: TrackOptions): Promise<Track> {
    const trackId = crypto.randomUUID();
    this.eventBus.emit('decode:start', { trackId });

    try {
      const decoded = await this.decoder.decodeUrl(url, (percent) => {
        this.eventBus.emit('decode:progress', { trackId, percent });
      });

      return this.addDecodedTrack(trackId, new Clip(decoded.audioBuffer), options);
    } catch (error) {
      this.eventBus.emit('decode:error', { trackId, error: error as Error });
      throw error;
    }
  }

  /**
   * Adds long audio without decoding it, so it takes little memory. It has to be the only track.
   * It can be cut, but not exported or moved, and has no pan, effects or automation. At each cut,
   * playback jumps over the removed audio, with a possible short gap.
   *
   * For exact positions, use WAV or MP3 with a constant bit rate. In Chrome, an MP3 with a variable
   * one can sound seconds away from the playhead after seeking.
   */
  async addTrackFromMedia(source: MediaAudioSource, options?: TrackOptions): Promise<Track> {
    if (options?.pan) throw new NotDecodedError('pan');
    const audio = await MediaAudio.load(source);
    try {
      return this.addTrack(new Clip(audio), options);
    } catch (error) {
      audio.release();
      throw error;
    }
  }

  addTrack(clip: Clip, options?: TrackOptions): Track {
    const track = this.createTrack(crypto.randomUUID(), clip, options);
    const index = this.trackOrder.length;
    this.applyEdit(
      'add-track',
      () => this.showTrack(track, index),
      () => this.hideTrack(track),
    );
    this.reportHighTrackCount();
    return track;
  }

  removeTrack(trackId: string): void {
    const track = this.tracks.get(trackId);
    if (!track) return;

    const index = this.trackOrder.indexOf(trackId);
    this.applyEdit(
      'remove-track',
      () => this.hideTrack(track),
      () => this.showTrack(track, index),
    );
  }

  /** Cuts the selected regions of all the tracks as one edit, and returns the tracks it changes. */
  cutSelections(): Track[] {
    const cuts = this.getAllTracks().flatMap((track) => {
      const edited = track.getClipWithoutSelections();
      if (!edited) return [];
      const regions = track.getSelectedRegions();
      return [{ track, regions, edit: track.createClipEdit(edited, regions) }];
    });
    if (cuts.length === 0) return [];

    this.applyEdit(
      'cut',
      () => {
        for (const { edit } of cuts) edit.execute();
      },
      () => {
        for (const { edit } of cuts) edit.undo();
      },
    );
    for (const { track, regions } of cuts) {
      track.clearSelections();
      this.eventBus.emit('edit:cut', { trackId: track.id, regions });
    }
    return cuts.map(({ track }) => track);
  }

  /**
   * Splits a track where the playhead is. The track keeps the first half, and the second one goes
   * to another track with the same volume, pan, mute, solo, colour and effects. Each half keeps
   * its markers, its automation and the fades of its ranges. The first one keeps the fade in, and
   * the second one the fade out.
   */
  splitAtPlayhead(trackId: string): Track {
    const track = this.tracks.get(trackId);
    if (!track) throw new Error(`Track not found: ${trackId}`);
    const original = track.getClip();
    if (!original) throw new Error('No clip loaded');

    const timeMs = this.timeline.playheadMs;
    const splitMs = timeMs - original.getOffsetMs();
    const [firstHalf, secondHalf] = track.split(splitMs);
    const { name, volume, pan, muted, solo, color } = track;
    const splitTrack = this.createTrack(crypto.randomUUID(), secondHalf, {
      name: `${name} (Split)`,
      volume,
      pan,
      muted,
      solo,
      color,
    });
    splitTrack.copyFromTime(track, splitMs);

    const index = this.trackOrder.length;
    const edit = track.createClipEdit(
      firstHalf,
      [{ startMs: splitMs, endMs: Number.POSITIVE_INFINITY }],
      { fadeOutMs: 0, fadeOutCurve: 'linear' },
    );
    this.applyEdit(
      'split',
      () => {
        edit.execute();
        this.showTrack(splitTrack, index);
      },
      () => {
        this.hideTrack(splitTrack);
        edit.undo();
      },
    );
    this.eventBus.emit('edit:split', { trackId, timeMs });
    this.reportHighTrackCount();
    return splitTrack;
  }

  private getMediaTrack(): Track | undefined {
    return this.getAllTracks().find((track) => track.getClip()?.media);
  }

  private createTrack(trackId: string, clip: Clip, options?: TrackOptions): Track {
    if (this.tracks.size > 0 && (clip.media || this.getMediaTrack())) {
      throw new Error('Audio that is not decoded has to be the only track');
    }
    const bus = this.eventBus as unknown as IEventBus<Record<string, unknown>>;
    const name = options?.name ?? this.getDefaultTrackName();
    const track = new Track(trackId, bus, { ...options, name }, this.trackOwner);
    track.setClip(clip);
    return track;
  }

  /** The first of "Track 1", "Track 2"... that no track has. */
  private getDefaultTrackName(): string {
    const names = new Set(this.getAllTracks().map((track) => track.name));
    let number = 1;
    while (names.has(`Track ${number}`)) number++;
    return `Track ${number}`;
  }

  private addDecodedTrack(trackId: string, clip: Clip, options?: TrackOptions): Track {
    const track = this.createTrack(trackId, clip, options);
    const index = this.trackOrder.length;
    this.recordEdit(
      'add-track',
      () => this.showTrack(track, index),
      () => this.hideTrack(track),
    );
    this.insertTrack(track, index);

    this.eventBus.emit('decode:complete', { trackId, duration: clip.durationMs / 1000 });
    this.eventBus.emit('track:added', { track, index });
    this.reportHighTrackCount();
    return track;
  }

  /** Has to be called after adding each track. Only the first one over the number is reported. */
  private reportHighTrackCount(): void {
    const count = this.tracks.size;
    if (count !== RECOMMENDED_MAX_TRACKS + 1) return;
    this.eventBus.emit('track:count-high', { count, recommendedMax: RECOMMENDED_MAX_TRACKS });
  }

  private insertTrack(track: Track, index: number): void {
    this.tracks.set(track.id, track);
    this.trackOrder.splice(index, 0, track.id);
    this.updateTracksAudio();
  }

  private showTrack(track: Track, index: number): void {
    this.insertTrack(track, index);
    this.eventBus.emit('track:added', { track, index });
  }

  private hideTrack(track: Track): void {
    const index = this.trackOrder.indexOf(track.id);
    this.tracks.delete(track.id);
    this.trackOrder = this.trackOrder.filter((id) => id !== track.id);
    this.updateTracksAudio();
    this.eventBus.emit('track:removed', { track, index });
  }

  private recordEdit(...[description, execute, undo, mergeKey]: Parameters<ApplyEdit>): void {
    this.undoStack.push({ id: crypto.randomUUID(), description, execute, undo, mergeKey });
  }

  private applyEdit(...edit: Parameters<ApplyEdit>): void {
    this.recordEdit(...edit);
    const [, execute] = edit;
    execute();
  }

  getTrack(trackId: string): Track | undefined {
    return this.tracks.get(trackId);
  }

  getAllTracks(): Track[] {
    return this.trackOrder
      .map((id) => this.tracks.get(id))
      .filter((t): t is Track => t !== undefined);
  }

  private getAudibleTracks(): Track[] {
    const tracks = this.getAllTracks();
    return tracks.filter((t) => t.hasAudio() && isAudible(t, tracks));
  }

  /**
   * Plays from the playhead, or from the beginning if the playhead is at the end. Muted tracks
   * also run, in silence, so they can be brought in at any moment.
   */
  async play(): Promise<void> {
    if (!this.hasAudio()) return;

    await this.startWhenReady(() => {
      if (this.playback) return;

      const { playheadMs, durationMs } = this.timeline;
      this.startPlayback({
        range: { startMs: playheadMs < durationMs ? playheadMs : 0, endMs: durationMs },
        untilTimelineEnd: true,
      });
    });
  }

  /**
   * Plays from the start of the first selected region of a track to the end of the last one. With
   * `skipGaps`, only the regions. The other tracks also sound.
   */
  async playSelection(options?: PlaySelectionOptions): Promise<void> {
    const trackId = options?.trackId;
    const track = this.getAllTracks().find(
      (t) => (trackId === undefined || t.id === trackId) && t.getSelectedRegions().length > 0,
    );
    const clip = track?.getClip();
    if (!track || !clip) return;

    const offsetMs = clip.getOffsetMs();
    const clipEndMs = offsetMs + clip.durationMs;
    const regions = mergeIntervals(
      track
        .getSelectedRegions()
        .map((r) => [
          this.alignToSample(Math.max(0, offsetMs + r.startMs)),
          this.alignToSample(Math.min(offsetMs + r.endMs, clipEndMs)),
        ]),
    );
    if (regions.length === 0) return;

    const range = { startMs: regions[0][0], endMs: regions[regions.length - 1][1] };
    const gaps = regions
      .slice(1)
      .map(([startMs], i) => ({ startMs: regions[i][1], endMs: startMs }));

    await this.startWhenReady(() => {
      this.stopPlayback();
      this.startPlayback({ range, gaps: options?.skipGaps ? gaps : [], loop: options?.loop });
    });
  }

  /** The regions have whole samples, so each one starts exactly where the previous one ends. */
  private alignToSample(timeMs: number): number {
    return (Math.round((timeMs / 1000) * this.sampleRate) / this.sampleRate) * 1000;
  }

  /**
   * Moves the playhead. During playback, the sound continues from the new position to the end of
   * the timeline, even if only the selection was playing.
   */
  seek(timeMs: number): void {
    this.timeline.playheadMs = timeMs;
    const { playheadMs } = this.timeline;
    if (this.playback) {
      this.stopPlayback();
      this.schedulePlayback({
        range: { startMs: playheadMs, endMs: this.timeline.durationMs },
        untilTimelineEnd: true,
      });
    }
    this.eventBus.emit('playback:time', { timeMs: playheadMs });
  }

  /** Also true while playback is starting, before `playback:started`. */
  get isPlaying(): boolean {
    return this.playback !== null || this.pendingStarts.size > 0;
  }

  /** Also cancels a playback that is still starting. */
  pause(): void {
    this.pendingStarts.clear();
    if (!this.playback) return;

    this.timeline.playheadMs = this.getPlaybackPosition(this.playback);
    this.stopPlayback();
    this.eventBus.emit('playback:paused', { timeMs: this.timeline.playheadMs });
  }

  /** Also cancels a playback that is still starting. */
  stop(): void {
    this.pendingStarts.clear();
    this.stopPlayback();
    this.timeline.playheadMs = 0;
    this.eventBus.emit('playback:stopped', undefined as never);
  }

  private hasAudio(): boolean {
    return this.getAllTracks().some((t) => t.hasAudio());
  }

  private async resumeAudioContext(): Promise<void> {
    const context = this.getAudioContext();
    // Some browsers only resume it during the user action, so nothing can be awaited before. Safari
    // also stops it while something else uses the audio, such as a phone call.
    await Promise.all([
      context.state === 'running' ? undefined : context.resume(),
      measureCompressor(),
    ]);
  }

  /** Calls `start` when the audio context runs, unless pause() or stop() is called before. */
  private async startWhenReady(start: () => void): Promise<void> {
    const pendingStart = Symbol();
    this.pendingStarts.add(pendingStart);
    try {
      await this.resumeAudioContext();
      if (this.pendingStarts.has(pendingStart)) start();
    } catch (error) {
      // Closing the audio context in destroy() rejects a start that is already cancelled.
      if (this.pendingStarts.has(pendingStart)) throw error;
    } finally {
      this.pendingStarts.delete(pendingStart);
    }
  }

  private startPlayback(options: PlaybackOptions): void {
    // The tracks may have been removed while the audio context was resuming.
    if (!this.hasAudio()) return;

    this.schedulePlayback(options);
    this.eventBus.emit('playback:started', undefined as never);
  }

  private schedulePlayback({
    range,
    gaps = [],
    loop = false,
    untilTimelineEnd = false,
  }: PlaybackOptions): void {
    const context = this.getAudioContext();
    const output = context.createGain();
    output.gain.value = this._masterVolume;
    output.connect(context.destination);

    const tracksOutput = context.createGain();
    tracksOutput.connect(output);

    const schedule = { range, gaps, loop };
    const prepared = this.prepareTracks(schedule);
    const startTime = this.getEarliestStart(prepared, START_MARGIN_SECONDS);
    this.playback = {
      range,
      gaps,
      loop,
      untilTimelineEnd,
      startTime,
      fromMs: range.startMs,
      isStale: false,
      output,
      tracksOutput,
      replacedAt: startTime,
      scheduledTracks: startTracks(prepared, tracksOutput, schedule, { startTime }),
      mediaPlayer: this.startMediaPlayer(tracksOutput, {
        // An edit can move the end of the timeline.
        ranges: getPlayedRanges({
          range: untilTimelineEnd ? { ...range, endMs: Number.POSITIVE_INFINITY } : range,
          gaps,
        }),
        loop,
      }),
      timer: setInterval(() => this.updatePlayback(), 16),
    };
  }

  private startMediaPlayer(
    destination: AudioNode,
    options: { ranges: readonly TimeRange[]; loop: boolean },
  ): MediaPlayer | null {
    const track = this.getMediaTrack();
    const audio = track?.getClip()?.media;
    if (!track || !audio) return null;

    const onError = (error: Error) => {
      this.pause();
      this.eventBus.emit('playback:error', { error });
    };
    return new MediaPlayer(track, audio, destination, { ...options, onError });
  }

  private prepareTracks(schedule: TrackSchedule): PreparedTrack[] {
    return prepareTracks(this.getAllTracks(), schedule, { sampleRate: this.sampleRate });
  }

  private getEarliestStart(prepared: readonly PreparedTrack[], marginSeconds: number): number {
    const now = this.getAudioContext().currentTime;
    return now + marginSeconds + getLeadSeconds(prepared, this.sampleRate);
  }

  /** Replaces what is sounding with the current audio of the tracks, without a gap. */
  private refreshPlayback(playback: Playback): void {
    const { gaps, loop, untilTimelineEnd, output } = playback;
    const range = untilTimelineEnd
      ? { ...playback.range, endMs: this.timeline.durationMs }
      : playback.range;

    const tracksOutput = new GainNode(this.getAudioContext(), { gain: 0 });
    tracksOutput.connect(output);

    const schedule = { range, gaps, loop };
    const prepared = this.prepareTracks(schedule);
    const startTime = this.getEarliestStart(prepared, CHANGE_MARGIN_SECONDS);
    const fromMs = this.getPlaybackPosition(playback, startTime);
    const scheduledTracks = startTracks(prepared, tracksOutput, schedule, { startTime, fromMs });

    const replaceAt = startTime + Math.min(MAX_WARM_UP_SECONDS, getMixWarmUpSeconds(prepared));
    const replacedAt = replaceAt + REPLACEMENT_SECONDS;
    tracksOutput.gain.setValueAtTime(0, replaceAt);
    tracksOutput.gain.linearRampToValueAtTime(1, replacedAt);
    playback.tracksOutput.gain.setValueAtTime(1, replaceAt);
    playback.tracksOutput.gain.linearRampToValueAtTime(0, replacedAt);
    stopTracks(playback.scheduledTracks, replacedAt);

    this.playback = {
      ...playback,
      range,
      isStale: false,
      tracksOutput,
      replacedAt,
      scheduledTracks,
    };
  }

  private updatePlayback(): void {
    if (!this.playback) return;
    const { currentTime } = this.getAudioContext();
    const isReplaced = currentTime >= this.playback.replacedAt;
    const { mediaPlayer } = this.playback;
    if (mediaPlayer) mediaPlayer.update();
    else if (this.playback.isStale && isReplaced) this.refreshPlayback(this.playback);
    scheduleCurves(this.playback.scheduledTracks, currentTime);

    const { range, loop, scheduledTracks } = this.playback;
    const timeMs = this.getPlaybackPosition(this.playback);
    this.timeline.playheadMs = timeMs;
    this.eventBus.emit('playback:time', { timeMs });

    // A loop never reaches its end, so it ends when an edit leaves its range without audio.
    const areTracksFinished = loop ? scheduledTracks.length === 0 : timeMs >= range.endMs;
    const isFinished = mediaPlayer?.isFinished ?? areTracksFinished;
    // Decoded and not decoded audio play in different ways, so one cannot replace the other.
    const isOtherAudio = mediaPlayer?.track !== this.getMediaTrack();
    if (!this.hasAudio() || isFinished || isOtherAudio) {
      this.stop();
      this.eventBus.emit('playback:ended', undefined as never);
    }
  }

  private getPlaybackPosition(
    { range, gaps, loop, startTime, fromMs, mediaPlayer }: Playback,
    contextTime = this.getAudioContext().currentTime,
  ): number {
    if (mediaPlayer) return mediaPlayer.positionMs;

    const ranges = getPlayedRanges({ range, gaps });
    const playedMs = toPlayedMs(ranges, fromMs) + (contextTime - startTime) * 1000;
    const elapsedMs = Math.max(0, playedMs);
    return toTimelineMs(ranges, loop ? elapsedMs % getDurationMs(ranges) : elapsedMs);
  }

  private stopPlayback(): void {
    if (!this.playback) return;

    clearInterval(this.playback.timer);
    stopTracks(this.playback.scheduledTracks);
    this.playback.mediaPlayer?.stop();
    this.playback.output.disconnect();
    this.playback = null;
  }

  getTimeline(): Timeline {
    return this.timeline;
  }

  getPeakProvider(): PeakProvider {
    return this.peakProvider;
  }

  async exportWAV(options?: ExportOptions): Promise<Blob> {
    const format = 'wav';
    const bitDepth = options?.bitDepth ?? 16;

    this.eventBus.emit('export:start', { format });

    try {
      const tracks = this.getTracksToExport(options);
      const durationMs = Math.max(...tracks.map(getEndMs));
      const region = options?.region ?? { startMs: 0, endMs: durationMs };
      const range = {
        startMs: Math.max(0, region.startMs),
        endMs: Math.min(region.endMs, durationMs),
      };

      const mixdown = await createMixdown(tracks, range, {
        mixSampleRate: this.sampleRate,
        sampleRate: options?.sampleRate ?? this.sampleRate,
      });
      const { length, sampleRate } = mixdown;
      const parts: BlobPart[] = [encodeWAVHeader({ ...mixdown, bitDepth })];
      let encoded = 0;
      for await (const chunk of mixdown.chunks) {
        // The browser can keep the content of a Blob out of the memory of the page.
        parts.push(new Blob([encodeWAVSamples(chunk, bitDepth)]));
        encoded += chunk.length;
        this.eventBus.emit('export:progress', { percent: Math.round((encoded * 100) / length) });
      }
      const blob = createWAV(parts);

      this.eventBus.emit('export:complete', { blob, duration: (length / sampleRate) * 1000 });

      return blob;
    } catch (error) {
      this.eventBus.emit('export:error', { error: error as Error });
      throw error;
    }
  }

  private getTracksToExport(options?: ExportOptions): Track[] {
    if (options?.trackId !== undefined) {
      const track = this.tracks.get(options.trackId);
      if (!track) throw new Error(`Track not found: ${options.trackId}`);
      if (!track.hasAudio()) throw new Error('Track has no audio to export');
      if (track.getClip()?.media) throw new NotDecodedError('exportWAV');
      return [track];
    }

    if (this.tracks.size === 0) throw new Error('No tracks to export');
    const audibleTracks = this.getAudibleTracks();
    if (audibleTracks.length === 0) throw new Error('No audible tracks to export');
    if (this.getMediaTrack()) throw new NotDecodedError('exportWAV');
    return options?.mixdown === false ? audibleTracks.slice(0, 1) : audibleTracks;
  }

  reorderTracks(trackIds: string[]): void {
    const reordered: string[] = [];
    for (const id of trackIds) {
      if (this.tracks.has(id)) {
        reordered.push(id);
      }
    }
    for (const id of this.trackOrder) {
      if (!reordered.includes(id)) {
        reordered.push(id);
      }
    }
    const previous = this.trackOrder;
    if (reordered.every((id, i) => id === previous[i])) return;

    this.applyEdit(
      'reorder-tracks',
      () => this.setTrackOrder(reordered),
      () => this.setTrackOrder(previous),
    );
  }

  private setTrackOrder(trackIds: string[]): void {
    this.trackOrder = [...trackIds];
    this.eventBus.emit('track:reordered', { tracks: this.getAllTracks() });
  }

  undo(): boolean {
    const result = this.undoStack.undo();
    if (result) {
      this.eventBus.emit('edit:undo', { action: 'undo' });
    }
    return result;
  }

  redo(): boolean {
    const result = this.undoStack.redo();
    if (result) {
      this.eventBus.emit('edit:redo', { action: 'redo' });
    }
    return result;
  }

  canUndo(): boolean {
    return this.undoStack.canUndo();
  }

  canRedo(): boolean {
    return this.undoStack.canRedo();
  }

  /** Forgets all the steps, such as adding the first track, and changes nothing else. */
  clearHistory(): void {
    this.undoStack.clear();
  }

  on<K extends keyof KroppAudioEvents>(
    event: K,
    callback: (payload: KroppAudioEvents[K]) => void,
  ): () => void {
    return this.eventBus.on(event, callback);
  }

  /** To remove the listener before it is called, use the returned function instead of `off`. */
  once<K extends keyof KroppAudioEvents>(
    event: K,
    callback: (payload: KroppAudioEvents[K]) => void,
  ): () => void {
    return this.eventBus.once(event, callback);
  }

  off<K extends keyof KroppAudioEvents>(
    event: K,
    callback: (payload: KroppAudioEvents[K]) => void,
  ): void {
    this.eventBus.off(event, callback);
  }

  private updateTracksAudio(): void {
    this.updateTimelineDuration();
    // An edit can change several tracks. The next update of the playback applies them together.
    if (this.playback) this.playback.isStale = true;
  }

  private updateTimelineDuration(): void {
    this.timeline.durationMs = Math.max(0, ...this.getAllTracks().map(getEndMs));
  }

  destroy(): void {
    this.stop();
    this.eventBus.emit('engine:destroy', undefined as never);
    for (const track of this.getAllTracks()) track.getClip()?.media?.release();
    this.tracks.clear();
    this.trackOrder = [];
    this.peakProvider.clearCache();
    this.undoStack.clear();
    this.eventBus.removeAllListeners();
    this.decoder.destroy();
    if (this.audioContext) {
      this.audioContext.close();
      this.audioContext = null;
    }
  }
}

/** Timeline position where the audio of a track ends. */
function getEndMs(track: Track): number {
  const clip = track.getClip();
  return clip ? clip.getOffsetMs() + clip.durationMs : 0;
}
