import {
  type Effect,
  type EffectType,
  KroppAudioEngine,
  type MediaAudioSource,
  type PeakData,
  type RangeFade,
  type TimeRange,
  type Track,
  type TrackOptions,
} from '@kropp-audio/core';

import { Canvas2DRenderer, type EditMode } from '@kropp-audio/renderer-canvas';
import { LONG_SAMPLE, SAMPLE_TRACKS } from './samples';

const fileInput = document.getElementById('audio-file') as HTMLInputElement;
const longAudioInput = document.getElementById('long-audio-files') as HTMLInputElement;
const btnSample = document.getElementById('btn-sample') as HTMLButtonElement;
const btnLongSample = document.getElementById('btn-long-sample') as HTMLButtonElement;
const urlForm = document.getElementById('url-form') as HTMLFormElement;
const urlInput = document.getElementById('audio-url') as HTMLInputElement;
const fileName = document.getElementById('file-name') as HTMLSpanElement;
const container = document.getElementById('editor-container') as HTMLDivElement;
const trackList = document.getElementById('track-list') as HTMLDivElement;
const loading = document.getElementById('loading') as HTMLDivElement;
const loadingText = document.getElementById('loading-text') as HTMLSpanElement;

const btnPlay = document.getElementById('btn-play') as HTMLButtonElement;
const btnPlaySelection = document.getElementById('btn-play-selection') as HTMLButtonElement;
const loopSelection = document.getElementById('loop-selection') as HTMLInputElement;
const skipGaps = document.getElementById('skip-gaps') as HTMLInputElement;
const btnPause = document.getElementById('btn-pause') as HTMLButtonElement;
const btnStop = document.getElementById('btn-stop') as HTMLButtonElement;
const masterVolumeSlider = document.getElementById('master-volume') as HTMLInputElement;
const btnCut = document.getElementById('btn-cut') as HTMLButtonElement;
const btnTrim = document.getElementById('btn-trim') as HTMLButtonElement;
const btnSplit = document.getElementById('btn-split') as HTMLButtonElement;
const btnMarker = document.getElementById('btn-marker') as HTMLButtonElement;
const markerForm = document.getElementById('marker-form') as HTMLFormElement;
const markerNameInput = document.getElementById('marker-name') as HTMLInputElement;
const btnClearMarkers = document.getElementById('btn-clear-markers') as HTMLButtonElement;
const btnFadeIn = document.getElementById('btn-fade-in') as HTMLButtonElement;
const btnFadeOut = document.getElementById('btn-fade-out') as HTMLButtonElement;
const btnClearFades = document.getElementById('btn-clear-fades') as HTMLButtonElement;
const btnVolDrop = document.getElementById('btn-vol-drop') as HTMLButtonElement;
const editModeSelect = document.getElementById('edit-mode') as HTMLSelectElement;
const selectionForm = document.getElementById('selection-form') as HTMLFormElement;
const selectionStartInput = document.getElementById('selection-start') as HTMLInputElement;
const selectionEndInput = document.getElementById('selection-end') as HTMLInputElement;
const btnSelect = document.getElementById('btn-select') as HTMLButtonElement;
const btnUndo = document.getElementById('btn-undo') as HTMLButtonElement;
const btnRedo = document.getElementById('btn-redo') as HTMLButtonElement;
const exportBitDepth = document.getElementById('export-bit-depth') as HTMLSelectElement;
const exportSampleRate = document.getElementById('export-sample-rate') as HTMLSelectElement;
const btnExport = document.getElementById('btn-export') as HTMLButtonElement;
const btnExportMix = document.getElementById('btn-export-mix') as HTMLButtonElement;
const btnZoomIn = document.getElementById('btn-zoom-in') as HTMLButtonElement;
const btnZoomOut = document.getElementById('btn-zoom-out') as HTMLButtonElement;
const btnZoomFit = document.getElementById('btn-zoom-fit') as HTMLButtonElement;

const infoTime = document.getElementById('info-time') as HTMLSpanElement;
const infoDuration = document.getElementById('info-duration') as HTMLSpanElement;
const infoSelection = document.getElementById('info-selection') as HTMLSpanElement;
const infoStatus = document.getElementById('info-status') as HTMLSpanElement;

const TRACK_COLORS = [
  '#4a90d9',
  '#d94a90',
  '#90d94a',
  '#d9904a',
  '#4ad9d9',
  '#d94a4a',
  '#4a4ad9',
  '#d9d9d9',
];

/** Length of the fades that the buttons set when nothing is selected. */
const FADE_MS = 1000;

interface NumberControl {
  param: string;
  label: string;
  min: number;
  max: number;
  step: number;
}

interface ChoiceControl {
  param: string;
  label: string;
  /** The value of each one is its position. */
  choices: string[];
}

const FADE_CONTROLS: (NumberControl | ChoiceControl)[] = [
  { param: 'durationMs', label: 'ms', min: 0, max: 60000, step: 100 },
  { param: 'curve', label: 'Curve', choices: ['Linear', 'Exponential', 'S-curve'] },
];

const EQ_BAND = { min: -24, max: 24, step: 1 };

