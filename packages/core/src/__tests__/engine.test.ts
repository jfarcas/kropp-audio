import { describe, expect, it, vi } from 'vitest';
import { Clip } from '../clip';
import { KroppAudioEngine } from '../engine';
import { createMockAudioBuffer } from './test-utils';

describe('KroppAudioEngine', () => {
  it('should create engine', () => {
    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    expect(engine).toBeDefined();
    expect(engine.getAllTracks()).toHaveLength(0);
  });

  it('should add track from clip', () => {
    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    const buffer = createMockAudioBuffer({ length: 44100, sampleRate: 44100 });
    const clip = new Clip(buffer);
    const track = engine.addTrack(clip, { name: 'Test' });
    expect(track.name).toBe('Test');
    expect(track.hasClip()).toBe(true);
    expect(engine.getAllTracks()).toHaveLength(1);
    expect(engine.getTrack(track.id)).toBe(track);
  });

  it('should emit track:added event', () => {
    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    const handler = vi.fn();
    engine.on('track:added', handler);
    const buffer = createMockAudioBuffer({});
    engine.addTrack(new Clip(buffer));
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0][0].track).toBeDefined();
    expect(handler.mock.calls[0][0].index).toBe(0);
  });

  it('should remove track', () => {
    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    const buffer = createMockAudioBuffer({});
    const track = engine.addTrack(new Clip(buffer));
    engine.removeTrack(track.id);
    expect(engine.getAllTracks()).toHaveLength(0);
    expect(engine.getTrack(track.id)).toBeUndefined();
  });

  it('should emit track:removed event', () => {
    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    const handler = vi.fn();
    engine.on('track:removed', handler);
    const buffer = createMockAudioBuffer({});
    const track = engine.addTrack(new Clip(buffer));
    engine.removeTrack(track.id);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('should return timeline', () => {
    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    expect(engine.getTimeline()).toBeDefined();
  });

  it('should return peak provider', () => {
    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    expect(engine.getPeakProvider()).toBeDefined();
  });

  it('should update timeline duration when adding tracks', () => {
    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    const buffer = createMockAudioBuffer({ length: 44100, sampleRate: 44100 });
    engine.addTrack(new Clip(buffer));
    expect(engine.getTimeline().durationMs).toBe(1000);
  });

  it('should update timeline duration when removing tracks', () => {
    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    const buffer = createMockAudioBuffer({ length: 44100, sampleRate: 44100 });
    const track = engine.addTrack(new Clip(buffer));
    engine.removeTrack(track.id);
    expect(engine.getTimeline().durationMs).toBe(0);
  });

  it('should export WAV', async () => {
    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    const buffer = createMockAudioBuffer({ length: 44100, sampleRate: 44100, channels: 1 });
    engine.addTrack(new Clip(buffer));
    const blob = await engine.exportWAV({ bitDepth: 16 });
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe('audio/wav');
    expect(blob.size).toBeGreaterThan(44);
  });

  it('should emit export events', async () => {
    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    const buffer = createMockAudioBuffer({ length: 44100, sampleRate: 44100 });
    engine.addTrack(new Clip(buffer));

    const startHandler = vi.fn();
    const completeHandler = vi.fn();
    engine.on('export:start', startHandler);
    engine.on('export:complete', completeHandler);

    await engine.exportWAV();
    expect(startHandler).toHaveBeenCalledTimes(1);
    expect(completeHandler).toHaveBeenCalledTimes(1);
  });

  it('should throw when exporting with no tracks', async () => {
    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    await expect(engine.exportWAV()).rejects.toThrow('No tracks to export');
  });

  it('should export specific region', async () => {
    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    const buffer = createMockAudioBuffer({ length: 44100, sampleRate: 44100, channels: 1 });
    engine.addTrack(new Clip(buffer));
    const blob = await engine.exportWAV({
      region: { startMs: 250, endMs: 750 },
    });
    expect(blob).toBeInstanceOf(Blob);
  });

  it('should support undo/redo', () => {
    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    expect(engine.canUndo()).toBe(false);
    expect(engine.canRedo()).toBe(false);
    expect(engine.undo()).toBe(false);
    expect(engine.redo()).toBe(false);
  });

  it('should destroy cleanly', () => {
    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    const buffer = createMockAudioBuffer({});
    engine.addTrack(new Clip(buffer));
    engine.destroy();
    expect(engine.getAllTracks()).toHaveLength(0);
  });

  it('should handle multiple tracks', () => {
    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    engine.addTrack(new Clip(createMockAudioBuffer({})), { name: 'Track 1' });
    engine.addTrack(new Clip(createMockAudioBuffer({})), { name: 'Track 2' });
    engine.addTrack(new Clip(createMockAudioBuffer({})), { name: 'Track 3' });
    const tracks = engine.getAllTracks();
    expect(tracks).toHaveLength(3);
    expect(tracks[0].name).toBe('Track 1');
    expect(tracks[1].name).toBe('Track 2');
    expect(tracks[2].name).toBe('Track 3');
  });

  it('should keep track order after removal', () => {
    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    const t1 = engine.addTrack(new Clip(createMockAudioBuffer({})), { name: 'T1' });
    const t2 = engine.addTrack(new Clip(createMockAudioBuffer({})), { name: 'T2' });
    const t3 = engine.addTrack(new Clip(createMockAudioBuffer({})), { name: 'T3' });
    engine.removeTrack(t2.id);
    const tracks = engine.getAllTracks();
    expect(tracks).toHaveLength(2);
    expect(tracks[0].id).toBe(t1.id);
    expect(tracks[1].id).toBe(t3.id);
  });

  it('should auto-assign track colors', () => {
    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    const t1 = engine.addTrack(new Clip(createMockAudioBuffer({})));
    const t2 = engine.addTrack(new Clip(createMockAudioBuffer({})));
    const t3 = engine.addTrack(new Clip(createMockAudioBuffer({})));
    expect(t1.color).toBe('#4a90d9');
    expect(t2.color).toBe('#d94a90');
    expect(t3.color).toBe('#90d94a');
  });

  it('should allow overriding auto-assigned color', () => {
    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    const track = engine.addTrack(new Clip(createMockAudioBuffer({})), { color: '#ff0000' });
    expect(track.color).toBe('#ff0000');
  });

  it('should emit track:reordered event on reorderTracks', () => {
    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    const t1 = engine.addTrack(new Clip(createMockAudioBuffer({})), { name: 'T1' });
    const t2 = engine.addTrack(new Clip(createMockAudioBuffer({})), { name: 'T2' });
    const t3 = engine.addTrack(new Clip(createMockAudioBuffer({})), { name: 'T3' });

    const handler = vi.fn();
    engine.on('track:reordered', handler);

    engine.reorderTracks([t3.id, t1.id, t2.id]);
    expect(handler).toHaveBeenCalledTimes(1);

    const tracks = engine.getAllTracks();
    expect(tracks[0].id).toBe(t3.id);
    expect(tracks[1].id).toBe(t1.id);
    expect(tracks[2].id).toBe(t2.id);
  });

  it('should handle reorderTracks with partial ids', () => {
    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    const t1 = engine.addTrack(new Clip(createMockAudioBuffer({})), { name: 'T1' });
    const t2 = engine.addTrack(new Clip(createMockAudioBuffer({})), { name: 'T2' });
    const t3 = engine.addTrack(new Clip(createMockAudioBuffer({})), { name: 'T3' });

    engine.reorderTracks([t2.id]);
    const tracks = engine.getAllTracks();
    expect(tracks).toHaveLength(3);
    expect(tracks[0].id).toBe(t2.id);
    expect(tracks[1].id).toBe(t1.id);
    expect(tracks[2].id).toBe(t3.id);
  });

  it('should play creates sources for all non-muted tracks', async () => {
    const createBufferSourceSpy = vi.fn(() => {
      const node = {
        buffer: null as AudioBuffer | null,
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        disconnect: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      };
      return node;
    });
    const createGainSpy = vi.fn(() => ({
      connect: vi.fn(),
      disconnect: vi.fn(),
      gain: { value: 1 },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    const createStereoPannerSpy = vi.fn(() => ({
      connect: vi.fn(),
      disconnect: vi.fn(),
      pan: { value: 0 },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    const mockCtx = {
      state: 'running',
      currentTime: 0,
      destination: { connect: vi.fn(), disconnect: vi.fn() },
      createBufferSource: createBufferSourceSpy,
      createGain: createGainSpy,
      createStereoPanner: createStereoPannerSpy,
      resume: vi.fn().mockResolvedValue(undefined),
    };

    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    (engine as unknown as { audioContext: typeof mockCtx }).audioContext = mockCtx;

    engine.addTrack(new Clip(createMockAudioBuffer({ length: 44100, sampleRate: 44100 })));
    engine.addTrack(new Clip(createMockAudioBuffer({ length: 44100, sampleRate: 44100 })));

    await engine.play();

    expect(createBufferSourceSpy).toHaveBeenCalledTimes(2);
    expect(createStereoPannerSpy).toHaveBeenCalledTimes(2);

    engine.stop();
  });

  it('should respect solo logic during playback', async () => {
    const createBufferSourceSpy = vi.fn(() => ({
      buffer: null as AudioBuffer | null,
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      disconnect: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    const createGainSpy = vi.fn(() => ({
      connect: vi.fn(),
      disconnect: vi.fn(),
      gain: { value: 1 },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    const createStereoPannerSpy = vi.fn(() => ({
      connect: vi.fn(),
      disconnect: vi.fn(),
      pan: { value: 0 },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    const mockCtx = {
      state: 'running',
      currentTime: 0,
      destination: { connect: vi.fn(), disconnect: vi.fn() },
      createBufferSource: createBufferSourceSpy,
      createGain: createGainSpy,
      createStereoPanner: createStereoPannerSpy,
      resume: vi.fn().mockResolvedValue(undefined),
    };

    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    (engine as unknown as { audioContext: typeof mockCtx }).audioContext = mockCtx;

    engine.addTrack(new Clip(createMockAudioBuffer({ length: 44100, sampleRate: 44100 })));
    const t2 = engine.addTrack(
      new Clip(createMockAudioBuffer({ length: 44100, sampleRate: 44100 })),
    );
    t2.solo = true;

    await engine.play();

    expect(createBufferSourceSpy).toHaveBeenCalledTimes(1);

    engine.stop();
  });

  it('should skip muted tracks during playback', async () => {
    const createBufferSourceSpy = vi.fn(() => ({
      buffer: null as AudioBuffer | null,
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      disconnect: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    const createGainSpy = vi.fn(() => ({
      connect: vi.fn(),
      disconnect: vi.fn(),
      gain: { value: 1 },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    const createStereoPannerSpy = vi.fn(() => ({
      connect: vi.fn(),
      disconnect: vi.fn(),
      pan: { value: 0 },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    const mockCtx = {
      state: 'running',
      currentTime: 0,
      destination: { connect: vi.fn(), disconnect: vi.fn() },
      createBufferSource: createBufferSourceSpy,
      createGain: createGainSpy,
      createStereoPanner: createStereoPannerSpy,
      resume: vi.fn().mockResolvedValue(undefined),
    };

    const engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    (engine as unknown as { audioContext: typeof mockCtx }).audioContext = mockCtx;

    const t1 = engine.addTrack(
      new Clip(createMockAudioBuffer({ length: 44100, sampleRate: 44100 })),
    );
    engine.addTrack(new Clip(createMockAudioBuffer({ length: 44100, sampleRate: 44100 })));
    t1.muted = true;

    await engine.play();

    expect(createBufferSourceSpy).toHaveBeenCalledTimes(1);

    engine.stop();
  });
});
