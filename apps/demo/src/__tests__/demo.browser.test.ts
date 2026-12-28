import { Clip, encodeWAV, type KroppAudioEngine, type Track } from '@kropp-audio/core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import helpPage from '../../help.html?raw';
import page from '../../index.html?raw';
import { LONG_SAMPLE } from '../samples';

const SAMPLE_RATE = 44100;
const LEVEL = 0.4;
const WAV_HEADER_BYTES = 44;

let engine: KroppAudioEngine;

function find<T extends HTMLElement>(selector: string, root: ParentNode = document): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`Not found: ${selector}`);
  return element;
}

const button = (id: string) => find<HTMLButtonElement>(`#${id}`);
const status = () => find('#info-status').textContent;
const trackNames = () => engine.getAllTracks().map((track) => track.name);
const headerOf = (track: Track) => find(`[data-track-id="${track.id}"]`);

function enter(input: HTMLInputElement | HTMLSelectElement, value: string) {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Constant audio, so the level of each exported sample is what the effects have done to it. */
function createWAV(durationMs: number): Blob {
  const length = (durationMs / 1000) * SAMPLE_RATE;
  const buffer = new AudioBuffer({ length, sampleRate: SAMPLE_RATE, numberOfChannels: 1 });
  buffer.getChannelData(0).fill(LEVEL);
  return encodeWAV(buffer, 32);
}

async function openFile(name: string, durationMs = 1000): Promise<Track> {
  const files = new DataTransfer();
  files.items.add(new File([createWAV(durationMs)], name, { type: 'audio/wav' }));
  const input = find<HTMLInputElement>('#audio-file');
  const count = engine.getAllTracks().length;
  input.files = files.files;
  input.dispatchEvent(new Event('change'));
  // Decoding can need more than a second when the computer is busy.
  await vi.waitFor(
    () => {
      expect(engine.getAllTracks()).toHaveLength(count + 1);
      expect(find('#loading').hidden).toBe(true);
    },
    { timeout: 10_000 },
  );
  return engine.getAllTracks()[count];
}

async function exportLevels(track: Track): Promise<Float32Array> {
  const blob = await engine.exportWAV({ trackId: track.id, bitDepth: 32 });
  return new Float32Array(await blob.arrayBuffer(), WAV_HEADER_BYTES);
}

function addEffect(track: Track, type: string) {
  enter(find<HTMLSelectElement>('[data-field="add-effect"]', headerOf(track)), type);
}

const effectControl = (track: Track, param: string) =>
  find<HTMLInputElement>(`[data-param="${param}"]`, headerOf(track));

beforeAll(async () => {
  const { body } = new DOMParser().parseFromString(page, 'text/html');
  for (const script of body.querySelectorAll('script')) script.remove();
  document.body.replaceChildren(...body.childNodes);
  await import('../styles.css');
  await import('../main');
  engine = (window as Window & { kroppEngine?: KroppAudioEngine }).kroppEngine as KroppAudioEngine;
});

beforeEach(() => {
  engine.stop();
  for (const track of engine.getAllTracks()) engine.removeTrack(track.id);
});

describe('toolbar', () => {
  it('disables what needs a track when there are none', async () => {
    const ids = [
      'btn-play',
      'btn-split',
      'btn-export',
      'btn-export-mix',
      'btn-marker',
      'btn-vol-drop',
    ];
    const track = await openFile('a.wav');
    expect(ids.filter((id) => button(id).disabled)).toEqual([]);

    engine.removeTrack(track.id);

    expect(ids.filter((id) => !button(id).disabled)).toEqual([]);
  });

  it('cuts the selections of all the tracks as one edit', async () => {
    const first = await openFile('a.wav');
    const second = await openFile('b.wav');
    first.setSelection(0, 200);

    button('btn-cut').click();
    expect([first.durationMs, second.durationMs]).toEqual([800, 1000]);

    first.setSelection(0, 200);
    second.setSelection(0, 300);
    button('btn-cut').click();
    expect([first.durationMs, second.durationMs]).toEqual([600, 700]);

    button('btn-undo').click();
    expect([first.durationMs, second.durationMs]).toEqual([800, 1000]);
  });

  it('plays the selection of the active track', async () => {
    const first = await openFile('a.wav');
    const active = await openFile('b.wav');
    first.setSelection(0, 200);
    expect(button('btn-play-selection').disabled).toBe(true);
    active.setSelection(600, 900);

    button('btn-play-selection').click();
    // Firefox can need 2 seconds to start the audio for the first time.
    await vi.waitFor(() => expect(status()).toBe('Playing...'), { timeout: 10_000 });

    await vi.waitFor(() => expect(engine.getTimeline().playheadMs).toBeGreaterThanOrEqual(600));
  });
});

describe('looping the selection', () => {
  const loop = () => find<HTMLInputElement>('#loop-selection');

  async function playSelectionWithKeyboard(track: Track) {
    track.setSelection(200, 400);
    button('btn-play-selection').focus();
    await userEvent.keyboard('{Enter}');
    // Firefox can need 2 seconds to start the audio for the first time.
    await vi.waitFor(() => expect(status()).toBe('Playing...'), { timeout: 10_000 });
  }

  it('is off by default', async () => {
    const track = await openFile('a.wav');
    expect(loop().checked).toBe(false);

    await playSelectionWithKeyboard(track);

    await vi.waitFor(() => expect(status()).toBe('Finished'));
  });

  it('is turned on and off with the keyboard', async () => {
    const track = await openFile('a.wav');
    let ended = 0;
    engine.on('playback:ended', () => ended++);
    expect(loop().labels?.[0].textContent?.trim()).toBe('Loop selection');

    loop().focus();
    await userEvent.keyboard(' ');
    expect(loop().checked).toBe(true);
    await playSelectionWithKeyboard(track);
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect([engine.isPlaying, ended]).toEqual([true, 0]);

    button('btn-stop').click();
    expect(status()).toBe('Stopped');
    loop().focus();
    await userEvent.keyboard(' ');
    expect(loop().checked).toBe(false);
  });
});

describe('skipping the gaps of the selection', () => {
  it.each([
    { checked: false, playsGap: true },
    { checked: true, playsGap: false },
  ])('plays the gap: $playsGap, with the box checked: $checked', async ({ checked, playsGap }) => {
    const track = await openFile('a.wav');
    track.addSelection(0, 200);
    track.addSelection(700, 900);
    const box = find<HTMLInputElement>('#skip-gaps');
    expect(box.checked).toBe(false);
    if (checked) box.click();
    const positions: number[] = [];
    engine.on('playback:time', ({ timeMs }) => positions.push(timeMs));

    button('btn-play-selection').click();
    // Firefox can need 2 seconds to start the audio for the first time.
    await vi.waitFor(() => expect(status()).toBe('Finished'), { timeout: 10_000 });

    expect(positions.some((ms) => ms > 700)).toBe(true);
    expect(positions.some((ms) => ms > 250 && ms < 650)).toBe(playsGap);
    if (checked) box.click();
  });
});

describe('loading', () => {
  it('loads a track from a URL', async () => {
    const url = URL.createObjectURL(createWAV(500));
    enter(find<HTMLInputElement>('#audio-url'), url);
    find<HTMLFormElement>('#url-form').requestSubmit();

    await vi.waitFor(() => expect(trackNames()).toEqual([url.split('/').at(-1)]));
    expect(engine.getAllTracks()[0].durationMs).toBe(500);
  });

  it('shows how much has been decoded', async () => {
    const shown: (string | null)[] = [];
    engine.once('decode:progress', () => {
      queueMicrotask(() => shown.push(find('#loading-text').textContent));
    });

    await openFile('a.wav');

    expect(shown).toEqual(['Decoding audio... 0%']);
  });
});

describe('long audio', () => {
  const DURATION_MS = 2000;

  const createPeaks = () =>
    JSON.stringify({
      peaks: [new Array(200).fill(LEVEL)],
      samplesPerPeak: SAMPLE_RATE / 100,
      durationMs: DURATION_MS,
      sampleRate: SAMPLE_RATE,
      channels: 1,
    });

  function chooseFiles(...files: File[]) {
    const chosen = new DataTransfer();
    for (const file of files) chosen.items.add(file);
    const input = find<HTMLInputElement>('#long-audio-files');
    input.files = chosen.files;
    input.dispatchEvent(new Event('change'));
  }

  const audioFile = () => new File([createWAV(DURATION_MS)], 'long.wav', { type: 'audio/wav' });
  const peaksFile = (content = createPeaks()) => new File([content], 'long.wav.peaks.json');

  async function openLongAudio(): Promise<Track> {
    chooseFiles(peaksFile(), audioFile());
    await vi.waitFor(() => expect(engine.getAllTracks()).toHaveLength(1), { timeout: 10_000 });
    await vi.waitFor(() => expect(find('#loading').hidden).toBe(true));
    return engine.getAllTracks()[0];
  }

  it('is opened with its peaks, without decoding it, and fits in the view', async () => {
    const decode = vi.spyOn(BaseAudioContext.prototype, 'decodeAudioData');

    const track = await openLongAudio();

    expect(track.name).toBe('long.wav');
    expect(track.getClip()?.media?.peaks.peaks[0]).toHaveLength(200);
    expect(decode).not.toHaveBeenCalled();
    decode.mockRestore();
    expect(status()).toBe('Loaded (00:02.000)');
    const timeline = engine.getTimeline();
    expect(timeline.timeToPixels(DURATION_MS)).toBeCloseTo(find('canvas').clientWidth, 0);
  });

  it('is cut and undone from the toolbar', async () => {
    const track = await openLongAudio();
    track.setSelection(500, 1000);

    button('btn-cut').click();
    expect(track.getEdit().segments).toEqual([
      { startMs: 0, endMs: 500 },
      { startMs: 1000, endMs: DURATION_MS },
    ]);

    button('btn-undo').click();
    expect(track.durationMs).toBe(DURATION_MS);
  });

  it('disables only what is not available for it', async () => {
    const ids = ['btn-split', 'btn-vol-drop', 'btn-export', 'btn-export-mix'];
    const fields = ['offset', 'pan', 'add-effect'];
    const modes = find<HTMLSelectElement>('#edit-mode');
    const getDisabled = (track: Track) => [
      ...ids.filter((id) => button(id).disabled),
      ...fields.filter(
        (field) => find<HTMLInputElement>(`[data-field="${field}"]`, headerOf(track)).disabled,
      ),
      ...[...modes.options].filter(({ disabled }) => disabled).map(({ value }) => value),
    ];
    enter(modes, 'volume');

    const long = await openLongAudio();
    expect(getDisabled(long)).toEqual([...ids, ...fields, 'volume', 'pan']);
    expect(modes.value).toBe('selection');
    expect(['btn-play', 'btn-fade-in', 'btn-marker'].filter((id) => button(id).disabled)).toEqual(
      [],
    );

    engine.removeTrack(long.id);
    expect(getDisabled(await openFile('a.wav'))).toEqual([]);
  });

  it('asks for the file that is missing', async () => {
    chooseFiles(audioFile());
    expect(status()).toContain('peaks');

    chooseFiles(peaksFile());
    expect(status()).toContain('peaks');
    expect(engine.getAllTracks()).toEqual([]);
  });

  it('tells when the peaks cannot be read', async () => {
    chooseFiles(audioFile(), peaksFile('{}'));

    await vi.waitFor(() => expect(status()).toMatch(/^Error: .*peaks/));
    expect(engine.getAllTracks()).toEqual([]);
  });

  it('tells when it cannot be played', async () => {
    const track = await openLongAudio();
    const element = track.getClip()?.media?.element as HTMLAudioElement;
    vi.spyOn(element, 'play').mockRejectedValue(new Error('Blocked'));

    button('btn-play').click();

    // Firefox can need 2 seconds to start the audio for the first time.
    await vi.waitFor(() => expect(status()).toBe('Playback error: Blocked'), { timeout: 10_000 });
  });
});

describe('samples', () => {
  const DURATION_MS = 2000;

  /** Short audio in place of the long sample, which is not in the repository. */
  function useShortAudioAsLongSample() {
    const peaks = {
      peaks: [new Array(200).fill(LEVEL)],
      samplesPerPeak: SAMPLE_RATE / 100,
      durationMs: DURATION_MS,
      sampleRate: SAMPLE_RATE,
      channels: 1,
    };
    LONG_SAMPLE.audioUrl = URL.createObjectURL(createWAV(DURATION_MS));
    LONG_SAMPLE.peaksUrl = URL.createObjectURL(
      new Blob([JSON.stringify(peaks)], { type: 'application/json' }),
    );
  }

  const waitForSample = () =>
    vi.waitFor(() => expect(button('btn-sample').disabled).toBe(false), { timeout: 10_000 });

  afterEach(() => vi.restoreAllMocks());

  it('opens several tracks, with the voice ready to be cut', async () => {
    button('btn-sample').click();
    await waitForSample();

    expect(trackNames()).toEqual(['Voice', 'Music', 'Chime']);
    const [voice] = engine.getAllTracks();
    expect(voice.getClip()?.getOffsetMs()).toBe(1500);
    expect(find<HTMLInputElement>('[data-field="offset"]', headerOf(voice)).value).toBe('1.5');
    expect(find('#file-name').textContent).toBe('Sample');
    expect(headerOf(voice).classList.contains('active')).toBe(true);
    expect(status()).toContain('Cut');
  });

  it('opens hours of audio without decoding it', async () => {
    useShortAudioAsLongSample();
    const decode = vi.spyOn(BaseAudioContext.prototype, 'decodeAudioData');

    button('btn-long-sample').click();
    await waitForSample();

    expect(trackNames()).toEqual([LONG_SAMPLE.name]);
    expect(decode).not.toHaveBeenCalled();
    expect(status()).toBe('Loaded (00:02.000)');
  });

  it('replaces the tracks only if the user accepts', async () => {
    useShortAudioAsLongSample();
    await openFile('a.wav');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);

    button('btn-long-sample').click();
    await waitForSample();
    expect(trackNames()).toEqual(['a.wav']);

    confirm.mockReturnValue(true);
    button('btn-long-sample').click();
    await waitForSample();
    expect(trackNames()).toEqual([LONG_SAMPLE.name]);
  });

  it('cannot be opened twice at the same time', async () => {
    button('btn-sample').click();
    expect(button('btn-sample').disabled).toBe(true);
    expect(button('btn-long-sample').disabled).toBe(true);
    await waitForSample();
  });

  it('tells how to get the long sample when it is missing', async () => {
    LONG_SAMPLE.peaksUrl = URL.createObjectURL(new Blob(['<html>'], { type: 'text/html' }));

    button('btn-long-sample').click();
    await waitForSample();

    expect(status()).toContain('bun run samples');
    expect(engine.getAllTracks()).toEqual([]);
  });
});

