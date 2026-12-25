import type { Canvas2DRenderer } from './canvas2d-renderer';
import type { RendererOptions } from './types';

/** Scrolls because the user asked for it, and tells the page if the tracks have moved. */
export function scrollTracksTo(
  renderer: Canvas2DRenderer,
  scrollTop: number,
  { onVerticalScroll }: Required<RendererOptions>,
): void {
  const before = renderer.scrollTop;
  renderer.scrollTop = scrollTop;
  if (renderer.scrollTop !== before) onVerticalScroll(renderer.scrollTop);
}
