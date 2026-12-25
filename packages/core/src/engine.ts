import { Clip } from './clip';
import { Decoder } from './decoder';
import type { Effect } from './effects';
import type { IEventBus } from './event-bus';
import { EventBus } from './event-bus';
import { encodeWAV } from './local-processor';
import { PeakProvider } from './peak-provider';
import type { Region } from './region';
import { Timeline } from './timeline';
import { Track, type TrackOwner } from './track';
import type { ExportOptions, KroppAudioEngineOptions, TrackOptions } from './types';
import { UndoStack } from './undo-stack';

const TRACK_COLORS = [
  '#4a90d9',
  '#d94a90',
  '#90d94a',
  '#d9904a',
  '#4ad9d9',
  '#d94a4a',
  '#4a4ad9',
  '#d9d9d9',
];

export interface KroppAudioEvents {
  'engine:ready': undefined;
  'engine:destroy': undefined;
  'track:added': { track: Track; index: number };
  'track:removed': { track: Track; index: number };
  'track:reordered': { tracks: Track[] };
  'selection:changed': { trackId: string; region: Region | null };
  'selections:changed': { trackId: string; regions: Region[] };
  'selections:cleared': { trackId: string };
  'playback:started': undefined;
  'playback:paused': { timeMs: number };
  'playback:stopped': undefined;
  'playback:time': { timeMs: number };
  'playback:ended': undefined;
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

export class KroppAudioEngine {
  private tracks: Map<string, Track> = new Map();
  private trackOrder: string[] = [];
  private timeline: Timeline;
  private decoder: Decoder;
  private peakProvider: PeakProvider;
  private eventBus: EventBus<EventBusMap>;
  private undoStack: UndoStack;
  private audioContext: AudioContext | null = null;
  private isPlaying = false;
  private playbackStartTime = 0;
  private playbackOffsetMs = 0;
  private playbackEndMs: number | null = null;
  private playbackTimer: ReturnType<typeof setInterval> | null = null;
  private currentSources: AudioBufferSourceNode[] = [];
  private masterGainNode: GainNode | null = null;
  private trackOwner: TrackOwner = {
    applyEdit: (description, execute, undo) => this.applyEdit(description, execute, undo),
    clipChanged: () => this.updateTimelineDuration(),
  };

  constructor(options?: KroppAudioEngineOptions) {
    this.eventBus = new EventBus<EventBusMap>();
    this.timeline = new Timeline();
    this.decoder = new Decoder();
    this.peakProvider = new PeakProvider(options?.peakCacheSize);
    this.undoStack = new UndoStack(options?.maxUndoLevels);

    if (options?.autoCreateAudioContext !== false) {
      try {
        this.audioContext = new AudioContext();
      } catch {
        // SSR or environment without AudioContext
      }
    }

    // Deferred so that listeners added right after creating the engine receive it.
    queueMicrotask(() => this.eventBus.emit('engine:ready', undefined as never));
  }