describe('tracks', () => {
  it('moves a track in time', async () => {
    const track = await openFile('a.wav');

    enter(find<HTMLInputElement>('[data-field="offset"]', headerOf(track)), '1.5');

    expect(track.getClip()?.getOffsetMs()).toBe(1500);
    expect(find('#info-duration').textContent).toBe('Duration: 00:02.500');
  });

  it('shows the selection in the time of the ruler', async () => {
    const track = await openFile('a.wav');
    track.setOffset(1500);

    track.setSelection(200, 400);

    expect(find('#info-selection').textContent).toBe('Selection: 00:01.700 - 00:01.900');
  });

  it('reorders the tracks', async () => {
    const first = await openFile('a.wav');
    const second = await openFile('b.wav');

    find('[data-action="move-down"]', headerOf(first)).click();
    expect(trackNames()).toEqual(['b.wav', 'a.wav']);
    expect(find('#track-list').firstElementChild).toBe(headerOf(second));

    find('[data-action="move-up"]', headerOf(first)).click();
    expect(trackNames()).toEqual(['a.wav', 'b.wav']);
  });

  it('keeps the focus on the buttons that move a track', async () => {
    const [first] = [await openFile('a.wav'), await openFile('b.wav'), await openFile('c.wav')];
    const moveButton = (action: string) => find(`[data-action="${action}"]`, headerOf(first));
    moveButton('move-down').focus();

    await userEvent.keyboard('{Enter}');
    expect(trackNames()).toEqual(['b.wav', 'a.wav', 'c.wav']);
    expect(document.activeElement).toBe(moveButton('move-down'));

    await userEvent.keyboard('{Enter}');
    expect(trackNames()).toEqual(['b.wav', 'c.wav', 'a.wav']);
    // It cannot go further down.
    expect(document.activeElement).toBe(moveButton('move-up'));

    await userEvent.keyboard('{Enter}');
    expect(trackNames()).toEqual(['b.wav', 'a.wav', 'c.wav']);
    expect(document.activeElement).toBe(moveButton('move-up'));
  });

  it('warns when there are more tracks than recommended, and keeps adding them', async () => {
    const data = { length: SAMPLE_RATE / 10, sampleRate: SAMPLE_RATE };
    for (let i = 0; i < 16; i++) engine.addTrack(new Clip(new AudioBuffer(data)));
    const warning = '17 tracks: with more than 16, playback can be slow';
    expect(status()).not.toBe(warning);

    await openFile('last.wav');

    expect(status()).toBe(warning);
    expect(trackNames()).toHaveLength(17);
  });

  describe('dragging them in the list', () => {
    const grip = (track: Track) => find('.track-grip', headerOf(track));
    let tracks: Track[];

    beforeEach(async () => {
      tracks = [await openFile('a.wav'), await openFile('b.wav'), await openFile('c.wav')];
    });

    /** With the real pointer. `at` goes from 0 at the top of the other header to 1 at its bottom. */
    const dragOnto = (track: Track, other: Track, at: number) =>
      userEvent.dragAndDrop(grip(track), headerOf(other), {
        targetPosition: { x: 100, y: headerOf(other).clientHeight * at },
      });

    it('moves a track before or after another one, as one step', async () => {
      const [first, second, third] = tracks;
      await dragOnto(first, second, 0.9);
      expect(trackNames()).toEqual(['b.wav', 'a.wav', 'c.wav']);
      const shown = [...find('#track-list').children];
      expect(shown).toEqual([second, first, third].map(headerOf));

      await dragOnto(first, second, 0.1);
      expect(trackNames()).toEqual(['a.wav', 'b.wav', 'c.wav']);

      button('btn-undo').click();
      expect(trackNames()).toEqual(['b.wav', 'a.wav', 'c.wav']);
      button('btn-undo').click();
      expect(trackNames()).toEqual(['a.wav', 'b.wav', 'c.wav']);
    });

    it('leaves a track in its place when it is dropped next to itself', async () => {
      const reordered = vi.fn();
      const stopListening = engine.on('track:reordered', reordered);

      await dragOnto(tracks[0], tracks[1], 0.1);
      stopListening();

      expect(reordered).not.toHaveBeenCalled();
    });

    it('shows where the track will land until it is dropped', () => {
      const [first, second, third] = tracks;
      const send = (type: string, target: HTMLElement, at = 0.5) => {
        const { left, top, height } = target.getBoundingClientRect();
        target.dispatchEvent(
          new DragEvent(type, {
            bubbles: true,
            cancelable: true,
            clientX: left + 20,
            clientY: top + height * at,
            dataTransfer: new DataTransfer(),
          }),
        );
      };
      const marks = () =>
        tracks.map((track) => {
          const { classList } = headerOf(track);
          return ['dragging', 'drop-before', 'drop-after'].filter((name) =>
            classList.contains(name),
          );
        });

      send('dragstart', grip(second));
      send('dragover', headerOf(third), 0.9);
      expect(marks()).toEqual([[], ['dragging'], ['drop-after']]);
      send('dragenter', headerOf(third), 0.8);
      send('dragleave', find('.track-name', headerOf(third)));
      expect(marks()).toEqual([[], ['dragging'], ['drop-after']]);
      send('dragleave', headerOf(third), 5);
      expect(marks()).toEqual([[], ['dragging'], []]);
      send('dragenter', headerOf(third), 0.8);
      expect(marks()).toEqual([[], ['dragging'], ['drop-after']]);
      send('dragover', headerOf(first), 0.1);
      expect(marks()).toEqual([['drop-before'], ['dragging'], []]);
      send('dragover', headerOf(third), 0.1);
      expect(marks()).toEqual([[], ['dragging'], []]);

      send('dragover', headerOf(third), 0.9);
      send('dragend', grip(second));
      expect(marks()).toEqual([[], [], []]);
      expect(trackNames()).toEqual(['a.wav', 'b.wav', 'c.wav']);
    });

    it('ignores what is dragged from outside the list', () => {
      const event = new DragEvent('dragover', { bubbles: true, cancelable: true });
      headerOf(tracks[0]).dispatchEvent(event);

      expect(event.defaultPrevented).toBe(false);
    });
  });

  it('renames a track, which can be undone, and ignores an empty name', async () => {
    const track = await openFile('a.wav');
    const nameInput = () => find<HTMLInputElement>('[data-field="name"]', headerOf(track));
    enter(nameInput(), 'Voice');
    expect(track.name).toBe('Voice');

    enter(nameInput(), '  ');
    expect([track.name, nameInput().value]).toEqual(['Voice', 'Voice']);

    button('btn-undo').click();
    expect([track.name, nameInput().value]).toEqual(['a.wav', 'a.wav']);
  });

  it('shows mute and solo again when they are undone', async () => {
    const track = await openFile('a.wav');
    const isActive = (action: string) =>
      find(`[data-action="${action}"]`, headerOf(track)).classList.contains('active');
    find('[data-action="mute"]', headerOf(track)).click();
    find('[data-action="solo"]', headerOf(track)).click();
    expect([isActive('mute'), isActive('solo')]).toEqual([true, true]);

    button('btn-undo').click();
    expect([isActive('mute'), isActive('solo'), track.solo]).toEqual([true, false, false]);
    button('btn-undo').click();
    expect([isActive('mute'), track.muted]).toEqual([false, false]);
  });

  it('shows the mix and the offset again when a change is undone or redone', async () => {
    const track = await openFile('a.wav');
    const slider = (name: string) =>
      find<HTMLInputElement>(`[data-field="${name}"]`, headerOf(track)).value;
    const shown = () => [slider('volume'), slider('pan'), slider('offset')];
    enter(find<HTMLInputElement>('[data-field="volume"]', headerOf(track)), '50');
    enter(find<HTMLInputElement>('[data-field="pan"]', headerOf(track)), '-20');
    enter(find<HTMLInputElement>('[data-field="offset"]', headerOf(track)), '2');

    for (let i = 0; i < 3; i++) button('btn-undo').click();
    expect(shown()).toEqual(['100', '0', '0']);
    expect(headerOf(track).classList.contains('active')).toBe(true);

    for (let i = 0; i < 3; i++) button('btn-redo').click();
    expect(shown()).toEqual(['50', '-20', '2']);
  });

  it('adds markers at the playhead and removes them', async () => {
    const track = await openFile('a.wav');
    track.setOffset(500);
    engine.seek(700);

    button('btn-marker').click();
    const [marker] = track.regions.getAllRegions();
    expect(marker).toMatchObject({ type: 'marker', startMs: 200, endMs: 200, label: '1' });

    track.setSelection(0, 100);
    button('btn-clear-markers').click();
    expect(track.regions.getAllRegions().map(({ type }) => type)).toEqual(['selection']);
  });

  it('adds a marker with the name that is typed, in one step', async () => {
    const track = await openFile('a.wav');
    const nameInput = find<HTMLInputElement>('#marker-name');
    enter(nameInput, ' Chorus ');
    button('btn-marker').click();
    button('btn-marker').click();
    const labels = () => track.regions.getAllRegions().map(({ label }) => label);
    expect(labels()).toEqual(['Chorus', '2']);
    expect(nameInput.value).toBe('');

    button('btn-undo').click();
    button('btn-undo').click();
    expect(labels()).toEqual([]);
    button('btn-redo').click();
    expect(labels()).toEqual(['Chorus']);
  });

  it('brings back all the markers in one step after clearing them', async () => {
    const track = await openFile('a.wav');
    for (const timeMs of [0, 300, 600]) {
      engine.seek(timeMs);
      button('btn-marker').click();
    }
    button('btn-clear-markers').click();
    expect(track.regions.getAllRegions()).toEqual([]);

    button('btn-undo').click();

    expect(track.regions.getAllRegions().map(({ label }) => label)).toEqual(['1', '2', '3']);
    expect(button('btn-clear-markers').disabled).toBe(false);
  });

  it('does not add a marker outside the audio of the track', async () => {
    const track = await openFile('a.wav');
    track.setOffset(500);
    engine.seek(100);

    button('btn-marker').click();

    expect(track.regions.getAllRegions()).toEqual([]);
    expect(status()).toBe('The playhead is outside the active track');
  });
});

