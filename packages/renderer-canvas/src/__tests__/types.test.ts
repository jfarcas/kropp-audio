import { describe, expect, it } from 'vitest';
import type { RendererAdapter, RendererOptions } from '../index';

describe('Renderer types', () => {
  it('should define RendererOptions with defaults', () => {
    const options: RendererOptions = {
      waveColor: '#4a90d9',
      trackHeight: 120,
      timeRulerHeight: 30,
    };
    expect(options.trackHeight).toBe(120);
  });

  it('should define RendererAdapter interface', () => {
    const adapter: RendererAdapter = {
      render: () => {},
      destroy: () => {},
      resize: (_w: number, _h: number) => {},
    };
    expect(adapter).toBeDefined();
  });
});
