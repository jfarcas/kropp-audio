import { Automation } from './automation';
import type { Clip } from './clip';
import type { Effect, EffectType } from './effects';
import { EffectsChain } from './effects-chain';
import type { IEventBus } from './event-bus';
import type { FadeCurve, Fades } from './fade';
import { NotDecodedError } from './media-audio';
import { mergeIntervals } from './merge-intervals';
import type { Region } from './region';
import { RegionManager } from './region-manager';
import type { AudioEdit, TimeRange, TrackConfig, TrackOptions } from './types';
import type { ApplyEdit, UndoAction } from './undo-stack';

const NO_FADES: Fades = {
  fadeInMs: 0,
  fadeInCurve: 'linear',
  fadeOutMs: 0,
  fadeOutCurve: 'linear',
};

/** The engine that owns a track, as the track sees it. */
export interface TrackOwner {
  applyEdit: ApplyEdit;
  clipChanged(): void;
  /** Volume, pan, mute, solo, fades, automation or effects changed. */
  mixChanged(): void;
  /** Anything of the track changed, also its clip, its mix or its effects. */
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
  private fades: Fades = NO_FADES;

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
      (...edit) => this.applyEdit(...edit),
    );
    this.effectsChain = new EffectsChain(id, eventBus, (description, execute, undo, key) => {
      this.requireDecodedAudio('effects');
      const withNotice = (change: () => void) => () => {
        change();
        this.notifyMixChange();
      };
      this.applyEdit(description, withNotice(execute), withNotice(undo), key);
    });
    this.volumeAutomation = this.createAutomation();
    this.panAutomation = this.createAutomation();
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

  private createAutomation(): Automation {
    return new Automation(
      (...edit) => {
        this.requireDecodedAudio('automation');
        this.applyEdit(...edit);
      },
      () => this.notifyMixChange(),
    );
  }

  private requireDecodedAudio(operation: string): void {
    if (this.clip?.media) throw new NotDecodedError(operation);
  }

  private notifyMixChange(): void {
    this.owner?.mixChanged();
    this.owner?.trackChanged(this);
  }

  get name(): string {
    return this.config.name;
  }

  set name(value: string) {
    this.changeConfig('name', value, () => this.owner?.trackChanged(this), `${this.id}:name`);
  }

  get volume(): number {
    return this.config.volume;
  }

  set volume(value: number) {
    this.changeLevel('volume', Math.max(0, Math.min(2, value)));
  }

  get pan(): number {
    return this.config.pan;
  }

  set pan(value: number) {
    this.requireDecodedAudio('pan');
    this.changeLevel('pan', Math.max(-1, Math.min(1, value)));
  }

  private changeLevel(property: 'volume' | 'pan', value: number): void {
    this.changeConfig(property, value, () => this.notifyMixChange(), `${this.id}:${property}`);
  }

  private changeConfig<K extends 'name' | 'volume' | 'pan' | 'muted' | 'solo'>(
    property: K,
    value: TrackConfig[K],
    notify: () => void,
    mergeKey?: string,
  ): void {
    const previous = this.config[property];
    if (value === previous) return;

    const apply = (newValue: TrackConfig[K]) => {
      this.config[property] = newValue;
      notify();
    };
    this.applyEdit(
      `change-${property}`,
      () => apply(value),
      () => apply(previous),
      mergeKey,
    );
  }

  get muted(): boolean {
    return this.config.muted;
  }

  set muted(value: boolean) {
    this.changeConfig('muted', value, () => this.notifyMixChange());
  }

  get solo(): boolean {
    return this.config.solo;
  }

  set solo(value: boolean) {
    this.changeConfig('solo', value, () => this.notifyMixChange());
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
    this.requireDecodedAudio('moving the track');
    const previous = this.clip.getOffsetMs();
    if (ms === previous) return;

    const apply = (offsetMs: number) => {
      this.clip?.setOffsetMs(offsetMs);
      this.owner?.clipChanged();
      this.owner?.trackChanged(this);
    };
    this.applyEdit(
      'change-offset',
      () => apply(ms),
      () => apply(previous),
      `${this.id}:offset`,
    );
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
    if (!edited) return [];

    const regions = this.regionManager.getSelectedRegions();

    this.applyClipEdit('cut', edited, regions);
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

    this.applyClipEdit('trim', edited, getRangesOutside(selectedRegions));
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

  /**
   * The cuts and fades of the track, so an application can repeat them somewhere else. Mute, solo
   * and the place on the timeline are not part of it. Throws if the track has other changes to its
   * sound, which it cannot describe.
   */
  getEdit(): AudioEdit {
    if (!this.clip) throw new Error('No clip loaded');

    const notDescribed = this.getChangesOutsideEdit();
    if (notDescribed.length > 0) {
      throw new Error(
        `An edit only describes cuts and fades. Reset, remove or bypass first: ${notDescribed.join(', ')}`,
      );
    }
    return {
      sourceDurationMs: this.clip.originalDurationMs,
      segments: this.clip.getOriginalRanges(),
      fades: { ...this.fades },
    };
  }

  private getChangesOutsideEdit(): string[] {
    const changes: string[] = [];
    if (this.volume !== 1) changes.push('volume');
    if (this.pan !== 0) changes.push('pan');
    if (this.volumeAutomation.getPoints().length > 0) changes.push('volume automation');
    if (this.panAutomation.getPoints().length > 0) changes.push('pan automation');
    for (const { type, bypassed } of this.effectsChain.getAllEffects()) {
      if (!bypassed) changes.push(`${type} effect`);
    }
    return changes;
  }

  /**
   * The edit that replaces the clip with another version of it without those ranges, in clip time.
   * The markers and the automation stay on the same audio. The fades go to the edges of the edited
   * clip, unless `fades` changes them.
   */
  createClipEdit(
    edited: Clip,
    removed: readonly TimeRange[],
    fades: Partial<Fades> = {},
  ): Pick<UndoAction, 'execute' | 'undo'> {
    const original = this.clip;
    if (!original) throw new Error('No clip loaded');
    this.requireDecodedAudio('cuts');

    // The regions can change after the edit, and redoing it needs the original times.
    const ranges = removed.map(({ startMs, endMs }) => ({ startMs, endMs }));
    let originalFades = this.fades;
    let restorers: (() => void)[] = [];
    return {
      execute: () => {
        originalFades = this.fades;
        this.fades = { ...originalFades, ...fades };
        this.replaceClip(edited);
        restorers = [this.regionManager, this.volumeAutomation, this.panAutomation].map((timed) =>
          timed.removeTime(ranges),
        );
      },
      undo: () => {
        this.fades = originalFades;
        this.replaceClip(original);
        for (const restore of restorers) restore();
      },
    };
  }

  /**
   * Takes the effects, markers, automation and fade out of another track, for the part of its clip
   * after a time.
   */
  copyFromTime(source: Track, timeMs: number): void {
    const before = [{ startMs: Number.NEGATIVE_INFINITY, endMs: timeMs }];
    this.effectsChain.copyFrom(source.effectsChain);
    this.regionManager.copyFrom(source.regionManager);
    this.regionManager.removeTime(before);
    this.volumeAutomation.copyFrom(source.volumeAutomation);
    this.volumeAutomation.removeTime(before);
    this.panAutomation.copyFrom(source.panAutomation);
    this.panAutomation.removeTime(before);
    this.fades = { ...source.fades, fadeInMs: 0, fadeInCurve: 'linear' };
  }

  private applyClipEdit(description: string, edited: Clip, removed: readonly TimeRange[]): void {
    const { execute, undo } = this.createClipEdit(edited, removed);
    this.applyEdit(description, execute, undo);
  }

  private applyEdit(...[description, execute, undo, mergeKey]: Parameters<ApplyEdit>): void {
    if (this.owner) this.owner.applyEdit(description, execute, undo, mergeKey);
    else execute();
  }

  private emitSelection(region: Region | null): void {
    const regions = this.regionManager.getSelectedRegions();
    this.eventBus.emit('selection:changed', { trackId: this.id, region });
    this.eventBus.emit('selections:changed', { trackId: this.id, regions });
    if (regions.length === 0) this.eventBus.emit('selections:cleared', { trackId: this.id });
  }

  setFadeIn(durationMs: number, curve: FadeCurve = 'linear'): void {
    this.changeFade('fade-in', { fadeInMs: durationMs, fadeInCurve: curve });
  }

  setFadeOut(durationMs: number, curve: FadeCurve = 'linear'): void {
    this.changeFade('fade-out', { fadeOutMs: durationMs, fadeOutCurve: curve });
  }

  private changeFade(name: 'fade-in' | 'fade-out', change: Partial<Fades>): void {
    const previous = this.fades;
    const updated = { ...previous, ...change };
    const properties = Object.keys(change) as (keyof Fades)[];
    if (properties.every((property) => updated[property] === previous[property])) return;

    const apply = (fades: Fades) => {
      this.fades = fades;
      this.notifyMixChange();
    };
    this.applyEdit(
      `change-${name}`,
      () => apply(updated),
      () => apply(previous),
      `${this.id}:${name}`,
    );
  }

  get fadeInMs(): number {
    return this.fades.fadeInMs;
  }

  get fadeOutMs(): number {
    return this.fades.fadeOutMs;
  }

  get fadeInCurve(): FadeCurve {
    return this.fades.fadeInCurve;
  }

  get fadeOutCurve(): FadeCurve {
    return this.fades.fadeOutCurve;
  }
}

/** Everything that is not in the ranges, also before the first one and after the last one. */
function getRangesOutside(ranges: readonly TimeRange[]): TimeRange[] {
  const merged = mergeIntervals(ranges.map((r) => [r.startMs, r.endMs]));
  const starts = [Number.NEGATIVE_INFINITY, ...merged.map(([, end]) => end)];
  const ends = [...merged.map(([start]) => start), Number.POSITIVE_INFINITY];
  return starts.map((startMs, i) => ({ startMs, endMs: ends[i] }));
}
