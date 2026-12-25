export interface RendererOptions {
  /** Waveform colour of the tracks without a `color` of their own. */
  waveColor?: string;
  selectionColor?: string;
  playheadColor?: string;
  backgroundColor?: string;
  trackHeight?: number;
  timeRulerHeight?: number;
  /** Width of the track headers. Use 0 when the page has its own. Default: 150. */
  headerWidth?: number;
  /** Limits of the wheel zoom, in pixels per second. Default: 1 and 1000. */
  minZoom?: number;
  maxZoom?: number;
  snapToGrid?: boolean;
  gridSizeMs?: number;
  /** Called when the user scrolls the tracks with the mouse or the keyboard, for pages that have their own headers. */
  onVerticalScroll?: (scrollTop: number) => void;
}

export interface RendererAdapter {
  render(): void;
  destroy(): void;
  resize(width: number, height: number): void;
}
