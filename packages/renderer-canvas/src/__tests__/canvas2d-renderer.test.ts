import { KroppAudioEngine } from '@kropp-audio/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Canvas2DRenderer } from '../canvas2d-renderer';

function mockGetContext() {
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, contextId: string) {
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
  } as typeof original;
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

describe('Canvas2DRenderer', () => {
  let container: HTMLElement;
  let engine: KroppAudioEngine;
  let restoreGetContext: () => void;

  beforeEach(() => {
    container = createContainer();
    document.body.appendChild(container);
    restoreGetContext = mockGetContext();
    engine = new KroppAudioEngine({ autoCreateAudioContext: false });
  });

  afterEach(() => {
    engine.destroy();
    restoreGetContext();
    document.body.removeChild(container);
  });

  it('should create canvas and append to container', () => {
    const renderer = new Canvas2DRenderer(engine, container);
    const canvas = renderer.getCanvas();
    expect(canvas).toBeInstanceOf(HTMLCanvasElement);
    expect(container.contains(canvas)).toBe(true);
    renderer.destroy();
  });

  it('should resize canvas', () => {
    const renderer = new Canvas2DRenderer(engine, container);
    renderer.resize(1024, 768);
    const canvas = renderer.getCanvas();
    expect(canvas.style.width).toBe('1024px');
    expect(canvas.style.height).toBe('768px');
    renderer.destroy();
  });

  it('should handle devicePixelRatio on resize', () => {
    const originalDpr = window.devicePixelRatio;
    Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
    const renderer = new Canvas2DRenderer(engine, container);
    renderer.resize(800, 400);
    const canvas = renderer.getCanvas();
    expect(canvas.width).toBe(1600);
    expect(canvas.height).toBe(800);
    renderer.destroy();
    Object.defineProperty(window, 'devicePixelRatio', { value: originalDpr, configurable: true });
  });

  it('should destroy and remove canvas', () => {
    const renderer = new Canvas2DRenderer(engine, container);
    const canvas = renderer.getCanvas();
    renderer.destroy();
    expect(container.contains(canvas)).toBe(false);
  });

  it('should convert X to time', () => {
    const renderer = new Canvas2DRenderer(engine, container);
    engine.getTimeline().zoom = 100;
    const time = renderer.getTimeFromX(650);
    expect(time).toBe(5000);
    renderer.destroy();
  });

  it('should convert time to X', () => {
    const renderer = new Canvas2DRenderer(engine, container);
    engine.getTimeline().zoom = 100;
    const x = renderer.getXFromTime(5000);
    expect(x).toBe(650);
    renderer.destroy();
  });
});