const EFFECT_CONTROLS: Partial<Record<EffectType, (NumberControl | ChoiceControl)[]>> = {
  gain: [{ param: 'amount', label: 'Gain', min: 0, max: 4, step: 0.1 }],
  'fade-in': FADE_CONTROLS,
  'fade-out': FADE_CONTROLS,
  normalize: [{ param: 'target', label: 'Peak', min: 0, max: 1, step: 0.05 }],
  pan: [{ param: 'amount', label: 'Pan', min: -1, max: 1, step: 0.1 }],
  eq: [
    { param: 'low', label: 'Low dB', ...EQ_BAND },
    { param: 'mid', label: 'Mid dB', ...EQ_BAND },
    { param: 'high', label: 'High dB', ...EQ_BAND },
  ],
  compressor: [
    { param: 'threshold', label: 'Threshold dB', min: -100, max: 0, step: 1 },
    { param: 'ratio', label: 'Ratio', min: 1, max: 20, step: 0.5 },
    { param: 'attack', label: 'Attack s', min: 0, max: 1, step: 0.001 },
    { param: 'release', label: 'Release s', min: 0, max: 1, step: 0.01 },
  ],
};

let engine: KroppAudioEngine | null = null;
let renderer: Canvas2DRenderer | null = null;
let activeTrackId: string | null = null;
/** The one that is being dragged in the list. */
let draggedTrackId: string | null = null;

