export class Timeline {
  private _durationMs = 0;
  private _playheadMs = 0;
  private _zoom = 1;
  private _scrollMs = 0;

  private static readonly MIN_ZOOM = 0.001;
  private static readonly MAX_ZOOM = 1000;
  private static readonly ZOOM_FACTOR = 1.5;

  get durationMs(): number {
    return this._durationMs;
  }

  set durationMs(value: number) {
    this._durationMs = Math.max(0, value);
    this.playheadMs = this._playheadMs;
  }

  get playheadMs(): number {
    return this._playheadMs;
  }

  set playheadMs(value: number) {
    this._playheadMs = Math.max(0, Math.min(value, this._durationMs));
  }

  /** Pixels per second. */
  get zoom(): number {
    return this._zoom;
  }

  set zoom(value: number) {
    this._zoom = Math.max(Timeline.MIN_ZOOM, Math.min(Timeline.MAX_ZOOM, value));
  }

  get scrollMs(): number {
    return this._scrollMs;
  }

  set scrollMs(value: number) {
    this._scrollMs = Math.max(0, value);
  }

  timeToPixels(timeMs: number): number {
    return (timeMs * this._zoom) / 1000;
  }

  pixelsToTime(px: number): number {
    return (px * 1000) / this._zoom;
  }

  zoomIn(): void {
    this._zoom = Math.min(Timeline.MAX_ZOOM, this._zoom * Timeline.ZOOM_FACTOR);
  }

  zoomOut(): void {
    this._zoom = Math.max(Timeline.MIN_ZOOM, this._zoom / Timeline.ZOOM_FACTOR);
  }

  zoomToFit(containerWidth: number): void {
    if (this._durationMs === 0 || containerWidth === 0) return;
    this.zoom = (containerWidth * 1000) / this._durationMs;
  }
}