describe('selection fields', () => {
  const start = () => find<HTMLInputElement>('#selection-start');
  const end = () => find<HTMLInputElement>('#selection-end');
  const shown = () => [start().value, end().value];
  const ranges = (track: Track) =>
    track.getSelectedRegions().map(({ startMs, endMs }) => [startMs, endMs]);

  function select(from: string, to: string) {
    enter(start(), from);
    enter(end(), to);
    button('btn-select').click();
  }

  it.each([
    ['milliseconds', '1200', '62500.5', [1200, 62500.5]],
    ['MM:SS.mmm', '00:01.200', '01:02.500', [1200, 62500]],
    ['MM:SS and shorter fractions', '0:01.2', '1:02', [1200, 62000]],
  ])('select with %s', async (_name, from, to, expected) => {
    const track = await openFile('a.wav', 70_000);
    select(from, to);

    expect(ranges(track)).toEqual([expected]);
  });

  it('show the selection of the active track when it changes by other means', async () => {
    const first = await openFile('a.wav', 3000);
    const second = await openFile('b.wav', 3000);
    first.setSelection(100, 200);
    expect(shown()).toEqual(['', '']);

    second.setSelection(500, 1500);
    expect(shown()).toEqual(['00:00.500', '00:01.500']);
    const [region] = second.getSelectedRegions();
    second.regions.updateRegion(region.id, { endMs: 1750 });
    expect(shown()).toEqual(['00:00.500', '00:01.750']);
    second.addSelection(2000, 2500);
    expect(shown()).toEqual(['00:00.500', '00:02.500']);

    headerOf(first).click();
    expect(shown()).toEqual(['00:00.100', '00:00.200']);
    first.clearSelections();
    expect(shown()).toEqual(['', '']);
  });

  it('use the time of the ruler', async () => {
    const track = await openFile('a.wav', 3000);
    enter(find<HTMLInputElement>('[data-field="offset"]', headerOf(track)), '1.5');

    select('1700', '00:04.500');

    expect(ranges(track)).toEqual([[200, 3000]]);
    expect(shown()).toEqual(['00:01.700', '00:04.500']);
  });

  it('accept the times that they show, however exact the clip is', async () => {
    const track = await openFile('a.wav', 3000);
    track.setOffset(1000.4);
    track.setSelection(0, 3000);
    const [from, to] = shown();

    select(from, to);

    expect(status()).toBe('Selection changed');
    const [[startMs, endMs]] = ranges(track);
    expect(startMs).toBe(0);
    expect(endMs).toBeCloseTo(3000, -1);
  });

  it.each([
    ['an empty field', '', '500', 'Type the start and the end in ms or as MM:SS.mmm'],
    ['something else', 'abc', '500', 'Type the start and the end in ms or as MM:SS.mmm'],
    ['too many seconds', '00:75.000', '02:00', 'Type the start and the end in ms or as MM:SS.mmm'],
    ['a negative time', '-100', '500', 'Type the start and the end in ms or as MM:SS.mmm'],
    ['an empty range', '500', '500', 'The end of the selection must be after its start'],
    ['an inverted range', '800', '500', 'The end of the selection must be after its start'],
    ['a range past the end', '500', '1500', 'The track goes from 00:00.000 to 00:01.000'],
  ])('reject %s and change nothing', async (_name, from, to, message) => {
    const track = await openFile('a.wav');
    track.setSelection(100, 200);
    const undoStates = [engine.canUndo(), engine.canRedo()];

    select(from, to);

    expect(status()).toBe(message);
    expect(ranges(track)).toEqual([[100, 200]]);
    expect(shown()).toEqual([from, to]);
    expect([engine.canUndo(), engine.canRedo()]).toEqual(undoStates);
  });

  it('are disabled without an active track', async () => {
    const track = await openFile('a.wav');
    expect([start().disabled, end().disabled, button('btn-select').disabled]).toEqual([
      false,
      false,
      false,
    ]);
    track.setSelection(100, 200);
    engine.removeTrack(track.id);

    expect([start().disabled, end().disabled, button('btn-select').disabled]).toEqual([
      true,
      true,
      true,
    ]);
    expect(shown()).toEqual(['', '']);
  });
});