function formatTime(ms: number): string {
  const totalMs = Math.round(ms);
  const minutes = Math.floor(totalMs / 60_000);
  const seconds = Math.floor((totalMs % 60_000) / 1000);
  const milliseconds = totalMs % 1000;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(milliseconds).padStart(3, '0')}`;
}

/** Reads milliseconds or MM:SS.mmm. Returns null if it is something else. */
function parseTime(text: string): number | null {
  const value = text.trim();
  if (/^\d+(\.\d+)?$/.test(value)) return Number(value);
  const match = /^(\d+):([0-5]?\d)(?:\.(\d{1,3}))?$/.exec(value);
  if (!match) return null;
  const [, minutes, seconds, fraction = ''] = match;
  return Number(minutes) * 60_000 + Number(seconds) * 1000 + Number(fraction.padEnd(3, '0'));
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function getActiveTrack(): Track | undefined {
  return activeTrackId ? engine?.getTrack(activeTrackId) : undefined;
}

/** Long audio is not decoded, and some operations are not available for it. */
function isLongAudio(track: Track): boolean {
  return track.getClip()?.media != null;
}

function getMarkers(track: Track) {
  return track.regions.getAllRegions().filter((region) => region.type === 'marker');
}

/** Enables each button only when there is something for it to act on. */
function updateToolbar() {
  const tracks = engine?.getAllTracks() ?? [];
  for (const button of [
    btnPlay,
    btnPause,
    btnStop,
    btnExportMix,
    btnZoomIn,
    btnZoomOut,
    btnZoomFit,
  ]) {
    button.disabled = tracks.length === 0;
  }

  const activeTrack = getActiveTrack();
  for (const control of [
    btnSplit,
    btnMarker,
    btnFadeIn,
    btnFadeOut,
    btnVolDrop,
    btnExport,
    btnSelect,
    selectionStartInput,
    selectionEndInput,
  ]) {
    control.disabled = !activeTrack;
  }
  // Long audio is always the only track.
  if (tracks.some(isLongAudio)) {
    for (const button of [btnSplit, btnVolDrop, btnExport, btnExportMix]) button.disabled = true;
  }
  btnClearFades.disabled = !activeTrack?.rangeFades.some((fade) =>
    isFadeCleared(activeTrack, fade),
  );
  btnClearMarkers.disabled = !activeTrack || getMarkers(activeTrack).length === 0;

  const hasActiveSelection = (activeTrack?.getSelectedRegions().length ?? 0) > 0;
  btnPlaySelection.disabled = !hasActiveSelection;
  btnTrim.disabled = !hasActiveSelection;
  btnExport.textContent = hasActiveSelection ? 'Export Selection' : 'Export WAV';
  btnCut.disabled = !tracks.some((track) => track.getSelectedRegions().length > 0);

  updateUndoButtons();
}

/** The automation is not available for long audio. */
function updateEditModes() {
  const isLong = engine?.getAllTracks().some(isLongAudio) ?? false;
  for (const option of editModeSelect.options) {
    option.disabled = isLong && option.value !== 'selection';
  }
  if (isLong) setEditMode('selection');
}

function setEditMode(mode: EditMode) {
  editModeSelect.value = mode;
  if (renderer) renderer.editMode = mode;
}

function updateUndoButtons() {
  if (!engine) return;
  btnUndo.disabled = !engine.canUndo();
  btnRedo.disabled = !engine.canRedo();
}

function updateInfoBar() {
  if (!engine) return;

  const tracks = engine.getAllTracks();
  if (tracks.length > 0) {
    infoDuration.textContent = `Duration: ${formatTime(engine.getTimeline().durationMs)}`;
  } else {
    infoDuration.textContent = 'Duration: --:--';
  }

  const activeTrack = getActiveTrack();
  const offsetMs = activeTrack?.getClip()?.getOffsetMs() ?? 0;
  const regions = activeTrack?.getSelectedRegions() ?? [];
  const ranges = regions.map(
    (r) => `${formatTime(offsetMs + r.startMs)} - ${formatTime(offsetMs + r.endMs)}`,
  );
  infoSelection.textContent = `Selection: ${ranges.join(', ') || 'none'}`;
  const range = activeTrack && getSelectedRange(activeTrack);
  selectionStartInput.value = range ? formatTime(range.startMs) : '';
  selectionEndInput.value = range ? formatTime(range.endMs) : '';

  updateToolbar();
}

/** From the start of the first selected region to the end of the last one, in timeline time. */
function getSelectedRange(track: Track): TimeRange | null {
  const regions = track.getSelectedRegions();
  if (regions.length === 0) return null;
  const offsetMs = track.getClip()?.getOffsetMs() ?? 0;
  return {
    startMs: offsetMs + Math.min(...regions.map((r) => r.startMs)),
    endMs: offsetMs + Math.max(...regions.map((r) => r.endMs)),
  };
}

/** Limits what has been typed to the range of the field. Returns null if it is not a number. */
function readNumber(input: HTMLInputElement): number | null {
  const value = input.valueAsNumber;
  if (Number.isNaN(value)) return null;
  const min = input.min === '' ? -Infinity : Number(input.min);
  const max = input.max === '' ? Infinity : Number(input.max);
  return Math.max(min, Math.min(max, value));
}

function createEffectControl(
  track: Track,
  effect: Effect,
  control: NumberControl | ChoiceControl,
): HTMLLabelElement {
  const { param, label } = control;
  const row = document.createElement('label');
  row.className = 'eff-param';
  row.append(label);

  if ('choices' in control) {
    const select = document.createElement('select');
    select.append(...control.choices.map((name, value) => new Option(name, String(value))));
    select.value = String(effect.params[param]);
    select.addEventListener('change', () => {
      track.effects.updateEffectParams(effect.id, { [param]: Number(select.value) });
    });
    select.dataset.param = param;
    select.className = 'field';
    row.append(select);
    return row;
  }

  const input = document.createElement('input');
  input.type = 'number';
  input.min = String(control.min);
  input.max = String(control.max);
  input.step = String(control.step);
  input.value = String(effect.params[param]);
  input.dataset.param = param;
  input.className = 'field';
  input.addEventListener('change', () => {
    const value = readNumber(input);
    if (value !== null) track.effects.updateEffectParams(effect.id, { [param]: value });
    input.value = String(effect.params[param]);
  });
  row.append(input);
  return row;
}

type EffectAction = 'move' | 'bypass' | 'remove';

/** For a change that creates `button` again. If it has the focus, `focusAgain` chooses the next one. */
function changeKeepingFocus(button: Element, change: () => void, focusAgain: () => void) {
  const isFocused = document.activeElement === button;
  change();
  if (isFocused) focusAgain();
}

/**
 * Focuses a button of an effect, or of the last one if there are fewer. The first effect cannot be
 * moved, so its bypass is focused instead. Without effects, the list that adds them is focused.
 */
function focusEffectButton(container: HTMLDivElement, index: number, action: EffectAction) {
  const item = container.children[index] ?? container.lastElementChild;
  const target =
    item?.querySelector<HTMLElement>(`.eff-${action}:enabled`) ??
    item?.querySelector<HTMLElement>('.eff-bypass') ??
    container.parentElement?.querySelector<HTMLElement>('.add-effect-select');
  target?.focus();
}

function renderEffectsList(container: HTMLDivElement, track: Track) {
  container.innerHTML = '';
  const effects = track.effects.getAllEffects();
  const countSpan = container.parentElement?.querySelector('.effects-header span');
  if (countSpan) countSpan.textContent = `Effects (${effects.length})`;

  effects.forEach((eff, index) => {
    const el = document.createElement('div');
    el.className = 'effect-item';
    el.innerHTML = `
      <span class="eff-name">${eff.type}</span>
      <div class="eff-actions">
        <button class="btn-move eff-move" title="Apply before the previous effect" ${index === 0 ? 'disabled' : ''}>\u2191</button>
        <button class="btn btn-small eff-bypass ${eff.bypassed ? 'active' : ''}" title="Bypass">B</button>
        <button class="btn-remove-track eff-remove" title="Remove">\u00d7</button>
      </div>
    `;

    const onClick = (action: EffectAction, change: () => void, indexAfter = index) => {
      const button = el.querySelector(`.eff-${action}`);
      button?.addEventListener('click', (e) => {
        e.stopPropagation();
        changeKeepingFocus(button, change, () => focusEffectButton(container, indexAfter, action));
      });
    };

    onClick('bypass', () => track.effects.setBypassed(eff.id, !eff.bypassed));
    onClick('remove', () => track.removeEffect(eff.id));
    onClick(
      'move',
      () => {
        track.effects.moveEffect(eff.id, index - 1);
        renderEffectsList(container, track);
      },
      index - 1,
    );

    for (const control of EFFECT_CONTROLS[eff.type] ?? []) {
      el.append(createEffectControl(track, eff, control));
    }

    container.appendChild(el);
  });
}

function updateEffectsList(trackId: string) {
  const track = engine?.getTrack(trackId);
  const list = trackList.querySelector<HTMLDivElement>(
    `[data-track-id="${trackId}"] .effects-list`,
  );
  if (track && list) renderEffectsList(list, track);
}

const getTrackIds = () => engine?.getAllTracks().map((track) => track.id) ?? [];

function moveTrack(trackId: string, toIndex: number) {
  const ids = getTrackIds();
  if (toIndex < 0 || toIndex >= ids.length) return;
  ids.splice(toIndex, 0, ...ids.splice(ids.indexOf(trackId), 1));
  engine?.reorderTracks(ids);
}

/** Moving a track creates its buttons again. At an end of the list, only the other one is useful. */
function focusMoveButton(trackId: string, action: 'move-up' | 'move-down') {
  const index = getTrackIds().indexOf(trackId);
  let useful = action;
  if (index === 0) useful = 'move-down';
  if (index === getTrackIds().length - 1) useful = 'move-up';
  trackList
    .querySelector<HTMLButtonElement>(`[data-track-id="${trackId}"] [data-action="${useful}"]`)
    ?.focus();
}

/** The place in the list of the dragged track if it is dropped at that height of the page. */
function getDropIndex(trackId: string, clientY: number): number {
  const isAbove = (header: Element) => {
    const { top, height } = header.getBoundingClientRect();
    return top + height / 2 < clientY;
  };
  const headersAbove = [...trackList.children].filter(isAbove).length;
  return headersAbove > getTrackIds().indexOf(trackId) ? headersAbove - 1 : headersAbove;
}

/** Marks the edge where the dragged track will land. No edge is marked if it stays in its place. */
function showDropIndex(fromIndex: number, toIndex: number) {
  [...trackList.children].forEach((header, index) => {
    header.classList.toggle('drop-before', index === toIndex && toIndex < fromIndex);
    header.classList.toggle('drop-after', index === toIndex && toIndex > fromIndex);
  });
}

function hideDropIndex() {
  for (const header of trackList.children) header.classList.remove('drop-before', 'drop-after');
}

function createTrackHeader(trackId: string, track: Track): HTMLDivElement {
  const header = document.createElement('div');
  header.className = 'track-header';
  header.dataset.trackId = trackId;
  if (track.color) header.style.borderLeftColor = track.color;

  const engineTrack = engine?.getTrack(trackId);
  const effectsCount = engineTrack ? engineTrack.effects.getAllEffects().length : 0;

  header.innerHTML = `
    <div class="track-name">
      <span class="track-grip" draggable="true" title="Drag to reorder">\u283f</span>
      <input type="text" data-field="name" />
      <button class="btn-remove-track" data-action="remove" title="Remove">\u00d7</button>
    </div>
    <div class="track-controls">
      <button class="btn btn-small btn-mute" data-action="mute">M</button>
      <button class="btn btn-small btn-solo" data-action="solo">S</button>
      <button class="btn-move" data-action="move-up" title="Move up">\u2191</button>
      <button class="btn-move" data-action="move-down" title="Move down">\u2193</button>
      <label class="track-offset" title="Where the track starts, in seconds">
        Start <input type="number" class="field" min="0" step="0.1" data-field="offset" />
      </label>
    </div>
    <div class="track-sliders">
      <div class="slider-row">
        <span>Vol</span>
        <input type="range" class="volume-slider" min="0" max="200" value="${Math.round(track.volume * 100)}" data-field="volume" />
        <span class="volume-label">${Math.round(track.volume * 100)}%</span>
      </div>
      <div class="slider-row">
        <span>Pan</span>
        <input type="range" class="pan-slider" min="-100" max="100" value="${Math.round((track.pan || 0) * 100)}" data-field="pan" />
        <span class="pan-label">${Math.round((track.pan || 0) * 100)}%</span>
      </div>
    </div>
    <div class="track-effects">
      <div class="effects-header">
        <span>Effects (${effectsCount})</span>
        <select class="add-effect-select" data-field="add-effect">
          <option value="">+ Add...</option>
          <option value="gain">Gain</option>
          <option value="fade-in">Fade In</option>
          <option value="fade-out">Fade Out</option>
          <option value="normalize">Normalize</option>
          <option value="pan">Pan</option>
          <option value="eq">EQ</option>
          <option value="compressor">Compressor</option>
        </select>
      </div>
      <div class="effects-list"></div>
    </div>
  `;

  const nameInput = header.querySelector('[data-field="name"]') as HTMLInputElement;
  nameInput.value = track.name;
  nameInput.addEventListener('change', () => {
    const name = nameInput.value.trim();
    if (name) track.name = name;
    nameInput.value = track.name;
  });

  const grip = header.querySelector('.track-grip') as HTMLSpanElement;
  grip.addEventListener('dragstart', (e) => {
    draggedTrackId = trackId;
    header.classList.add('dragging');
    // Without text, so it cannot be dropped in the text fields.
    e.dataTransfer?.setData('application/x-kropp-track', trackId);
    e.dataTransfer?.setDragImage(header, 0, 0);
  });
  grip.addEventListener('dragend', () => {
    draggedTrackId = null;
    header.classList.remove('dragging');
    hideDropIndex();
  });

  const offsetInput = header.querySelector('[data-field="offset"]') as HTMLInputElement;
  const showOffset = () => {
    offsetInput.value = String((track.getClip()?.getOffsetMs() ?? 0) / 1000);
  };
  showOffset();
  offsetInput.addEventListener('change', () => {
    const seconds = readNumber(offsetInput);
    if (seconds !== null) track.setOffset(seconds * 1000);
    showOffset();
    keepAudioInView();
    updateInfoBar();
  });

  for (const action of ['move-up', 'move-down'] as const) {
    const button = header.querySelector(`[data-action="${action}"]`);
    button?.addEventListener('click', () => {
      const toIndex = getTrackIds().indexOf(trackId) + (action === 'move-up' ? -1 : 1);
      changeKeepingFocus(
        button,
        () => moveTrack(trackId, toIndex),
        () => focusMoveButton(trackId, action),
      );
    });
  }

  header.querySelector('[data-action="remove"]')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (engine && confirm('Remove this track?')) {
      engine.removeTrack(trackId);
    }
  });

  const muteBtn = header.querySelector('[data-action="mute"]') as HTMLButtonElement;
  if (track.muted) muteBtn.classList.add('active');
  muteBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const t = engine?.getTrack(trackId);
    if (!t) return;
    t.muted = !t.muted;
    muteBtn.classList.toggle('active', t.muted);
  });

  const soloBtn = header.querySelector('[data-action="solo"]') as HTMLButtonElement;
  if (track.solo) soloBtn.classList.add('active');
  soloBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const t = engine?.getTrack(trackId);
    if (!t) return;
    t.solo = !t.solo;
    soloBtn.classList.toggle('active', t.solo);
  });

  const volumeSlider = header.querySelector('[data-field="volume"]') as HTMLInputElement;
  const volumeLabel = header.querySelector('.volume-label') as HTMLSpanElement;
  volumeSlider.addEventListener('input', () => {
    const t = engine?.getTrack(trackId);
    if (!t) return;
    t.volume = parseInt(volumeSlider.value, 10) / 100;
    volumeLabel.textContent = `${volumeSlider.value}%`;
  });

  const panSlider = header.querySelector('[data-field="pan"]') as HTMLInputElement;
  const panLabel = header.querySelector('.pan-label') as HTMLSpanElement;
  panSlider.addEventListener('input', () => {
    const t = engine?.getTrack(trackId);
    if (!t) return;
    t.pan = parseInt(panSlider.value, 10) / 100;
    panLabel.textContent = `${panSlider.value}%`;
  });

  const effectSelect = header.querySelector('[data-field="add-effect"]') as HTMLSelectElement;
  if (isLongAudio(track)) {
    for (const control of [offsetInput, panSlider, effectSelect]) {
      control.disabled = true;
      control.title = 'Not available for long audio';
    }
  }
  effectSelect.addEventListener('change', () => {
    const t = engine?.getTrack(trackId);
    if (!t || !effectSelect.value) return;
    t.addEffect(effectSelect.value as EffectType);
    effectSelect.value = '';
  });

  if (engineTrack) {
    renderEffectsList(header.querySelector('.effects-list') as HTMLDivElement, engineTrack);
  }

  header.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'BUTTON' || target.tagName === 'SELECT')
      return;
    setActiveTrack(trackId);
  });

  return header;
}

function setActiveTrack(trackId: string) {
  activeTrackId = trackId;
  document.querySelectorAll('.track-header').forEach((el) => {
    el.classList.remove('active');
  });
  const header = document.querySelector(`[data-track-id="${trackId}"]`);
  if (header) header.classList.add('active');
  updateInfoBar();
}

function updateTrackHeaders() {
  if (!engine) return;

  const headers = engine
    .getAllTracks()
    .map(
      (track) =>
        trackList.querySelector(`[data-track-id="${track.id}"]`) ??
        createTrackHeader(track.id, track),
    );
  trackList.replaceChildren(...headers);
  updateEditModes();
}

/** Shows the current values of the tracks when they have not been changed from their headers. */
function recreateTrackHeaders() {
  trackList.replaceChildren();
  updateTrackHeaders();
  if (activeTrackId) setActiveTrack(activeTrackId);
}

function fitTimeline() {
  if (!engine || !renderer) return;
  engine.getTimeline().zoomToFit(renderer.getCanvas().clientWidth);
  engine.getTimeline().scrollMs = 0;
}

/** Scrolls back when an edit has left the view past the end of the audio. */
function keepAudioInView() {
  if (!engine || !renderer) return;
  const timeline = engine.getTimeline();
  const visibleMs = timeline.pixelsToTime(renderer.getCanvas().clientWidth);
  timeline.scrollMs = Math.min(timeline.scrollMs, timeline.durationMs - visibleMs);
}

function handleResize() {
  if (!renderer) return;
  const rect = container.getBoundingClientRect();
  renderer.resize(rect.width, rect.height);
}

function initEngine() {
  engine = new KroppAudioEngine();
  engine.masterVolume = masterVolumeSlider.valueAsNumber / 100;

  renderer = new Canvas2DRenderer(engine, container, {
    waveColor: '#4a90d9',
    selectionColor: 'rgba(255, 180, 0, 0.3)',
    playheadColor: '#ff4444',
    backgroundColor: '#0d0d1a',
    trackHeight: 200,
    timeRulerHeight: 30,
    headerWidth: 0,
    minZoom: 0.01,
    editMode: editModeSelect.value as EditMode,
    onVerticalScroll: (scrollTop) => {
      trackList.scrollTop = scrollTop;
    },
  });

  engine.on('decode:progress', ({ percent }) => {
    loadingText.textContent = `Decoding audio... ${percent}%`;
  });

  engine.on('decode:complete', ({ trackId, duration }) => {
    const durationMs = duration * 1000;

    fitTimeline();
    updateTrackHeaders();
    setActiveTrack(trackId);
    updateInfoBar();
    handleResize();
    infoStatus.textContent = `Loaded (${formatTime(durationMs)})`;
  });

  engine.on('decode:error', ({ error }) => {
    infoStatus.textContent = `Error: ${error.message}`;
    loading.hidden = true;
  });

  engine.on('selection:changed', () => {
    updateInfoBar();
  });

  engine.on('selections:changed', () => {
    updateInfoBar();
  });

  engine.on('selections:cleared', () => {
    updateInfoBar();
  });

  engine.on('playback:time', ({ timeMs }) => {
    infoTime.textContent = formatTime(timeMs);
  });

  engine.on('playback:started', () => {
    infoStatus.textContent = 'Playing...';
  });

  engine.on('playback:paused', () => {
    infoStatus.textContent = 'Paused';
  });

  engine.on('playback:stopped', () => {
    infoTime.textContent = '00:00.000';
    infoStatus.textContent = 'Stopped';
  });

  engine.on('playback:ended', () => {
    infoStatus.textContent = 'Finished';
  });

  engine.on('playback:error', ({ error }) => {
    infoStatus.textContent = `Playback error: ${error.message}`;
  });

  engine.on('edit:cut', () => {
    infoStatus.textContent = 'Cut applied';
    keepAudioInView();
    updateInfoBar();
  });

  engine.on('edit:trim', () => {
    infoStatus.textContent = 'Trim applied';
    keepAudioInView();
    updateInfoBar();
  });

  engine.on('edit:split', () => {
    infoStatus.textContent = 'Track split successfully';
    keepAudioInView();
    updateInfoBar();
  });

  engine.on('edit:undo', () => {
    infoStatus.textContent = 'Undo';
    recreateTrackHeaders();
    keepAudioInView();
    updateInfoBar();
  });

  engine.on('edit:redo', () => {
    infoStatus.textContent = 'Redo';
    recreateTrackHeaders();
    keepAudioInView();
    updateInfoBar();
  });

  engine.on('effect:added', ({ trackId }) => updateEffectsList(trackId));
  engine.on('effect:removed', ({ trackId }) => updateEffectsList(trackId));
  engine.on('effect:bypassed', ({ trackId }) => updateEffectsList(trackId));

  engine.on('export:progress', ({ percent }) => {
    infoStatus.textContent = `Exporting... ${percent}%`;
  });

  engine.on('export:complete', ({ blob }) => {
    downloadBlob(blob, 'kropp-audio-export.wav');
    infoStatus.textContent = 'Export complete!';
  });

  engine.on('export:error', ({ error }) => {
    infoStatus.textContent = `Export error: ${error.message}`;
  });

  engine.on('track:added', () => updateTrackHeaders());
  engine.on('track:removed', ({ track }) => {
    if (activeTrackId === track.id) activeTrackId = null;
    updateTrackHeaders();
    updateInfoBar();
  });
  engine.on('track:count-high', ({ count, recommendedMax }) => {
    infoStatus.textContent = `${count} tracks: with more than ${recommendedMax}, playback can be slow`;
  });
  engine.on('track:reordered', () => updateTrackHeaders());
  engine.on('track:changed', updateToolbar);
  (window as Window & { kroppEngine?: KroppAudioEngine }).kroppEngine = engine;
}

/** Shows the progress of loading a track, and makes it the active one. */
async function loadTrack(name: string, load: (options: TrackOptions) => Promise<Track>) {
  if (!engine) return;

  loadingText.textContent = 'Loading audio...';
  loading.hidden = false;
  infoStatus.textContent = 'Loading...';

  try {
    const color = TRACK_COLORS[engine.getAllTracks().length % TRACK_COLORS.length];
    const track = await load({ name, color });
    fileName.textContent = name;
    updateTrackHeaders();
    setActiveTrack(track.id);
  } catch (err) {
    infoStatus.textContent = `Error: ${(err as Error).message}`;
  } finally {
    loading.hidden = true;
  }
}

fileInput.addEventListener('change', async (e) => {
  // The file picker does not guarantee any order.
  const files = [...((e.target as HTMLInputElement).files ?? [])].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true }),
  );
  const [firstFile] = files;
  const editor = engine;
  if (!firstFile || !editor) return;

  const name = files.length > 1 ? `${firstFile.name} + ${files.length - 1} more` : firstFile.name;
  await loadTrack(name, (options) => editor.addTrackFromFiles(files, options));
  fileInput.value = '';
});

function readPeaks(json: string, name: string): PeakData {
  const data = JSON.parse(json);
  if (!Array.isArray(data.peaks)) throw new Error(`There are no peaks in ${name}`);
  return { ...data, peaks: data.peaks.map((channel: number[]) => Float32Array.from(channel)) };
}

async function addLongTrack(
  editor: KroppAudioEngine,
  source: MediaAudioSource,
  options: TrackOptions,
): Promise<Track> {
  const track = await editor.addTrackFromMedia(source, options);
  fitTimeline();
  infoStatus.textContent = `Loaded (${formatTime(track.durationMs)})`;
  return track;
}

longAudioInput.addEventListener('change', async () => {
  const files = [...(longAudioInput.files ?? [])];
  longAudioInput.value = '';
  const peaksFile = files.find(({ name }) => name.endsWith('.json'));
  const audioFile = files.find((file) => file !== peaksFile);
  const editor = engine;
  if (!editor) return;
  if (!peaksFile || !audioFile) {
    infoStatus.textContent =
      'Choose the audio and its peaks file together. "bun run peaks <audio>" creates the peaks';
    return;
  }

  await loadTrack(audioFile.name, async (options) => {
    const peaks = readPeaks(await peaksFile.text(), peaksFile.name);
    const url = URL.createObjectURL(audioFile);
    try {
      return await addLongTrack(editor, { url, peaks }, options);
    } catch (error) {
      URL.revokeObjectURL(url);
      throw error;
    }
  });
});

/** Opens a sample in place of the current tracks, if the user agrees to replace them. */
async function openSample(open: (editor: KroppAudioEngine) => Promise<void>) {
  const editor = engine;
  if (!editor) return;
  const tracks = editor.getAllTracks();
  if (tracks.length > 0 && !confirm('Replace the current tracks?')) return;

  btnSample.disabled = true;
  btnLongSample.disabled = true;
  try {
    editor.stop();
    for (const track of tracks) editor.removeTrack(track.id);
    await open(editor);
  } finally {
    btnSample.disabled = false;
    btnLongSample.disabled = false;
  }
}

async function fetchSamplePeaks(): Promise<PeakData> {
  const response = await fetch(LONG_SAMPLE.peaksUrl);
  // The development server answers with the page when a file does not exist.
  if (!response.ok || !response.headers.get('content-type')?.includes('json')) {
    throw new Error('The long sample is missing. "bun run samples" downloads it');
  }
  return readPeaks(await response.text(), LONG_SAMPLE.name);
}

btnSample.addEventListener('click', () =>
  openSample(async (editor) => {
    for (const { name, url, offsetMs, volume } of SAMPLE_TRACKS) {
      await loadTrack(name, async (options) => {
        const track = await editor.addTrackFromUrl(url, { ...options, volume });
        track.setOffset(offsetMs);
        return track;
      });
    }
    const [voice, ...others] = editor.getAllTracks();
    // The error of the one that has failed is already on screen.
    if (others.length + 1 < SAMPLE_TRACKS.length) return;
    fileName.textContent = 'Sample';
    fitTimeline();
    setActiveTrack(voice.id);
    recreateTrackHeaders();
    infoStatus.textContent = 'Drag over the mistake at the start of the voice, and press Cut';
  }),
);

btnLongSample.addEventListener('click', () =>
  openSample((editor) =>
    loadTrack(LONG_SAMPLE.name, async (options) =>
      addLongTrack(editor, { url: LONG_SAMPLE.audioUrl, peaks: await fetchSamplePeaks() }, options),
    ),
  ),
);

urlForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const url = urlInput.value.trim();
  const editor = engine;
  if (!url || !editor) return;

  const [path] = url.split(/[?#]/);
  const name = path.split('/').at(-1) || url;
  await loadTrack(name, (options) => editor.addTrackFromUrl(url, options));
});

btnPlay.addEventListener('click', () => engine?.play());
btnPlaySelection.addEventListener('click', (e) => {
  const trackId = getActiveTrack()?.id;
  if (!trackId) return;
  engine?.playSelection({
    trackId,
    loop: loopSelection.checked || e.shiftKey,
    skipGaps: skipGaps.checked,
  });
});
btnPause.addEventListener('click', () => engine?.pause());
btnStop.addEventListener('click', () => engine?.stop());
masterVolumeSlider.addEventListener('input', () => {
  if (engine) engine.masterVolume = masterVolumeSlider.valueAsNumber / 100;
});

btnCut.addEventListener('click', () => engine?.cutSelections());

btnTrim.addEventListener('click', () => {
  if (!engine || !activeTrackId) return;
  const track = engine.getTrack(activeTrackId);
  if (track && track.getSelectedRegions().length > 0) {
    track.trim();
  }
});

btnSplit.addEventListener('click', () => {
  if (!engine || !activeTrackId) return;
  try {
    engine.splitAtPlayhead(activeTrackId);
  } catch (err) {
    infoStatus.textContent = `Split error: ${(err as Error).message}`;
  }
});

/** Where the playhead is in the clip of a track. Warns and returns null if it is outside. */
function getPlayheadInClip(track: Track): number | null {
  const playheadMs = engine?.getTimeline().playheadMs ?? 0;
  const timeMs = playheadMs - (track.getClip()?.getOffsetMs() ?? 0);
  if (timeMs >= 0 && timeMs <= track.durationMs) return timeMs;
  infoStatus.textContent = 'The playhead is outside the active track';
  return null;
}

markerForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const track = getActiveTrack();
  if (!track) return;
  const timeMs = getPlayheadInClip(track);
  if (timeMs === null) return;
  const label = markerNameInput.value.trim() || String(getMarkers(track).length + 1);
  track.regions.createRegion(timeMs, timeMs, 'marker', label);
  markerNameInput.value = '';
  infoStatus.textContent = `Marker ${label} added`;
  updateToolbar();
});

btnClearMarkers.addEventListener('click', () => {
  const track = getActiveTrack();
  if (!track) return;
  track.regions.removeRegions(getMarkers(track).map(({ id }) => id));
  infoStatus.textContent = 'Markers removed';
  updateToolbar();
});

/** Selects a range of the timeline in a track. Returns why it cannot, or null if it is done. */
function selectRange(track: Track, startText: string, endText: string): string | null {
  const startMs = parseTime(startText);
  const endMs = parseTime(endText);
  if (startMs === null || endMs === null) {
    return 'Type the start and the end in ms or as MM:SS.mmm';
  }
  if (endMs <= startMs) return 'The end of the selection must be after its start';

  const offsetMs = track.getClip()?.getOffsetMs() ?? 0;
  const trackEndMs = offsetMs + track.durationMs;
  // The times that the page shows are rounded, and they have to be accepted.
  if (startMs < Math.round(offsetMs) || endMs > Math.round(trackEndMs)) {
    return `The track goes from ${formatTime(offsetMs)} to ${formatTime(trackEndMs)}`;
  }
  track.setSelection(Math.max(0, startMs - offsetMs), Math.min(endMs - offsetMs, track.durationMs));
  return null;
}

selectionForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const track = getActiveTrack();
  if (!track) return;
  const problem = selectRange(track, selectionStartInput.value, selectionEndInput.value);
  infoStatus.textContent = problem ?? 'Selection changed';
});

btnFadeIn.addEventListener('click', () => {
  const track = getActiveTrack();
  if (track?.getSelectedRegions().length) track.fadeSelections('in');
  else track?.setFadeIn(FADE_MS);
});

btnFadeOut.addEventListener('click', () => {
  const track = getActiveTrack();
  if (track?.getSelectedRegions().length) track.fadeSelections('out');
  else track?.setFadeOut(FADE_MS);
});

/** The button removes the fades of ranges that touch the selection, or all of them without one. */
function isFadeCleared(track: Track, fade: RangeFade): boolean {
  const selected = track.getSelectedRegions();
  if (selected.length === 0) return true;
  return selected.some(({ startMs, endMs }) => fade.startMs < endMs && fade.endMs > startMs);
}

btnClearFades.addEventListener('click', () => {
  const track = getActiveTrack();
  track?.setRangeFades(track.rangeFades.filter((fade) => !isFadeCleared(track, fade)));
});

editModeSelect.addEventListener('change', () => {
  setEditMode(editModeSelect.value as EditMode);
});

btnVolDrop.addEventListener('click', () => {
  const track = getActiveTrack();
  if (!track) return;
  const timeMs = getPlayheadInClip(track);
  if (timeMs === null) return;
  track.volumeAutomationPoints.addPoints([
    { timeMs, value: 1 },
    { timeMs: timeMs + 500, value: 0.2 },
    { timeMs: timeMs + 2500, value: 0.2 },
    { timeMs: timeMs + 3000, value: 1 },
  ]);
  infoStatus.textContent = 'Volume drop added';
});

btnUndo.addEventListener('click', () => {
  engine?.undo();
  updateUndoButtons();
});

btnRedo.addEventListener('click', () => {
  engine?.redo();
  updateUndoButtons();
});

function getExportFormat() {
  return {
    bitDepth: Number(exportBitDepth.value) as 16 | 24 | 32,
    sampleRate: Number(exportSampleRate.value),
  };
}

btnExport.addEventListener('click', async () => {
  if (!engine || !activeTrackId) return;

  const trackId = activeTrackId;
  const track = engine.getTrack(trackId);
  const region = track && getSelectedRange(track);
  const format = getExportFormat();

  infoStatus.textContent = 'Exporting...';
  try {
    if (region) {
      await engine.exportWAV({ ...format, trackId, region });
      infoStatus.textContent = `Exported ${format.bitDepth}-bit selection!`;
    } else {
      await engine.exportWAV({ ...format, trackId });
      infoStatus.textContent = `Exported ${format.bitDepth}-bit WAV!`;
    }
  } catch (err) {
    infoStatus.textContent = `Export error: ${(err as Error).message}`;
  }
});

document.getElementById('btn-add-track')?.addEventListener('click', () => fileInput.click());

btnExportMix.addEventListener('click', async () => {
  if (!engine) return;
  infoStatus.textContent = 'Exporting mixdown...';
  try {
    await engine.exportWAV({ ...getExportFormat(), mixdown: true });
    infoStatus.textContent = 'Exported mixdown!';
  } catch (err) {
    infoStatus.textContent = `Export error: ${(err as Error).message}`;
  }
});

function setupCanvasInteraction() {
  const canvasEl = renderer?.getCanvas();
  if (!canvasEl) return;

  canvasEl.addEventListener('mousedown', (e: MouseEvent) => {
    const track = renderer?.getTrackFromY(e.clientY - canvasEl.getBoundingClientRect().top);
    if (track) setActiveTrack(track.id);
  });

  const showDropPlace = (e: DragEvent) => {
    if (!draggedTrackId) return;
    e.preventDefault();
    const fromIndex = getTrackIds().indexOf(draggedTrackId);
    showDropIndex(fromIndex, getDropIndex(draggedTrackId, e.clientY));
  };
  trackList.addEventListener('dragenter', showDropPlace);
  trackList.addEventListener('dragover', showDropPlace);
  trackList.addEventListener('dragleave', ({ clientX, clientY }) => {
    // It is also received when the pointer goes from one header to another.
    const { left, right, top, bottom } = trackList.getBoundingClientRect();
    const isInside = clientX > left && clientX < right && clientY > top && clientY < bottom;
    if (!isInside) hideDropIndex();
  });
  trackList.addEventListener('drop', (e) => {
    if (!draggedTrackId) return;
    e.preventDefault();
    moveTrack(draggedTrackId, getDropIndex(draggedTrackId, e.clientY));
  });

  trackList.addEventListener('scroll', () => {
    if (renderer) renderer.scrollTop = trackList.scrollTop;
  });

  btnZoomIn.addEventListener('click', () => {
    if (!engine) return;
    engine.getTimeline().zoom *= 1.5;
  });

  btnZoomOut.addEventListener('click', () => {
    if (!engine) return;
    engine.getTimeline().zoom /= 1.5;
  });

  btnZoomFit.addEventListener('click', fitTimeline);
}

window.addEventListener('resize', handleResize);

initEngine();
handleResize();
setupCanvasInteraction();
infoStatus.textContent = 'Ready \u2014 Open an audio file to begin';
