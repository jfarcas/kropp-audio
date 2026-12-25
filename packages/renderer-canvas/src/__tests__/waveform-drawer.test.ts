import { describe, expect, it } from 'vitest';
import { WaveformDrawer } from '../waveform-drawer';
import { createMockCanvasContext, findCalls } from './test-utils';

function makePeaks(length: number, value: number): Float32Array {
  const arr = new Float32Array(length);
  arr.fill(value);
  return arr;
}

describe('WaveformDrawer', () => {
  it('should use default options', () => {
    const drawer = new WaveformDrawer();
    const ctx = createMockCanvasContext();
    const peaks = [makePeaks(100, 0.5)];
    drawer.draw(ctx, peaks, 200, 100);
    const fillCalls = findCalls(ctx, 'fillRect');
    expect(fillCalls.length).toBeGreaterThan(0);
  });

  it('should draw background first', () => {
    const drawer = new WaveformDrawer();
    const ctx = createMockCanvasContext();
    const peaks = [makePeaks(100, 0.5)];
    drawer.draw(ctx, peaks, 200, 100);
    const fills = findCalls(ctx, 'fillRect');
    expect(fills[0].args[2]).toBe(200);
    expect(fills[0].args[3]).toBe(100);
  });

  it('should handle empty peaks', () => {
    const drawer = new WaveformDrawer();
    const ctx = createMockCanvasContext();
    drawer.draw(ctx, [], 200, 100);
    const fills = findCalls(ctx, 'fillRect');
    expect(fills.length).toBe(1);
  });

  it('should draw stereo with two channels', () => {
    const drawer = new WaveformDrawer({ waveColorRight: '#ff0000' });
    const ctx = createMockCanvasContext();
    const peaks = [makePeaks(100, 0.5), makePeaks(100, 0.3)];
    drawer.draw(ctx, peaks, 200, 100);
    const fills = findCalls(ctx, 'fillRect');
    expect(fills.length).toBeGreaterThan(2);
  });

  it('should draw with progress color', () => {
    const drawer = new WaveformDrawer({ progressColor: '#00ff00' });
    const ctx = createMockCanvasContext();
    const peaks = [makePeaks(200, 0.5)];
    drawer.draw(ctx, peaks, 200, 100, 0.5);
    const styleCalls = findCalls(ctx, 'fillStyle');
    expect(styleCalls.length).toBeGreaterThan(0);
  });

  it('should draw with barWidth > 0', () => {
    const drawer = new WaveformDrawer({ barWidth: 3, barGap: 2 });
    const ctx = createMockCanvasContext();
    const peaks = [makePeaks(50, 0.5)];
    drawer.draw(ctx, peaks, 200, 100);
    const fills = findCalls(ctx, 'fillRect');
    expect(fills.length).toBeGreaterThan(0);
  });

  it('should draw with barRadius > 0', () => {
    const drawer = new WaveformDrawer({ barWidth: 4, barRadius: 2 });
    const ctx = createMockCanvasContext();
    const peaks = [makePeaks(50, 0.5)];
    drawer.draw(ctx, peaks, 200, 100);
    const arcCalls = findCalls(ctx, 'arcTo');
    expect(arcCalls.length).toBeGreaterThan(0);
  });

  it('should draw a single channel via drawChannel', () => {
    const drawer = new WaveformDrawer();
    const ctx = createMockCanvasContext();
    const data = makePeaks(200, 0.5);
    drawer.drawChannel(ctx, data, 0, 0, 200, 100);
    const fills = findCalls(ctx, 'fillRect');
    expect(fills.length).toBeGreaterThan(0);
  });

  it('should draw the highest peak of each pixel', () => {
    const drawer = new WaveformDrawer();
    const ctx = createMockCanvasContext();
    const peaks = makePeaks(1000, 0);
    peaks[57] = 1;
    drawer.draw(ctx, [peaks], 100, 200);
    const [, ...bars] = findCalls(ctx, 'fillRect');
    const tallBars = bars.filter((bar) => bar.args[3] === 200);
    expect(tallBars.map((bar) => bar.args[0])).toEqual([5]);
  });

  it('should draw only the visible range', () => {
    const drawer = new WaveformDrawer();
    const ctx = createMockCanvasContext();
    const visibleRange = { startX: 50_000, endX: 50_200 };
    drawer.draw(ctx, [makePeaks(1000, 0.5)], 300_000, 100, undefined, visibleRange);
    const [, ...bars] = findCalls(ctx, 'fillRect');
    expect(bars.length).toBe(200);
    expect(bars[0].args[0]).toBe(50_000);
  });

  it('should handle zero height gracefully', () => {
    const drawer = new WaveformDrawer();
    const ctx = createMockCanvasContext();
    drawer.drawChannel(ctx, makePeaks(100, 0.5), 0, 0, 200, 0);
    const fills = findCalls(ctx, 'fillRect');
    expect(fills.length).toBe(0);
  });

  it('should update options', () => {
    const drawer = new WaveformDrawer();
    drawer.updateOptions({ waveColor: '#ff0000', backgroundColor: '#000000' });
    const ctx = createMockCanvasContext();
    drawer.draw(ctx, [makePeaks(100, 0.5)], 200, 100);
    const styleCalls = findCalls(ctx, 'fillStyle');
    expect(styleCalls.length).toBeGreaterThan(0);
  });
});