describe('effects', () => {
  it('changes the gain', async () => {
    const track = await openFile('a.wav');
    addEffect(track, 'gain');

    enter(effectControl(track, 'amount'), '0.5');

    expect((await exportLevels(track))[0]).toBeCloseTo(LEVEL / 2);
  });

  it('limits a parameter to its range and ignores an empty one', async () => {
    const track = await openFile('a.wav');
    addEffect(track, 'gain');
    const amount = effectControl(track, 'amount');
    const [effect] = track.effects.getAllEffects();

    enter(amount, '50');
    expect([effect.params.amount, amount.value]).toEqual([4, '4']);

    enter(amount, '');
    expect([effect.params.amount, amount.value]).toEqual([4, '4']);
  });

  it('normalizes', async () => {
    const track = await openFile('a.wav');
    addEffect(track, 'normalize');

    enter(effectControl(track, 'target'), '0.8');

    expect((await exportLevels(track))[0]).toBeCloseTo(0.8);
  });

  it('fades in and out', async () => {
    const track = await openFile('a.wav');

    addEffect(track, 'fade-in');
    enter(effectControl(track, 'durationMs'), '500');
    enter(effectControl(track, 'curve'), '1');
    const fadedIn = await exportLevels(track);
    expect(fadedIn[SAMPLE_RATE / 4]).toBeCloseTo(LEVEL / 4);
    expect(fadedIn.at(-1)).toBeCloseTo(LEVEL);

    addEffect(track, 'fade-out');
    expect((await exportLevels(track)).at(-1)).toBeCloseTo(0);
  });

  it('pans', async () => {
    const track = await openFile('a.wav');
    addEffect(track, 'pan');

    enter(effectControl(track, 'amount'), '-1');

    const samples = await exportLevels(track);
    expect([samples[2000], samples[2001]]).toEqual([expect.closeTo(LEVEL), expect.closeTo(0)]);
  });

  it('changes the bands of the equalizer', async () => {
    const track = await openFile('a.wav');
    addEffect(track, 'eq');

    // Constant audio only has the lowest frequency.
    enter(effectControl(track, 'high'), '-12');
    enter(effectControl(track, 'mid'), '-12');
    expect((await exportLevels(track)).at(-1)).toBeCloseTo(LEVEL);

    enter(effectControl(track, 'low'), '-12');
    expect((await exportLevels(track)).at(-1)).toBeCloseTo(LEVEL * 10 ** (-12 / 20));
  });

  it('compresses', async () => {
    const track = await openFile('a.wav');
    addEffect(track, 'compressor');

    enter(effectControl(track, 'threshold'), '-40');
    enter(effectControl(track, 'ratio'), '2');
    enter(effectControl(track, 'attack'), '0.01');
    enter(effectControl(track, 'release'), '0.1');

    const [effect] = track.effects.getAllEffects();
    expect(effect.params).toEqual({ threshold: -40, ratio: 2, attack: 0.01, release: 0.1 });
    const levels = await exportLevels(track);
    // Half the distance in dB between the level and the threshold.
    expect(levels[SAMPLE_RATE / 2]).toBeCloseTo(Math.sqrt(LEVEL * 0.01), 3);
  });

  it('reorders the effects', async () => {
    const track = await openFile('a.wav');
    addEffect(track, 'gain');
    addEffect(track, 'normalize');

    const moveUp = headerOf(track).querySelectorAll<HTMLButtonElement>('.eff-move');
    expect([...moveUp].map((b) => b.disabled)).toEqual([true, false]);
    moveUp[1].click();

    expect(track.effects.getAllEffects().map(({ type }) => type)).toEqual(['normalize', 'gain']);
    const names = [...headerOf(track).querySelectorAll('.eff-name')].map((e) => e.textContent);
    expect(names).toEqual(['normalize', 'gain']);
  });

  describe('keep the keyboard focus', () => {
    let track: Track;
    const effectTypes = () => track.effects.getAllEffects().map(({ type }) => type);
    const effectButton = (index: number, name: string) =>
      find(`.effect-item:nth-child(${index + 1}) .eff-${name}`, headerOf(track));

    beforeEach(async () => {
      track = await openFile('a.wav');
      for (const type of ['gain', 'normalize', 'pan']) addEffect(track, type);
    });

    it('when one is moved', async () => {
      effectButton(2, 'move').focus();

      await userEvent.keyboard('{Enter}');
      expect(effectTypes()).toEqual(['gain', 'pan', 'normalize']);
      expect(document.activeElement).toBe(effectButton(1, 'move'));

      await userEvent.keyboard('{Enter}');
      expect(effectTypes()).toEqual(['pan', 'gain', 'normalize']);
      // It cannot go further up.
      expect(document.activeElement).toBe(effectButton(0, 'bypass'));
    });

    it('when one is bypassed', async () => {
      effectButton(1, 'bypass').focus();

      await userEvent.keyboard('{Enter}');
      expect(document.activeElement).toBe(effectButton(1, 'bypass'));
      await userEvent.keyboard('{Enter}');

      expect(document.activeElement).toBe(effectButton(1, 'bypass'));
      expect(track.effects.getAllEffects().map(({ bypassed }) => bypassed)).toEqual([
        false,
        false,
        false,
      ]);
    });

    it('when they are removed', async () => {
      effectButton(1, 'remove').focus();

      await userEvent.keyboard('{Enter}');
      expect(effectTypes()).toEqual(['gain', 'pan']);
      expect(document.activeElement).toBe(effectButton(1, 'remove'));

      await userEvent.keyboard('{Enter}');
      expect(effectTypes()).toEqual(['gain']);
      expect(document.activeElement).toBe(effectButton(0, 'remove'));

      await userEvent.keyboard('{Enter}');
      expect(effectTypes()).toEqual([]);
      expect(document.activeElement).toBe(find('[data-field="add-effect"]', headerOf(track)));
    });
  });
});

