import { describe, expect, it } from 'vitest';
import { EventBus } from '../event-bus';
import { Timeline } from '../timeline';

function createTimeline(): Timeline {
  const bus = new EventBus();
  return new Timeline(bus);
}

describe('Timeline', () => {
  it('should initialize with defaults', () => {
    const tl = createTimeline();
    expect(tl.durationMs).toBe(0);
    expect(tl.playheadMs).toBe(0);
    expect(tl.zoom).toBe(1);
    expect(tl.scrollMs).toBe(0);
  });

  it('should set and get durationMs', () => {
    const tl = createTimeline();
    tl.durationMs = 5000;
    expect(tl.durationMs).toBe(5000);
  });

  it('should not allow negative durationMs', () => {
    const tl = createTimeline();
    tl.durationMs = -100;
    expect(tl.durationMs).toBe(0);
  });

  it('should clamp playheadMs to duration', () => {
    const tl = createTimeline();
    tl.durationMs = 5000;
    tl.playheadMs = 3000;
    expect(tl.playheadMs).toBe(3000);
    tl.playheadMs = 10000;
    expect(tl.playheadMs).toBe(5000);
    tl.playheadMs = -100;
    expect(tl.playheadMs).toBe(0);
  });

  it('should clamp zoom to min/max', () => {
    const tl = createTimeline();
    tl.zoom = 0.00001;
    expect(tl.zoom).toBe(0.001);
    tl.zoom = 1000;
    expect(tl.zoom).toBe(100);
  });

  it('should not allow negative scrollMs', () => {
    const tl = createTimeline();
    tl.scrollMs = -100;
    expect(tl.scrollMs).toBe(0);
  });

  it('should convert timeToPixels', () => {
    const tl = createTimeline();
    tl.durationMs = 10000;
    tl.zoom = 1;
    expect(tl.timeToPixels(5000, 1000)).toBe(500);
  });

  it('should return 0 from timeToPixels when duration is 0', () => {
    const tl = createTimeline();
    expect(tl.timeToPixels(5000, 1000)).toBe(0);
  });

  it('should convert pixelsToTime', () => {
    const tl = createTimeline();
    tl.durationMs = 10000;
    tl.zoom = 1;
    expect(tl.pixelsToTime(500, 1000)).toBe(5000);
  });

  it('should return 0 from pixelsToTime when containerWidth is 0', () => {
    const tl = createTimeline();
    tl.durationMs = 10000;
    expect(tl.pixelsToTime(500, 0)).toBe(0);
  });

  it('should zoomIn', () => {
    const tl = createTimeline();
    const initialZoom = tl.zoom;
    tl.zoomIn();
    expect(tl.zoom).toBeGreaterThan(initialZoom);
  });

  it('should zoomOut', () => {
    const tl = createTimeline();
    tl.zoom = 10;
    const initialZoom = tl.zoom;
    tl.zoomOut();
    expect(tl.zoom).toBeLessThan(initialZoom);
  });

  it('should zoomToFit', () => {
    const tl = createTimeline();
    tl.durationMs = 10000;
    tl.zoomToFit(1000);
    expect(tl.zoom).toBe(0.1);
  });

  it('should not zoomToFit with zero duration', () => {
    const tl = createTimeline();
    tl.zoomToFit(1000);
    expect(tl.zoom).toBe(1);
  });
});
