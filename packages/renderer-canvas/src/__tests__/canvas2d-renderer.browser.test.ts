import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Canvas2DRenderer } from '../canvas2d-renderer';

const BACKGROUND = [16, 32, 48];
const PLAYHEAD = [255, 0, 0];

describe('Canvas2DRenderer in a real browser', () => {
  let container: HTMLDivElement;
  let renderer: Canvas2DRenderer;

  beforeEach(() => {
    container = document.createElement('div');
    container.style.cssText = 'width: 600px; height: 200px';
    document.body.append(container);
    renderer = new Canvas2DRenderer(container, {
      backgroundColor: `rgb(${BACKGROUND.join(', ')})`,
      playheadColor: `rgb(${PLAYHEAD.join(', ')})`,
    });
  });

  afterEach(() => {
    renderer.destroy();
    container.remove();
  });

  function pixelAt(x: number, y: number): number[] {
    const context = renderer.getCanvas().getContext('2d');
    if (!context) throw new Error('Canvas has no 2D context');
    const scale = window.devicePixelRatio;
    return Array.from(context.getImageData(x * scale, y * scale, 1, 1).data.slice(0, 3));
  }

  it('paints the background and the playhead', () => {
    renderer.setData({
      tracks: [],
      durationMs: 10_000,
      playheadMs: 5_000,
      scrollMs: 0,
      zoom: 60,
      isPlaying: false,
    });
    renderer.render();

    expect(pixelAt(renderer.getXFromTime(5_000), 100)).toEqual(PLAYHEAD);
    expect(pixelAt(500, 100)).toEqual(BACKGROUND);
  });
});
