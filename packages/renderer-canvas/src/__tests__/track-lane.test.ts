import { describe, expect, it } from 'vitest';
import { TrackLane, type TrackLaneData } from '../track-lane';
import { createMockCanvasContext, findCalls } from './test-utils';

function makeTrackData(overrides: Partial<TrackLaneData> = {}): TrackLaneData {
  return {
    trackId: 't1',
    trackName: 'Test Track',
    durationMs: 60000,
    regions: [],
    volume: 1.0,
    muted: false,
    solo: false,
    ...overrides,
  };
}

describe('TrackLane', () => {
  it('should draw header and waveform area', () => {
    const lane = new TrackLane();
    const ctx = createMockCanvasContext();
    const data = makeTrackData({
      peaks: [new Float32Array(100).fill(0.5)],
    });
    lane.draw(ctx, data, 0, 0, 800);
    const fills = findCalls(ctx, 'fillRect');
    expect(fills.length).toBeGreaterThan(0);
  });

  it('should draw header with track name', () => {
    const lane = new TrackLane();
    const ctx = createMockCanvasContext();
    const data = makeTrackData({ trackName: 'My Audio' });
    lane.drawHeader(ctx, data, 0, 0, 150, 120);
    const textCalls = findCalls(ctx, 'fillText');
    const names = textCalls.map((c) => c.args[0]);
    expect(names).toContain('My Audio');
  });

  it('should show muted indicator', () => {
    const lane = new TrackLane();
    const ctx = createMockCanvasContext();
    const data = makeTrackData({ muted: true });
    lane.drawHeader(ctx, data, 0, 0, 150, 120);
    const textCalls = findCalls(ctx, 'fillText');
    const texts = textCalls.map((c) => c.args[0]);
    expect(texts).toContain('M');
  });

  it('should show solo indicator', () => {
    const lane = new TrackLane();
    const ctx = createMockCanvasContext();
    const data = makeTrackData({ solo: true });
    lane.drawHeader(ctx, data, 0, 0, 150, 120);
    const textCalls = findCalls(ctx, 'fillText');
    const texts = textCalls.map((c) => c.args[0]);
    expect(texts).toContain('S');
  });

  it('should show volume percentage', () => {
    const lane = new TrackLane();
    const ctx = createMockCanvasContext();
    const data = makeTrackData({ volume: 0.75 });
    lane.drawHeader(ctx, data, 0, 0, 150, 120);
    const textCalls = findCalls(ctx, 'fillText');
    const texts = textCalls.map((c) => c.args[0]);
    expect(texts).toContain('Vol: 75%');
  });

  it('should draw without peaks (header and separator only)', () => {
    const lane = new TrackLane();
    const ctx = createMockCanvasContext();
    const data = makeTrackData({ peaks: undefined });
    lane.draw(ctx, data, 0, 0, 800);
    const fills = findCalls(ctx, 'fillRect');
    expect(fills.length).toBeGreaterThan(0);
  });

  it('should return default track height', () => {
    const lane = new TrackLane();
    expect(lane.getTrackHeight()).toBe(120);
  });

  it('should use custom track height', () => {
    const lane = new TrackLane({ trackHeight: 200 });
    expect(lane.getTrackHeight()).toBe(200);
  });

  it('should draw regions when scroll and zoom are provided', () => {
    const lane = new TrackLane();
    const ctx = createMockCanvasContext();
    const data = makeTrackData({
      peaks: [new Float32Array(100).fill(0.5)],
      regions: [
        {
          id: 'r1',
          startMs: 1000,
          endMs: 3000,
          isSelected: true,
          type: 'selection' as const,
        },
      ],
    });
    lane.draw(ctx, data, 0, 0, 800, undefined, 0, 100);
    const strokeCalls = findCalls(ctx, 'strokeRect');
    expect(strokeCalls.length).toBeGreaterThanOrEqual(1);
  });

  it('should use its waveColor only for tracks without a colour', () => {
    const lane = new TrackLane({ waveColor: '#00c800' });
    const peaks = [new Float32Array(100).fill(0.5)];
    const coloursFor = (color?: string) => {
      const ctx = createMockCanvasContext();
      lane.draw(ctx, makeTrackData({ peaks, color }), 0, 0, 800);
      return findCalls(ctx, 'fillStyle').map((c) => c.args[0]);
    };

    expect(coloursFor()).toContain('#00c800');
    expect(coloursFor('#c8c800')).toContain('#c8c800');
    expect(coloursFor('#c8c800')).not.toContain('#00c800');
  });
});