describe('editing with the mouse', () => {
  const RULER_HEIGHT = 30;
  const LANE_HEIGHT = 200;
  const HANDLE_Y = RULER_HEIGHT + 6;

  const timeToX = (timeMs: number) => engine.getTimeline().timeToPixels(timeMs);

  function drag(from: [timeMs: number, y: number], to: [timeMs: number, y: number]) {
    const canvas = find<HTMLCanvasElement>('#editor-container canvas');
    const { left, top } = canvas.getBoundingClientRect();
    const send = (type: string, [timeMs, y]: [number, number]) =>
      canvas.dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          buttons: type === 'mouseup' ? 0 : 1,
          clientX: left + timeToX(timeMs),
          clientY: top + y,
        }),
      );
    send('mousedown', from);
    send('mousemove', to);
    send('mouseup', to);
  }

  it('sets the fades of the track from the toolbar, which can then be dragged', async () => {
    const track = await openFile('a.wav', 4000);

    button('btn-fade-in').click();
    button('btn-fade-out').click();
    expect([track.fadeInMs, track.fadeOutMs]).toEqual([1000, 1000]);
    expect(track.effects.getAllEffects()).toEqual([]);

    drag([1000, HANDLE_Y], [2000, HANDLE_Y]);
    expect(track.fadeInMs / 2000).toBeCloseTo(1, 1);
  });

  it('fades the selection of the active track when there is one', async () => {
    const track = await openFile('a.wav', 4000);
    expect(button('btn-clear-fades').disabled).toBe(true);
    const fades = () =>
      track.rangeFades.map(({ startMs, endMs, direction }) => [startMs, endMs, direction]);

    track.setSelection(1000, 2000);
    button('btn-fade-in').click();
    track.setSelection(2500, 3000);
    button('btn-fade-out').click();
    expect(fades()).toEqual([
      [1000, 2000, 'in'],
      [2500, 3000, 'out'],
    ]);
    expect([track.fadeInMs, track.fadeOutMs]).toEqual([0, 0]);

    button('btn-clear-fades').click();
    expect(fades()).toEqual([[1000, 2000, 'in']]);
    expect(button('btn-clear-fades').disabled).toBe(true);
    track.clearSelections();
    button('btn-clear-fades').click();
    expect(fades()).toEqual([]);
  });

  it('edits what is chosen in the toolbar', async () => {
    const track = await openFile('a.wav', 4000);
    const middle = RULER_HEIGHT + LANE_HEIGHT / 2;
    const editMode = find<HTMLSelectElement>('#edit-mode');
    const counts = () => [
      track.volumeAutomationPoints.getPoints().length,
      track.panAutomationPoints.getPoints().length,
      track.getSelectedRegions().length,
    ];

    enter(editMode, 'volume');
    drag([1000, middle], [2000, middle]);
    expect(counts()).toEqual([1, 0, 0]);
    enter(editMode, 'pan');
    drag([1000, middle], [2000, middle]);
    expect(counts()).toEqual([1, 1, 0]);
    enter(editMode, 'selection');
    drag([1000, middle], [2000, middle]);
    expect(counts()).toEqual([1, 1, 1]);
  });

  it('can undo a change made on the tracks', async () => {
    const track = await openFile('a.wav', 4000);
    drag([0, HANDLE_Y], [1000, HANDLE_Y]);

    button('btn-undo').click();
    expect(track.fadeInMs).toBe(0);
    expect(button('btn-redo').disabled).toBe(false);
    drag([0, HANDLE_Y], [1000, HANDLE_Y]);
    expect(button('btn-redo').disabled).toBe(true);
  });
});