  async addTrackFromFile(file: File, options?: TrackOptions): Promise<Track> {
    const trackId = crypto.randomUUID();
    this.eventBus.emit('decode:start', { trackId });

    try {
      const decoded = await this.decoder.decodeFile(file, (percent) => {
        this.eventBus.emit('decode:progress', { trackId, percent });
      });

      return this.addDecodedTrack(trackId, decoded.audioBuffer, options);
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

      return this.addDecodedTrack(trackId, decoded.audioBuffer, options);
    } catch (error) {
      this.eventBus.emit('decode:error', { trackId, error: error as Error });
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

  /**
   * Splits a track where the playhead is. The track keeps the first half, and the second one goes
   * to another track with the same volume, pan, mute, solo and effects.
   */
  splitAtPlayhead(trackId: string): Track {
    const track = this.tracks.get(trackId);
    if (!track) throw new Error(`Track not found: ${trackId}`);
    const original = track.getClip();
    if (!original) throw new Error('No clip loaded');

    const timeMs = this.timeline.playheadMs;
    const [firstHalf, secondHalf] = track.split(timeMs - original.getOffsetMs());
    const { name, volume, pan, muted, solo } = track;
    const splitTrack = this.createTrack(crypto.randomUUID(), secondHalf, {
      name: `${name} (Split)`,
      volume,
      pan,
      muted,
      solo,
    });
    splitTrack.effects.copyFrom(track.effects);

    const index = this.trackOrder.length;
    this.applyEdit(
      'split',
      () => {
        track.replaceClip(firstHalf);
        this.showTrack(splitTrack, index);
      },
      () => {
        this.hideTrack(splitTrack);
        track.replaceClip(original);
      },
    );
    this.eventBus.emit('edit:split', { trackId, timeMs });
    return splitTrack;
  }

  private createTrack(trackId: string, clip: Clip, options?: TrackOptions): Track {
    const bus = this.eventBus as unknown as IEventBus<Record<string, unknown>>;
    const color = options?.color ?? TRACK_COLORS[this.trackOrder.length % TRACK_COLORS.length];
    const track = new Track(trackId, bus, { ...options, color }, this.trackOwner);
    track.setClip(clip);
    return track;
  }

  private addDecodedTrack(
    trackId: string,
    audioBuffer: AudioBuffer,
    options?: TrackOptions,
  ): Track {
    const track = this.createTrack(trackId, new Clip(audioBuffer), options);
    const index = this.trackOrder.length;
    this.recordEdit(
      'add-track',
      () => this.showTrack(track, index),
      () => this.hideTrack(track),
    );
    this.insertTrack(track, index);

    this.eventBus.emit('decode:complete', { trackId, duration: audioBuffer.duration });
    this.eventBus.emit('track:added', { track, index });
    return track;
  }

  private insertTrack(track: Track, index: number): void {
    this.tracks.set(track.id, track);
    this.trackOrder.splice(index, 0, track.id);
    this.updateTimelineDuration();
  }

  private showTrack(track: Track, index: number): void {
    this.insertTrack(track, index);
    this.eventBus.emit('track:added', { track, index });
  }

  private hideTrack(track: Track): void {
    const index = this.trackOrder.indexOf(track.id);
    this.tracks.delete(track.id);
    this.trackOrder = this.trackOrder.filter((id) => id !== track.id);
    this.updateTimelineDuration();
    this.eventBus.emit('track:removed', { track, index });
  }

  private recordEdit(description: string, execute: () => void, undo: () => void): void {
    this.undoStack.push({ id: crypto.randomUUID(), description, execute, undo });
  }

  private applyEdit(description: string, execute: () => void, undo: () => void): void {
    this.recordEdit(description, execute, undo);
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

  async play(): Promise<void> {
    if (this.isPlaying) return;
    if (!this.audioContext) return;

    if (this.audioContext.state === 'suspended') {
      await this.audioContext.resume();
    }

    const allTracks = this.getAllTracks().filter((t) => t.hasAudio());
    if (allTracks.length === 0) return;

    const anySoloed = allTracks.some((t) => t.solo);
    const activeTracks = allTracks.filter((t) => {
      if (anySoloed) return t.solo;
      return !t.muted;
    });
    if (activeTracks.length === 0) return;

    const timelineDuration = this.timeline.durationMs;

    const masterGain = this.audioContext.createGain();
    masterGain.connect(this.audioContext.destination);
    this.masterGainNode = masterGain;

    this.currentSources = [];

    for (const track of activeTracks) {
      const clip = track.getClip();
      if (!clip) continue;
      let buffer = clip.getAudioBuffer();
      buffer = track.effects.applyEffects(buffer);
      const source = this.audioContext.createBufferSource();
      source.buffer = buffer;

      const gain = this.audioContext.createGain();
      gain.gain.value = track.volume;

      const panner = this.audioContext.createStereoPanner();
      panner.pan.value = track.pan;

      source.connect(gain);
      gain.connect(panner);
      panner.connect(masterGain);

      const offsetSeconds = this.playbackOffsetMs / 1000;
      const trackOffsetMs = clip.getOffsetMs() ?? 0;
      const startDelay = trackOffsetMs / 1000;

      source.start(this.audioContext.currentTime + startDelay, offsetSeconds);
      this.currentSources.push(source);
    }

    this.isPlaying = true;
    this.playbackStartTime = this.audioContext.currentTime - this.playbackOffsetMs / 1000;
    this.eventBus.emit('playback:started', undefined as never);

    this.playbackTimer = setInterval(() => {
      if (!this.audioContext || !this.isPlaying) return;
      const elapsed = (this.audioContext.currentTime - this.playbackStartTime) * 1000;
      this.timeline.playheadMs = elapsed;
      this.eventBus.emit('playback:time', { timeMs: elapsed });

      const endTime = this.playbackEndMs ?? timelineDuration;
      if (elapsed >= endTime) {
        this.stop();
        this.eventBus.emit('playback:ended', undefined as never);
      }
    }, 16);
  }

  pause(): void {
    if (!this.isPlaying) return;

    if (this.audioContext) {
      this.playbackOffsetMs = (this.audioContext.currentTime - this.playbackStartTime) * 1000;
    }

    this.stopPlayback();
    this.eventBus.emit('playback:paused', { timeMs: this.playbackOffsetMs });
  }

  stop(): void {
    this.playbackOffsetMs = 0;
    this.timeline.playheadMs = 0;
    this.stopPlayback();
    this.eventBus.emit('playback:stopped', undefined as never);
  }

  private stopPlayback(): void {
    this.isPlaying = false;
    this.playbackEndMs = null;
    if (this.playbackTimer) {
      clearInterval(this.playbackTimer);
      this.playbackTimer = null;
    }
    for (const source of this.currentSources) {
      try {
        source.stop();
      } catch {
        // source may already be stopped
      }
    }
    this.currentSources = [];
    if (this.masterGainNode) {
      this.masterGainNode.disconnect();
      this.masterGainNode = null;
    }
  }

  async playSelection(): Promise<void> {
    const tracks = this.getAllTracks();
    const trackWithSelection = tracks.find((t) => t.getSelectedRegions().length > 0);
    if (!trackWithSelection) return;

    const regions = trackWithSelection.getSelectedRegions();
    const startMs = Math.min(...regions.map((r) => r.startMs));
    const endMs = Math.max(...regions.map((r) => r.endMs));

    this.playbackOffsetMs = startMs;
    this.playbackEndMs = endMs;
    await this.play();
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
      const tracks = this.getAllTracks();
      if (tracks.length === 0) {
        throw new Error('No tracks to export');
      }

      const anySoloed = tracks.some((t) => t.solo);
      const audibleTracks = tracks.filter((t) => {
        if (!t.hasAudio()) return false;
        if (anySoloed) return t.solo;
        return !t.muted;
      });

      if (audibleTracks.length === 0) {
        throw new Error('No audible tracks to export');
      }

      let bufferToEncode: AudioBuffer;

      if (options?.mixdown !== false && audibleTracks.length > 1) {
        const firstClip = audibleTracks[0].getClip();
        if (!firstClip) throw new Error('Track has no clip');
        const sampleRate = firstClip.sampleRate;
        let maxDurationSec = 0;
        for (const track of audibleTracks) {
          const clip = track.getClip();
          if (!clip) continue;
          const dur = (clip.durationMs + clip.getOffsetMs()) / 1000;
          if (dur > maxDurationSec) maxDurationSec = dur;
        }

        const totalSamples = Math.ceil(maxDurationSec * sampleRate);
        const offlineCtx = new OfflineAudioContext(2, totalSamples, sampleRate);

        for (const track of audibleTracks) {
          const clip = track.getClip();
          if (!clip) continue;
          const buffer = track.effects.applyEffects(clip.getAudioBuffer());
          const source = offlineCtx.createBufferSource();
          source.buffer = buffer;

          const gain = offlineCtx.createGain();
          gain.gain.value = track.volume;

          const panner = offlineCtx.createStereoPanner();
          panner.pan.value = track.pan;

          source.connect(gain);
          gain.connect(panner);
          panner.connect(offlineCtx.destination);

          const startDelay = clip.getOffsetMs() / 1000;
          source.start(startDelay);
        }

        this.eventBus.emit('export:progress', { percent: 25 });
        bufferToEncode = await offlineCtx.startRendering();
      } else {
        const targetTrack = audibleTracks[0];
        const clip = targetTrack.getClip();
        if (!clip) throw new Error('Track has no clip');
        bufferToEncode = targetTrack.effects.applyEffects(clip.getAudioBuffer());
      }

      if (options?.region) {
        const exported = new Clip(bufferToEncode).keepRanges([options.region]);
        if (exported.isEmpty) throw new Error('Export region contains no audio');
        bufferToEncode = exported.getAudioBuffer();
      }

      this.eventBus.emit('export:progress', { percent: 50 });

      const blob = encodeWAV(bufferToEncode, bitDepth);
      const durationMs = (bufferToEncode.length / bufferToEncode.sampleRate) * 1000;

      this.eventBus.emit('export:progress', { percent: 100 });
      this.eventBus.emit('export:complete', { blob, duration: durationMs });

      return blob;
    } catch (error) {
      this.eventBus.emit('export:error', { error: error as Error });
      throw error;
    }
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

  private updateTimelineDuration(): void {
    let maxDuration = 0;
    for (const track of this.tracks.values()) {
      const clip = track.getClip();
      if (clip) {
        const totalMs = clip.durationMs + clip.getOffsetMs();
        if (totalMs > maxDuration) maxDuration = totalMs;
      }
    }
    this.timeline.durationMs = maxDuration;
  }

  destroy(): void {
    this.stop();
    this.eventBus.emit('engine:destroy', undefined as never);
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
