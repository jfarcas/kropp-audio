import type { KroppAudioEngine, Region, Track } from '@kropp-audio/core';
import type { Canvas2DRenderer } from './canvas2d-renderer';
import { messages } from './messages';
import type { ScreenReader } from './screen-reader';
import { scrollTracksTo } from './scroll-tracks';
import type { RendererOptions } from './types';

/** Part of the visible timeline that an arrow key scrolls. */
const ARROW_SCROLL_RATIO = 0.1;
/** Part of the visible timeline that is left before a region when it is brought into view. */
const REVEAL_MARGIN_RATIO = 0.1;

const SHORTCUTS = 'Space Delete Escape Control+Z Control+Shift+Z ArrowLeft ArrowRight';

/** Plays, edits and goes through the regions with the keyboard, while the canvas has the focus. */
export class KeyboardControls {
  private engine: KroppAudioEngine;
  private renderer: Canvas2DRenderer;
  private screenReader: ScreenReader;
  private options: Required<RendererOptions>;
  private onRegionFocusChange: () => void;
  private canvas: HTMLCanvasElement;
  private _focusedRegionId: string | null = null;

  constructor(
    engine: KroppAudioEngine,
    renderer: Canvas2DRenderer,
    screenReader: ScreenReader,
    options: Required<RendererOptions>,
    onRegionFocusChange: () => void,
  ) {
    this.engine = engine;
    this.renderer = renderer;
    this.screenReader = screenReader;
    this.options = options;
    this.onRegionFocusChange = onRegionFocusChange;
    this.canvas = renderer.getCanvas();
    this.canvas.tabIndex = 0;
    // Inside the canvas, because its container can hide what is outside.
    this.canvas.style.outlineOffset = '-2px';
    this.canvas.setAttribute('aria-keyshortcuts', SHORTCUTS);
    this.canvas.addEventListener('keydown', this.handleKeyDown);
    this.canvas.addEventListener('blur', this.clearRegionFocus);
    this.canvas.addEventListener('mousedown', this.clearRegionFocus);
  }

  destroy(): void {
    this.canvas.removeEventListener('keydown', this.handleKeyDown);
    this.canvas.removeEventListener('blur', this.clearRegionFocus);
    this.canvas.removeEventListener('mousedown', this.clearRegionFocus);
  }

  /** The region that Tab has reached. */
  get focusedRegionId(): string | null {
    return this._focusedRegionId;
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    const isHandled =
      event.ctrlKey || event.metaKey ? this.handleHistoryKey(event) : this.handleKey(event);
    if (isHandled) event.preventDefault();
  };

  private handleHistoryKey({ key, shiftKey, altKey }: KeyboardEvent): boolean {
    if (altKey) return false;
    const letter = key.toLowerCase();
    if (letter === 'z' && !shiftKey) {
      this.engine.undo();
    } else if (letter === 'z' || (letter === 'y' && !shiftKey)) {
      this.engine.redo();
    } else {
      return false;
    }
    return true;
  }

  private handleKey(event: KeyboardEvent): boolean {
    if (event.altKey) return false;
    switch (event.key) {
      case ' ':
        if (!event.repeat) this.togglePlayback();
        return true;
      case 'Delete':
      case 'Backspace':
        this.cutSelections();
        return true;
      case 'Escape':
        return this.clearSelections();
      case 'ArrowLeft':
        this.scrollTimeline(-1);
        return true;
      case 'ArrowRight':
        this.scrollTimeline(1);
        return true;
      case 'Tab':
        return this.moveRegionFocus(event.shiftKey ? -1 : 1);
      default:
        return false;
    }
  }

  private togglePlayback(): void {
    if (this.engine.isPlaying) {
      this.engine.pause();
    } else {
      void this.engine.play();
    }
  }

  private getTracksWithSelection(): Track[] {
    return this.engine.getAllTracks().filter((track) => track.getSelectedRegions().length > 0);
  }

  private cutSelections(): void {
    const tracks = this.getTracksWithSelection();
    const regions = tracks.flatMap((track) => track.getSelectedRegions());
    const cutTracks = tracks.filter((track) => track.cut().length > 0);
    if (cutTracks.length > 1) {
      // Each track announces its own cut, and only the last one would be heard.
      const names = cutTracks.map(({ name }) => name).join(', ');
      this.screenReader.announce(messages.cut(names, regions.length));
    }
  }

  private clearSelections(): boolean {
    const tracks = this.getTracksWithSelection();
    if (tracks.length === 0) return false;
    for (const track of tracks) track.clearSelections();
    this.screenReader.announce(messages.selectionCleared);
    return true;
  }

  private getVisibleMs(): number {
    const width = this.canvas.clientWidth - this.options.headerWidth;
    return this.engine.getTimeline().pixelsToTime(width);
  }

  private scrollTimeline(direction: 1 | -1): void {
    const timeline = this.engine.getTimeline();
    timeline.scrollMs += direction * this.getVisibleMs() * ARROW_SCROLL_RATIO;
  }

  /** Returns false at the ends, so that Tab leaves the editor. */
  private moveRegionFocus(step: 1 | -1): boolean {
    const targets = this.engine
      .getAllTracks()
      .flatMap((track) => track.regions.getAllRegions().map((region) => ({ track, region })));
    const current = targets.findIndex(({ region }) => region.id === this._focusedRegionId);
    if (current === -1 && step === -1) return false;

    const next = current + step;
    if (next === targets.length) return false;
    if (next === -1) {
      this.clearRegionFocus();
      return true;
    }

    const { track, region } = targets[next];
    this.setRegionFocus(region.id);
    this.reveal(track, region);
    const position = `${next + 1} of ${targets.length}`;
    this.screenReader.announce(messages.region(region, position, track));
    return true;
  }

  private setRegionFocus(regionId: string | null): void {
    if (regionId === this._focusedRegionId) return;
    this._focusedRegionId = regionId;
    this.onRegionFocusChange();
  }

  private clearRegionFocus = (): void => this.setRegionFocus(null);

  private reveal(track: Track, region: Region): void {
    const timeline = this.engine.getTimeline();
    const visibleMs = this.getVisibleMs();
    const startMs = (track.getClip()?.getOffsetMs() ?? 0) + region.startMs;
    if (startMs < timeline.scrollMs || startMs >= timeline.scrollMs + visibleMs) {
      timeline.scrollMs = startMs - visibleMs * REVEAL_MARGIN_RATIO;
    }

    const { timeRulerHeight, trackHeight } = this.options;
    const top = this.engine.getAllTracks().indexOf(track) * trackHeight;
    const lanesHeight = this.canvas.clientHeight - timeRulerHeight;
    const lowestScrollTop = top + trackHeight - lanesHeight;
    const scrollTop = Math.min(Math.max(this.renderer.scrollTop, lowestScrollTop), top);
    scrollTracksTo(this.renderer, scrollTop, this.options);
  }
}