describe('volume drop', () => {
  it('lowers the volume from the playhead and then restores it', async () => {
    const track = await openFile('a.wav', 5000);
    track.setOffset(500);
    engine.seek(1500);

    button('btn-vol-drop').click();

    const levels = await exportLevels(track);
    const levelAt = (ms: number) => levels[Math.round((ms / 1000) * SAMPLE_RATE)] / LEVEL;
    const expected = [
      [1400, 1],
      [1750, 0.6],
      [2000, 0.2],
      [4000, 0.2],
      [4500, 1],
    ];
    for (const [ms, level] of expected) expect(levelAt(ms), `at ${ms} ms`).toBeCloseTo(level, 3);
  });

  it('is undone in one step', async () => {
    const track = await openFile('a.wav', 5000);
    button('btn-vol-drop').click();
    expect(track.volumeAutomationPoints.getPoints()).toHaveLength(4);

    button('btn-undo').click();

    expect(track.volumeAutomationPoints.getPoints()).toEqual([]);
  });

  it('does nothing when the playhead is outside the track', async () => {
    const track = await openFile('a.wav');
    track.setOffset(500);
    engine.seek(100);

    button('btn-vol-drop').click();

    expect(track.volumeAutomationPoints.getPoints()).toEqual([]);
    expect(status()).toBe('The playhead is outside the active track');
  });
});

