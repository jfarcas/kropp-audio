import { Automation } from './automation';
import type { Clip } from './clip';
import type { Effect, EffectType } from './effects';
import { EffectsChain } from './effects-chain';
import type { IEventBus } from './event-bus';
import type { Region } from './region';
import { RegionManager } from './region-manager';
import type { TrackConfig, TrackOptions } from './types';

type FadeCurve = 'linear' | 'exponential' | 's-curve';

/** The engine that owns a track, as the track sees it. */
export interface TrackOwner {
  /** Applies an edit and adds it to the history. */
  applyEdit(description: string, execute: () => void, undo: () => void): void;
  clipChanged(): void;
  /** Volume, pan, mute or solo changed. */
  mixChanged(): void;
  /** Anything of the track changed, also its clip or its mix. */
  trackChanged(track: Track): void;
}

export class Track {
  readonly id: string;
  private clip: Clip | null = null;
  private config: TrackConfig;
  private eventBus: IEventBus<Record<string, unknown>>;
  private owner?: TrackOwner;
  private regionManager: RegionManager;
  private effectsChain: EffectsChain;
  private volumeAutomation: Automation;
  private panAutomation: Automation;
  private _fadeInMs = 0;
  private _fadeOutMs = 0;
  private _fadeInCurve: FadeCurve = 'linear';
  private _fadeOutCurve: FadeCurve = 'linear';

  constructor(
    id: string,
    eventBus: IEventBus<Record<string, unknown>>,
    options?: TrackOptions,
    owner?: TrackOwner,
  ) {
    this.id = id;
    this.eventBus = eventBus;
    this.owner = owner;
    this.regionManager = new RegionManager(
      (region) => this.emitSelection(region),
      () => this.owner?.trackChanged(this),
    );
    this.effectsChain = new EffectsChain(id, eventBus);
    this.volumeAutomation = new Automation();
    this.panAutomation = new Automation();
    this.config = {
      id,
      name: options?.name ?? `Track ${id}`,
      volume: options?.volume ?? 1,
      pan: options?.pan ?? 0,
      muted: options?.muted ?? false,
      solo: options?.solo ?? false,
      color: options?.color,
    };
  }

  get name(): string {
    return this.config.name;
  }

  set name(value: string) {
    this.config.name = value;
    this.owner?.trackChanged(this);
  }

  get volume(): number {
    return this.config.volume;
  }

  set volume(value: number) {
    this.config.volume = Math.max(0, Math.min(2, value));
    this.owner?.mixChanged();
    this.owner?.trackChanged(this);
  }

  get pan(): number {
    return this.config.pan;
  }

  set pan(value: number) {
    this.config.pan = Math.max(-1, Math.min(1, value));
    this.owner?.mixChanged();
    this.owner?.trackChanged(this);
  }

  get muted(): boolean {
    return this.config.muted;
  }

  set muted(value: boolean) {
    this.config.muted = value;
    this.owner?.mixChanged();
    this.owner?.trackChanged(this);
  }

  get solo(): boolean {
    return this.config.solo;
  }

  set solo(value: boolean) {
    this.config.solo = value;
    this.owner?.mixChanged();
    this.owner?.trackChanged(this);
  }

  get color(): string | undefined {
    return this.config.color;
  }

  setClip(clip: Clip): void {
    this.clip = clip;
    this.owner?.clipChanged();
    this.owner?.trackChanged(this);
  }

  /** Replaces the clip with another version of it, which takes the current offset. */
  replaceClip(clip: Clip): void {
    if (this.clip) clip.setOffsetMs(this.clip.getOffsetMs());
    this.setClip(clip);
  }

  /** Moves the start of the clip on the timeline. */
  setOffset(ms: number): void {
    if (!this.clip) throw new Error('No clip loaded');
    this.clip.setOffsetMs(ms);
    this.owner?.clipChanged();
    this.owner?.trackChanged(this);
  }

  getClip(): Clip | null {
    return this.clip;
  }

  removeClip(): void {
    this.clip = null;
    this.owner?.clipChanged();
    this.owner?.trackChanged(this);
  }

  hasClip(): boolean {
    return this.clip !== null;
  }

  /** False when there is no clip or everything in it has been cut. */
  hasAudio(): boolean {
    return this.clip !== null && !this.clip.isEmpty;
  }

