export class Timeline {
  private _durationMs = 0;
  private _playheadMs = 0;
  private _zoom = 1;
  private _scrollMs = 0;
  private onChange?: () => void;

  private static readonly MIN_ZOOM = 0.001;
  private static readonly MAX_ZOOM = 1000;
  private static readonly ZOOM_FACTOR = 1.5;

  constructor(onChange?: () => void) {
    this.onChange = onChange;
  }

  get durationMs(): number {
    return this._durationMs;
  }

  set durationMs(value: number) {
    const durationMs = Math.max(0, value);
    if (durationMs === this._durationMs) return;
    this._durationMs = durationMs;
    this._playheadMs = Math.min(this._playheadMs, durationMs);
    this.onChange?.();
  }

  get playheadMs(): number {
    return this._playheadMs;
  }

  set playheadMs(value: number) {
    const playheadMs = Math.max(0, Math.min(value, this._durationMs));
    if (playheadMs === this._playheadMs) return;
    this._playheadMs = playheadMs;
    this.onChange?.();
  }

  /** Pixels per second. */
  get zoom(): number {
    return this._zoom;
  }

  set zoom(value: number) {
    const zoom = Math.max(Timeline.MIN_ZOOM, Math.min(Timeline.MAX_ZOOM, value));
    if (zoom === this._zoom) return;
    this._zoom = zoom;
    this.onChange?.();
  }

  get scrollMs(): number {
    return this._scrollMs;
  }

  set scrollMs(value: number) {
    const scrollMs = Math.max(0, value);
    if (scrollMs === this._scrollMs) return;
    this._scrollMs = scrollMs;
    this.onChange?.();
  }

  timeToPixels(timeMs: number): number {
    return (timeMs * this._zoom) / 1000;
  }

  pixelsToTime(px: number): number {
    return (px * 1000) / this._zoom;
  }

  zoomIn(): void {
    this.zoom *= Timeline.ZOOM_FACTOR;
  }

  zoomOut(): void {
    this.zoom /= Timeline.ZOOM_FACTOR;
  }

  zoomToFit(containerWidth: number): void {
    if (this._durationMs === 0 || containerWidth === 0) return;
    this.zoom = (containerWidth * 1000) / this._durationMs;
  }
}