describe('export', () => {
  it.each(['btn-export', 'btn-export-mix'])('uses the chosen format with %s', async (id) => {
    await openFile('a.wav');
    enter(find<HTMLSelectElement>('#export-bit-depth'), '32');
    enter(find<HTMLSelectElement>('#export-sample-rate'), '48000');
    const exported = new Promise<Blob>((resolve) =>
      engine.once('export:complete', ({ blob }) => resolve(blob)),
    );

    button(id).click();

    const header = new DataView(await (await exported).arrayBuffer());
    expect([header.getUint32(24, true), header.getUint16(34, true)]).toEqual([48000, 32]);
  });

  it('shows the progress', async () => {
    await openFile('a.wav');
    const shown: (string | null)[] = [];
    const stopListening = engine.on('export:progress', () => shown.push(status()));

    button('btn-export').click();
    await vi.waitFor(() => expect(status()).toMatch(/^Exported/));
    stopListening();

    expect(shown).toEqual(['Exporting... 100%']);
  });
});

describe('help', () => {
  const help = new DOMParser().parseFromString(helpPage, 'text/html');
  const textsOf = (elements: Iterable<Element>) =>
    [...elements].map((element) => element.textContent?.trim().replace(/\s+/g, ' ') ?? '');
  const explained = new Set(textsOf(help.querySelectorAll('b')));

  it('is opened in another tab, so the tracks are not lost', () => {
    const link = find<HTMLAnchorElement>('#help-link');
    expect(link.textContent).toBe('Help');
    expect(link.getAttribute('href')).toBe('help.html');
    expect(link.target).toBe('_blank');
  });

  it('explains all the controls of the editor', async () => {
    const track = await openFile('a.wav');
    track.setSelection(0, 200);
    const controls = [
      ...document.querySelectorAll('.header button, .header label, .toolbar button'),
      ...document.querySelectorAll('.toolbar label:has([type="checkbox"]), .track-actions button'),
      ...document.querySelectorAll('#edit-mode option'),
      ...headerOf(track).querySelectorAll('.btn, .add-effect-select option:not([value=""])'),
    ];
    const names = [...textsOf(controls), 'Export WAV'];

    expect(names.length).toBeGreaterThan(40);
    expect(names.filter((name) => !explained.has(name))).toEqual([]);
  });

  it('has links only to sections that exist', () => {
    const targets = [...help.querySelectorAll('a[href^="#"]')].map(
      (link) => link.getAttribute('href')?.slice(1) ?? '',
    );
    expect(targets.length).toBeGreaterThan(0);
    expect(targets.filter((id) => !help.getElementById(id))).toEqual([]);
  });
});