  get durationMs(): number {
    return this.clip?.durationMs ?? 0;
  }

  get regions(): RegionManager {
    return this.regionManager;
  }

  get effects(): EffectsChain {
    return this.effectsChain;
  }

  get volumeAutomationPoints(): Automation {
    return this.volumeAutomation;
  }

  get panAutomationPoints(): Automation {
    return this.panAutomation;
  }

  addEffect(type: EffectType, params?: Partial<Record<string, number>>): Effect {
    return this.effectsChain.addEffect(type, params);
  }

  removeEffect(effectId: string): void {
    this.effectsChain.removeEffect(effectId);
  }

  addVolumePoint(timeMs: number, value: number): void {
    this.volumeAutomation.addPoint(timeMs, value);
  }

  addPanPoint(timeMs: number, value: number): void {
    this.panAutomation.addPoint(timeMs, value);
  }

  setSelection(startMs: number, endMs: number): void {
    this.regionManager.setSelection(startMs, endMs);
  }

  addSelection(startMs: number, endMs: number): void {
    this.regionManager.addSelection(startMs, endMs);
  }

  clearSelections(): void {
    this.regionManager.clearSelections();
  }

  getSelectedRegions(): Region[] {
    return this.regionManager.getSelectedRegions();
  }

  /** The clip without the selected regions, or null if they contain no audio. */
  getClipWithoutSelections(): Clip | null {
    if (!this.clip) return null;
    const edited = this.clip.removeRanges(this.regionManager.getSelectedRegions());
    return edited.numberOfSamples === this.clip.numberOfSamples ? null : edited;
  }

  cut(): Clip[] {
    const edited = this.getClipWithoutSelections();
    if (!this.clip || !edited) return [];

    const regions = this.regionManager.getSelectedRegions();

    this.applyEdit('cut', this.clip, edited);
    this.regionManager.clearSelections();
    this.eventBus.emit('edit:cut', { trackId: this.id, regions });
    return [edited];
  }

  trim(): Clip {
    if (!this.clip) throw new Error('No clip loaded');

    const selectedRegions = this.regionManager.getSelectedRegions();
    if (selectedRegions.length === 0) throw new Error('No selection');

    const edited = this.clip.keepRanges(selectedRegions);
    if (edited.isEmpty) throw new Error('Selection contains no audio');

    this.applyEdit('trim', this.clip, edited);
    this.regionManager.clearSelections();
    this.eventBus.emit('edit:trim', { trackId: this.id, regions: selectedRegions });
    return edited;
  }

  split(timeMs: number): [Clip, Clip] {
    if (!this.clip) throw new Error('No clip loaded');

    const before = this.clip.keepRanges([{ startMs: 0, endMs: timeMs }]);
    const after = this.clip.keepRanges([{ startMs: timeMs, endMs: this.clip.durationMs }]);
    if (before.isEmpty || after.isEmpty) throw new Error('Split point is outside the clip');

    after.setOffsetMs(this.clip.getOffsetMs() + before.durationMs);
    return [before, after];
  }

  private applyEdit(description: string, original: Clip, edited: Clip): void {
    const execute = () => this.replaceClip(edited);
    if (this.owner) {
      this.owner.applyEdit(description, execute, () => this.replaceClip(original));
    } else {
      execute();
    }
  }

  private emitSelection(region: Region | null): void {
    const regions = this.regionManager.getSelectedRegions();
    this.eventBus.emit('selection:changed', { trackId: this.id, region });
    this.eventBus.emit('selections:changed', { trackId: this.id, regions });
    if (regions.length === 0) this.eventBus.emit('selections:cleared', { trackId: this.id });
  }

  setFadeIn(durationMs: number, curve: FadeCurve = 'linear'): void {
    this._fadeInMs = durationMs;
    this._fadeInCurve = curve;
  }

  setFadeOut(durationMs: number, curve: FadeCurve = 'linear'): void {
    this._fadeOutMs = durationMs;
    this._fadeOutCurve = curve;
  }

  get fadeInMs(): number {
    return this._fadeInMs;
  }

  get fadeOutMs(): number {
    return this._fadeOutMs;
  }

  get fadeInCurve(): FadeCurve {
    return this._fadeInCurve;
  }

  get fadeOutCurve(): FadeCurve {
    return this._fadeOutCurve;
  }
}
