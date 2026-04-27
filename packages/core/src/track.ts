import { Automation } from './automation';
import { Clip } from './clip';
import type { Effect, EffectType } from './effects';
import { EffectsChain } from './effects-chain';
import type { IEventBus } from './event-bus';
import type { Region } from './region';
import { RegionManager } from './region-manager';
import type { TrackConfig, TrackOptions } from './types';

type FadeCurve = 'linear' | 'exponential' | 's-curve';

export class Track {
  readonly id: string;
  private clip: Clip | null = null;
  private config: TrackConfig;
  private regionManager: RegionManager;
  private effectsChain: EffectsChain;
  private volumeAutomation: Automation;
  private panAutomation: Automation;
  private _fadeInMs = 0;
  private _fadeOutMs = 0;
  private _fadeInCurve: FadeCurve = 'linear';
  private _fadeOutCurve: FadeCurve = 'linear';

  constructor(id: string, eventBus: IEventBus<Record<string, unknown>>, options?: TrackOptions) {
    this.id = id;
    this.regionManager = new RegionManager();
    this.effectsChain = new EffectsChain(id, eventBus as any);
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
  }

  get volume(): number {
    return this.config.volume;
  }

  set volume(value: number) {
    this.config.volume = Math.max(0, Math.min(2, value));
  }

  get pan(): number {
    return this.config.pan;
  }

  set pan(value: number) {
    this.config.pan = Math.max(-1, Math.min(1, value));
  }

  get muted(): boolean {
    return this.config.muted;
  }

  set muted(value: boolean) {
    this.config.muted = value;
  }

  get solo(): boolean {
    return this.config.solo;
  }

  set solo(value: boolean) {
    this.config.solo = value;
  }

  get color(): string | undefined {
    return this.config.color;
  }

  setClip(clip: Clip): void {
    this.clip = clip;
  }

  getClip(): Clip | null {
    return this.clip;
  }

  removeClip(): void {
    this.clip = null;
  }

  hasClip(): boolean {
    return this.clip !== null;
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

  cut(): Clip[] {
    if (!this.clip) return [];

    const selectedRegions = this.regionManager.getSelectedRegions();
    if (selectedRegions.length === 0) return [];

    const buffer = this.clip.getAudioBuffer();
    const sortedRegions = [...selectedRegions].sort((a, b) => a.startMs - b.startMs);

    const pieces: AudioBuffer[] = [];
    let lastEndMs = 0;

    for (const region of sortedRegions) {
      if (region.startMs > lastEndMs) {
        pieces.push(this.clip.extractRegion(lastEndMs, region.startMs));
      }
      lastEndMs = region.endMs;
    }

    const totalDurationMs = this.clip.durationMs;
    if (lastEndMs < totalDurationMs) {
      pieces.push(this.clip.extractRegion(lastEndMs, totalDurationMs));
    }

    this.regionManager.clearSelections();

    if (pieces.length === 0) return [];

    const combined = Clip.concat(pieces, buffer.sampleRate);
    const newClip = new Clip(combined, { offsetMs: this.clip.getOffsetMs() });
    this.clip = newClip;

    return [newClip];
  }

  trim(): Clip {
    if (!this.clip) throw new Error('No clip loaded');

    const selectedRegions = this.regionManager.getSelectedRegions();
    if (selectedRegions.length === 0) throw new Error('No selection');

    const sortedRegions = [...selectedRegions].sort((a, b) => a.startMs - b.startMs);

    const pieces: AudioBuffer[] = [];
    for (const region of sortedRegions) {
      pieces.push(this.clip.extractRegion(region.startMs, region.endMs));
    }

    this.regionManager.clearSelections();

    const combined = Clip.concat(pieces, this.clip.getAudioBuffer().sampleRate);
    const newClip = new Clip(combined, { offsetMs: this.clip.getOffsetMs() });
    this.clip = newClip;
    return newClip;
  }

  split(timeMs: number): [Clip, Clip] {
    if (!this.clip) throw new Error('No clip loaded');

    const before = this.clip.extractRegion(0, timeMs);
    const after = this.clip.extractRegion(timeMs, this.clip.durationMs);

    const clip1 = new Clip(before, { offsetMs: this.clip.getOffsetMs() });
    const clip2 = new Clip(after, { offsetMs: this.clip.getOffsetMs() + timeMs });

    return [clip1, clip2];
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
