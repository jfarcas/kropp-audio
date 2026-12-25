import { describe, expect, it, vi } from 'vitest';
import { Timeline } from '../timeline';

function createTimeline(): Timeline {
  return new Timeline();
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
    tl.zoom = 5000;
    expect(tl.zoom).toBe(1000);
  });

  it('should not allow negative scrollMs', () => {
    const tl = createTimeline();
    tl.scrollMs = -100;
    expect(tl.scrollMs).toBe(0);
  });

  it('should convert time to pixels using pixels per second', () => {
    const tl = createTimeline();
    tl.zoom = 200;
    expect(tl.timeToPixels(5000)).toBe(1000);
  });

  it('should convert pixels to time using pixels per second', () => {
    const tl = createTimeline();
    tl.zoom = 200;
    expect(tl.pixelsToTime(1000)).toBe(5000);
  });

  it('should convert the same way whatever the duration is', () => {
    const tl = createTimeline();
    tl.zoom = 50;
    tl.durationMs = 10000;
    const pixels = tl.timeToPixels(2000);
    tl.durationMs = 60000;
    expect(tl.timeToPixels(2000)).toBe(pixels);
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

  it('should fit the whole duration in the container', () => {
    const tl = createTimeline();
    tl.durationMs = 5000;
    tl.zoomToFit(1000);
    expect(tl.zoom).toBe(200);
    expect(tl.timeToPixels(tl.durationMs)).toBe(1000);
  });

  it('should keep zoomToFit within the zoom limits', () => {
    const tl = createTimeline();
    tl.durationMs = 100;
    tl.zoomToFit(1000);
    expect(tl.zoom).toBe(1000);
  });

  it('should not zoomToFit with zero duration', () => {
    const tl = createTimeline();
    tl.zoomToFit(1000);
    expect(tl.zoom).toBe(1);
  });

  describe('change notifications', () => {
    it.each<[string, (timeline: Timeline) => void]>([
      ['duration', (timeline) => (timeline.durationMs = 8000)],
      ['playhead', (timeline) => (timeline.playheadMs = 1000)],
      ['scroll', (timeline) => (timeline.scrollMs = 500)],
      ['zoom', (timeline) => (timeline.zoom = 50)],
      ['zoomIn', (timeline) => timeline.zoomIn()],
      ['zoomOut', (timeline) => timeline.zoomOut()],
      ['zoomToFit', (timeline) => timeline.zoomToFit(1000)],
    ])('notifies a change of %s once', (_name, change) => {
      const onChange = vi.fn();
      const timeline = new Timeline(onChange);
      timeline.durationMs = 5000;
      onChange.mockClear();

      change(timeline);

      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('notifies once when a shorter duration also moves the playhead', () => {
      const onChange = vi.fn();
      const timeline = new Timeline(onChange);
      timeline.durationMs = 5000;
      timeline.playheadMs = 4000;
      onChange.mockClear();

      timeline.durationMs = 2000;

      expect(timeline.playheadMs).toBe(2000);
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('does not notify when the value stays the same', () => {
      const onChange = vi.fn();
      const timeline = new Timeline(onChange);

      timeline.durationMs = 0;
      timeline.playheadMs = 1000;
      timeline.scrollMs = -100;
      timeline.zoom = 1;

      expect(onChange).not.toHaveBeenCalled();
    });
  });
});
