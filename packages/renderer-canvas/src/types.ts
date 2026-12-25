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
  minZoom?: number;
  maxZoom?: number;
  snapToGrid?: boolean;
  gridSizeMs?: number;
}

export interface RendererAdapter {
  render(): void;
  destroy(): void;
  resize(width: number, height: number): void;
}
