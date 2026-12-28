import { Clip, KroppAudioEngine, type Track } from '@kropp-audio/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Canvas2DRenderer } from '../canvas2d-renderer';

const SAMPLE_RATE = 8_000;
const HEADER_WIDTH = 100;
const RULER_HEIGHT = 30;
const TRACK_HEIGHT = 80;

describe('keyboard controls', () => {
  let container: HTMLDivElement;
  let engine: KroppAudioEngine;
  let renderer: Canvas2DRenderer;
  let first: Track;
  let second: Track;
  const onVerticalScroll = vi.fn();

  function addTrack(name: string): Track {
    const length = 2 * SAMPLE_RATE;
    return engine.addTrack(new Clip(new AudioBuffer({ length, sampleRate: SAMPLE_RATE })), {
      name,
    });
  }

  beforeEach(() => {
    onVerticalScroll.mockClear();
    container = document.createElement('div');
    container.style.cssText = 'width: 600px; height: 300px';
    document.body.append(container);
    engine = new KroppAudioEngine({ autoCreateAudioContext: false });
    engine.getTimeline().zoom = 100;
    renderer = new Canvas2DRenderer(engine, container, {
      headerWidth: HEADER_WIDTH,
      timeRulerHeight: RULER_HEIGHT,
      trackHeight: TRACK_HEIGHT,
      onVerticalScroll,
    });
    first = addTrack('Voice');
    second = addTrack('Music');
    renderer.getCanvas().focus();
  });

  afterEach(() => {
    renderer.destroy();
    engine.destroy();
    container.remove();
  });

  /** On the focused element, like a real key. */
  function pressKey(key: string, init?: KeyboardEventInit): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    document.activeElement?.dispatchEvent(event);
    return event;
  }

  const announcement = () => container.querySelector('[role="status"]')?.textContent?.trim();

  const selectionOf = (track: Track) =>
    track.getSelectedRegions().map(({ startMs, endMs }) => [startMs, endMs]);

  it('can have the focus', () => {
    expect(document.activeElement).toBe(renderer.getCanvas());
    expect(renderer.getCanvas().tabIndex).toBe(0);
  });

  it('does nothing when the focus is somewhere else', () => {
    const input = document.createElement('input');
    container.append(input);
    first.setSelection(500, 1_000);
    input.focus();
    pressKey('Delete');
    pressKey('Escape');

    expect(selectionOf(first)).toEqual([[500, 1_000]]);
    expect(first.durationMs).toBe(2_000);
  });

  it('plays and pauses with Space', async () => {
    const started = vi.fn();
    engine.on('playback:started', started);
    const event = pressKey(' ');
    // Firefox can need 2 seconds to start the audio for the first time.
    await vi.waitFor(() => expect(started).toHaveBeenCalledOnce(), { timeout: 10_000 });
    expect(event.defaultPrevented).toBe(true);

    pressKey(' ', { repeat: true });
    expect(engine.isPlaying).toBe(true);

    pressKey(' ');
    expect(engine.isPlaying).toBe(false);
  });

  it('pauses with Space while playback is starting', () => {
    const pause = vi.spyOn(engine, 'pause');
    pressKey(' ');
    pressKey(' ');

    expect(pause).toHaveBeenCalledOnce();
    expect(engine.isPlaying).toBe(false);
  });

  it.each(['Delete', 'Backspace'])('cuts all the selected regions with %s', (key) => {
    first.setSelection(500, 1_000);
    first.addSelection(1_500, 1_700);
    second.setSelection(0, 1_000);
    pressKey(key);

    expect(first.durationMs).toBe(1_300);
    expect(second.durationMs).toBe(1_000);
    expect(announcement()).toBe('Cut 3 regions in Voice, Music');
  });

  it('undoes and redoes a cut in several tracks with one key press', () => {
    first.setSelection(500, 1_000);
    second.setSelection(0, 1_000);
    pressKey('Delete');

    pressKey('z', { ctrlKey: true });
    expect([first.durationMs, second.durationMs]).toEqual([2_000, 2_000]);

    pressKey('Z', { ctrlKey: true, shiftKey: true });
    expect([first.durationMs, second.durationMs]).toEqual([1_500, 1_000]);
  });

  it('cuts nothing without a selection', () => {
    pressKey('Delete');

    expect(first.durationMs).toBe(2_000);
  });

  it.each([
    ['Ctrl+Z', 'Ctrl+Shift+Z', { ctrlKey: true }, { key: 'Z', shiftKey: true }],
    ['Cmd+Z', 'Cmd+Shift+Z', { metaKey: true }, { key: 'Z', shiftKey: true }],
    ['Ctrl+Z', 'Ctrl+Y', { ctrlKey: true }, { key: 'y', shiftKey: false }],
  ])('undoes with %s and redoes with %s', (_undo, _redo, modifier, redo) => {
    first.setSelection(500, 1_000);
    first.cut();

    expect(pressKey('z', modifier).defaultPrevented).toBe(true);
    expect(first.durationMs).toBe(2_000);

    pressKey(redo.key, { ...modifier, shiftKey: redo.shiftKey });
    expect(first.durationMs).toBe(1_500);
  });

  it('clears the selection of every track with Escape', () => {
    first.setSelection(500, 1_000);
    second.setSelection(500, 1_000);
    pressKey('Escape');

    expect(selectionOf(first)).toEqual([]);
    expect(selectionOf(second)).toEqual([]);
    expect(announcement()).toBe('Selection cleared');
  });

  it('scrolls the timeline with the arrows', () => {
    pressKey('ArrowRight');
    expect(engine.getTimeline().scrollMs).toBe(500);

    pressKey('ArrowLeft');
    pressKey('ArrowLeft');
    expect(engine.getTimeline().scrollMs).toBe(0);
  });

  it('leaves the shortcuts of the browser alone', () => {
    expect(pressKey('ArrowLeft', { altKey: true }).defaultPrevented).toBe(false);
    expect(pressKey('Tab', { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(pressKey('r', { ctrlKey: true }).defaultPrevented).toBe(false);
  });

  describe('Tab', () => {
    it('goes through the regions of all the tracks, and then leaves the editor', () => {
      second.setOffset(1_000);
      second.setSelection(500, 1_500);
      first.setSelection(1_000, 1_250);
      first.regions.createRegion(200, 200, 'marker').label = 'Intro';

      expect(pressKey('Tab').defaultPrevented).toBe(true);
      expect(announcement()).toBe('Marker Intro, 1 of 3, in Voice, at 0.2 s');
      pressKey('Tab');
      expect(announcement()).toBe('Selection, 2 of 3, in Voice, from 1 s to 1.25 s');
      pressKey('Tab');
      expect(announcement()).toBe('Selection, 3 of 3, in Music, from 1.5 s to 2.5 s');
      expect(pressKey('Tab').defaultPrevented).toBe(false);
    });

    it('goes back with Shift, and then leaves the editor', () => {
      first.setSelection(100, 200);
      first.addSelection(500, 1_000);
      pressKey('Tab');
      pressKey('Tab');

      expect(pressKey('Tab', { shiftKey: true }).defaultPrevented).toBe(true);
      expect(announcement()).toBe('Selection, 1 of 2, in Voice, from 0.1 s to 0.2 s');
      pressKey('Tab', { shiftKey: true });
      expect(pressKey('Tab', { shiftKey: true }).defaultPrevented).toBe(false);
    });

    it('leaves the editor when there are no regions', () => {
      expect(pressKey('Tab').defaultPrevented).toBe(false);
    });

    it('starts again when the editor gets the focus back', () => {
      first.setSelection(100, 200);
      pressKey('Tab');
      renderer.getCanvas().blur();
      renderer.getCanvas().focus();

      expect(pressKey('Tab').defaultPrevented).toBe(true);
    });

    it('starts again when the region no longer exists', () => {
      first.setSelection(100, 200);
      pressKey('Tab');
      first.setSelection(300, 400);
      pressKey('Tab');

      expect(announcement()).toBe('Selection, 1 of 1, in Voice, from 0.3 s to 0.4 s');
    });

    it('shows which region it is on', () => {
      const image = () => {
        renderer.render();
        return renderer.getCanvas().toDataURL();
      };
      first.setSelection(500, 1_000);
      const before = image();

      pressKey('Tab');
      expect(image()).not.toBe(before);
      renderer.getCanvas().blur();
      expect(image()).toBe(before);
    });

    it('brings the region into view', () => {
      for (let i = 0; i < 4; i++) addTrack(`Track ${i}`);
      const last = addTrack('Last');
      last.setOffset(20_000);
      last.setSelection(0, 500);
      pressKey('Tab');

      const x = renderer.getXFromTime(20_000);
      expect(x).toBeGreaterThanOrEqual(HEADER_WIDTH);
      expect(x).toBeLessThan(600);
      expect(renderer.getTrackFromY(299)).toBe(last);
      expect(onVerticalScroll).toHaveBeenCalledExactlyOnceWith(renderer.scrollTop);
    });
  });

  describe('screen readers', () => {
    it('describe the tracks, also after a change', async () => {
      const label = () => renderer.getCanvas().getAttribute('aria-label');
      renderer.render();
      expect(label()).toBe('Audio editor, 2 s, 2 tracks: Voice, Music');

      engine.removeTrack(second.id);
      first.name = 'Host';
      renderer.render();
      expect(label()).toBe('Audio editor, 2 s, 1 track: Host');

      engine.removeTrack(first.id);
      renderer.render();
      expect(label()).toBe('Audio editor, no tracks');
    });

    it('get the keys and know the shortcuts', () => {
      expect(renderer.getCanvas().getAttribute('role')).toBe('application');
      expect(renderer.getCanvas().getAttribute('aria-keyshortcuts')).toContain('Space');
    });

    it('hear the edits, wherever they are made', () => {
      first.setSelection(500, 1_000);
      first.cut();
      expect(announcement()).toBe('Cut 1 region in Voice');

      first.setSelection(0, 300);
      first.addSelection(500, 1_000);
      first.trim();
      expect(announcement()).toBe('Trimmed Voice to 2 regions');

      engine.undo();
      expect(announcement()).toBe('Undone');
      engine.redo();
      expect(announcement()).toBe('Redone');

      engine.seek(400);
      engine.splitAtPlayhead(first.id);
      expect(announcement()).toBe('Split Voice at 0.4 s');
    });

    it('hear the tracks that are added and removed', () => {
      const track = addTrack('Effects');
      expect(announcement()).toBe('Effects added');
      engine.removeTrack(track.id);
      expect(announcement()).toBe('Effects removed');
    });

    it('hear when an export ends', async () => {
      await engine.exportWAV();
      expect(announcement()).toBe('Export complete');
    });

    it('hear the same message twice', () => {
      const status = container.querySelector('[role="status"]');
      first.setSelection(0, 100);
      first.cut();
      first.setSelection(0, 100);
      first.cut();
      engine.undo();
      const before = status?.textContent;
      engine.undo();

      expect(announcement()).toBe('Undone');
      expect(status?.textContent).not.toBe(before);
    });
  });

  it('removes everything when the renderer is destroyed', () => {
    renderer.destroy();

    expect(container.childElementCount).toBe(0);
  });
});
