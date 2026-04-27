export interface RendererOptions {
  waveColor?: string;
  selectionColor?: string;
  playheadColor?: string;
  backgroundColor?: string;
  trackHeight?: number;
  timeRulerHeight?: number;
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
