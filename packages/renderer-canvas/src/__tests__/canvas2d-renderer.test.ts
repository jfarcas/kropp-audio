import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Canvas2DRenderer, type RendererState } from '../canvas2d-renderer';
import type { RegionDrawInfo } from '../region-overlay';
import type { TrackLaneData } from '../track-lane';

function mockGetContext() {
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (contextId: string) {
    if (contextId === '2d') {
      const calls: Array<{ method: string; args: unknown[] }> = [];
      const handler: ProxyHandler<object> = {
        get() {
          return (...args: unknown[]) => {
            calls.push({ method: '', args });
            return undefined;
          };
        },
        set() {
          return true;
        },
      };
      return new Proxy({} as object, handler) as unknown as CanvasRenderingContext2D;
    }
    return original.call(this, contextId);
  };
  return () => {
    HTMLCanvasElement.prototype.getContext = original;
  };
}

function createContainer(): HTMLElement {
  const div = document.createElement('div');
  div.style.width = '800px';
  div.style.height = '400px';
  Object.defineProperty(div, 'clientWidth', { value: 800, configurable: true });
  Object.defineProperty(div, 'clientHeight', { value: 400, configurable: true });
  return div;
}

function makeTrackData(overrides: Partial<TrackLaneData> = {}): TrackLaneData {
  return {
    trackId: 't1',
    trackName: 'Test',
    durationMs: 60000,
    regions: [] as RegionDrawInfo[],
    volume: 1.0,
    muted: false,
    solo: false,
    ...overrides,
  };
}

function makeState(overrides: Partial<RendererState> = {}): RendererState {
  return {
    tracks: [makeTrackData()],
    durationMs: 60000,
    playheadMs: 0,
    scrollMs: 0,
    zoom: 100,
    isPlaying: false,
    ...overrides,
  };
}

describe('Canvas2DRenderer', () => {
  let container: HTMLElement;
  let restoreGetContext: () => void;

  beforeEach(() => {
    container = createContainer();
    document.body.appendChild(container);
    restoreGetContext = mockGetContext();
  });

  afterEach(() => {
    restoreGetContext();
    document.body.removeChild(container);
  });

  it('should create canvas and append to container', () => {
    const renderer = new Canvas2DRenderer(container);
    const canvas = renderer.getCanvas();
    expect(canvas).toBeInstanceOf(HTMLCanvasElement);
    expect(container.contains(canvas)).toBe(true);
    renderer.destroy();
  });

  it('should render without error when data is set', () => {
    const renderer = new Canvas2DRenderer(container);
    renderer.setData(makeState());
    expect(() => renderer.render()).not.toThrow();
    renderer.destroy();
  });

  it('should not throw when rendering without data', () => {
    const renderer = new Canvas2DRenderer(container);
    expect(() => renderer.render()).not.toThrow();
    renderer.destroy();
  });

  it('should resize canvas', () => {
    const renderer = new Canvas2DRenderer(container);
    renderer.resize(1024, 768);
    const canvas = renderer.getCanvas();
    expect(canvas.style.width).toBe('1024px');
    expect(canvas.style.height).toBe('768px');
    renderer.destroy();
  });

  it('should handle devicePixelRatio on resize', () => {
    const originalDpr = window.devicePixelRatio;
    Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
    const renderer = new Canvas2DRenderer(container);
    renderer.resize(800, 400);
    const canvas = renderer.getCanvas();
    expect(canvas.width).toBe(1600);
    expect(canvas.height).toBe(800);
    renderer.destroy();
    Object.defineProperty(window, 'devicePixelRatio', { value: originalDpr, configurable: true });
  });

  it('should destroy and remove canvas', () => {
    const renderer = new Canvas2DRenderer(container);
    const canvas = renderer.getCanvas();
    renderer.destroy();
    expect(container.contains(canvas)).toBe(false);
  });

  it('should start and stop animation', () => {
    const renderer = new Canvas2DRenderer(container);
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame');

    renderer.startAnimation(() => makeState());
    expect(rafSpy).toHaveBeenCalled();

    renderer.stopAnimation();
    expect(cancelSpy).toHaveBeenCalledWith(1);

    rafSpy.mockRestore();
    cancelSpy.mockRestore();
    renderer.destroy();
  });

  it('should convert X to time', () => {
    const renderer = new Canvas2DRenderer(container);
    renderer.setData(makeState({ scrollMs: 0, zoom: 100 }));
    const time = renderer.getTimeFromX(650);
    expect(time).toBe(5000);
    renderer.destroy();
  });

  it('should convert time to X', () => {
    const renderer = new Canvas2DRenderer(container);
    renderer.setData(makeState({ scrollMs: 0, zoom: 100 }));
    const x = renderer.getXFromTime(5000);
    expect(x).toBe(650);
    renderer.destroy();
  });

  it('should return 0 for getTimeFromX with no data', () => {
    const renderer = new Canvas2DRenderer(container);
    expect(renderer.getTimeFromX(100)).toBe(0);
    renderer.destroy();
  });

  it('should return 0 for getXFromTime with no data', () => {
    const renderer = new Canvas2DRenderer(container);
    expect(renderer.getXFromTime(5000)).toBe(0);
    renderer.destroy();
  });

  it('should render multiple tracks', () => {
    const renderer = new Canvas2DRenderer(container);
    renderer.setData(
      makeState({
        tracks: [makeTrackData({ trackId: 't1' }), makeTrackData({ trackId: 't2' })],
      }),
    );
    expect(() => renderer.render()).not.toThrow();
    renderer.destroy();
  });
});
