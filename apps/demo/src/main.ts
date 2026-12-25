import { type EffectType, KroppAudioEngine, type Track } from '@kropp-audio/core';

import { Canvas2DRenderer } from '@kropp-audio/renderer-canvas';

const fileInput = document.getElementById('audio-file') as HTMLInputElement;
const fileName = document.getElementById('file-name') as HTMLSpanElement;
const container = document.getElementById('editor-container') as HTMLDivElement;
const loading = document.getElementById('loading') as HTMLDivElement;

const btnPlay = document.getElementById('btn-play') as HTMLButtonElement;
const btnPlaySelection = document.getElementById('btn-play-selection') as HTMLButtonElement;
const btnPause = document.getElementById('btn-pause') as HTMLButtonElement;
const btnStop = document.getElementById('btn-stop') as HTMLButtonElement;
const btnCut = document.getElementById('btn-cut') as HTMLButtonElement;
const btnTrim = document.getElementById('btn-trim') as HTMLButtonElement;
const btnSplit = document.getElementById('btn-split') as HTMLButtonElement;
const btnFadeIn = document.getElementById('btn-fade-in') as HTMLButtonElement;
const btnFadeOut = document.getElementById('btn-fade-out') as HTMLButtonElement;
const btnVolDrop = document.getElementById('btn-vol-drop') as HTMLButtonElement;
const btnUndo = document.getElementById('btn-undo') as HTMLButtonElement;
const btnRedo = document.getElementById('btn-redo') as HTMLButtonElement;
const btnExport = document.getElementById('btn-export') as HTMLButtonElement;
const btnExportMix = document.getElementById('btn-export-mix') as HTMLButtonElement;

const infoTime = document.getElementById('info-time') as HTMLSpanElement;
const infoDuration = document.getElementById('info-duration') as HTMLSpanElement;
const infoSelection = document.getElementById('info-selection') as HTMLSpanElement;
const infoStatus = document.getElementById('info-status') as HTMLSpanElement;

let engine: KroppAudioEngine | null = null;
let renderer: Canvas2DRenderer | null = null;
let activeTrackId: string | null = null;
let isPlaying = false;

function formatTime(ms: number): string {
  const totalSeconds = ms / 1000;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.floor(totalSeconds % 60);
  const milliseconds = Math.floor(ms % 1000);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(milliseconds).padStart(3, '0')}`;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function enableToolbar() {
  btnPlay.disabled = false;
  btnPlaySelection.disabled = false;
  btnPause.disabled = false;
  btnStop.disabled = false;
  btnSplit.disabled = false;
  btnFadeIn.disabled = false;
  btnFadeOut.disabled = false;
  btnVolDrop.disabled = false;
  btnExport.disabled = false;
  btnExportMix?.removeAttribute('disabled');
  updateUndoButtons();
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
    const maxDurationMs = Math.max(...tracks.map((t) => t.durationMs));
    infoDuration.textContent = `Duration: ${formatTime(maxDurationMs)}`;
  } else {
    infoDuration.textContent = 'Duration: --:--';
  }

  if (activeTrackId) {
    const track = engine.getTrack(activeTrackId);
    if (track) {
      const regions = track.getSelectedRegions();
      if (regions.length > 0) {
        const ranges = regions
          .map((r) => `${formatTime(r.startMs)} - ${formatTime(r.endMs)}`)
          .join(', ');
        infoSelection.textContent = `Selection: ${ranges}`;
        btnCut.disabled = false;
        btnTrim.disabled = false;
        btnExport.textContent = 'Export Selection';
      } else {
        infoSelection.textContent = 'Selection: none';
        btnCut.disabled = true;
        btnTrim.disabled = true;
        btnExport.textContent = 'Export WAV';
      }
    }
  } else {
    infoSelection.textContent = 'Selection: none';
    btnCut.disabled = true;
    btnTrim.disabled = true;
    btnExport.textContent = 'Export WAV';
  }

  updateUndoButtons();
}

function renderEffectsList(container: HTMLDivElement, track: Track) {
  container.innerHTML = '';
  const effects = track.effects.getAllEffects();
  const countSpan = container.parentElement?.querySelector('.effects-header span');
  if (countSpan) countSpan.textContent = `Effects (${effects.length})`;

  effects.forEach((eff) => {
    const el = document.createElement('div');
    el.className = 'effect-item';
    el.innerHTML = `
      <span class="eff-name">${eff.type}</span>
      <div class="eff-actions">
        <button class="btn btn-small eff-bypass ${eff.bypassed ? 'active' : ''}" title="Bypass">B</button>
        <button class="btn-remove-track eff-remove" title="Remove">\u00d7</button>
      </div>
    `;

    el.querySelector('.eff-bypass')?.addEventListener('click', (e) => {
      e.stopPropagation();
      track.effects.setBypassed(eff.id, !eff.bypassed);
      renderEffectsList(container, track);
    });

    el.querySelector('.eff-remove')?.addEventListener('click', (e) => {
      e.stopPropagation();
      track.removeEffect(eff.id);
      renderEffectsList(container, track);
    });

    container.appendChild(el);
  });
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
      <input type="text" value="${track.name}" data-field="name" />
      <button class="btn-remove-track" data-action="remove" title="Remove">\u00d7</button>
    </div>
    <div class="track-controls">
      <button class="btn btn-small btn-mute" data-action="mute">M</button>
      <button class="btn btn-small btn-solo" data-action="solo">S</button>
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
          <option value="eq">EQ</option>
          <option value="compressor">Compressor</option>
        </select>
      </div>
      <div class="effects-list"></div>
    </div>
  `;

  const nameInput = header.querySelector('[data-field="name"]') as HTMLInputElement;
  nameInput.addEventListener('change', () => {
    const t = engine?.getTrack(trackId);
    if (t) t.name = nameInput.value;
  });

  header.querySelector('[data-action="remove"]')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (engine && confirm('Remove this track?')) {
      engine.removeTrack(trackId);
      header.remove();
      if (activeTrackId === trackId) activeTrackId = null;
      renderFrame();
      updateInfoBar();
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
  effectSelect.addEventListener('change', () => {
    const t = engine?.getTrack(trackId);
    if (!t || !effectSelect.value) return;
    t.addEffect(effectSelect.value as EffectType);
    effectSelect.value = '';
    renderEffectsList(header.querySelector('.effects-list') as HTMLDivElement, t);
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
  renderFrame();
}

function updateTrackHeaders() {
  if (!engine) return;
  const trackList = document.getElementById('track-list');
  if (!trackList) return;

  for (const track of engine.getAllTracks()) {
    if (!trackList.querySelector(`[data-track-id="${track.id}"]`)) {
      const header = createTrackHeader(track.id, track);
      trackList.appendChild(header);
    }
  }
}

function renderFrame() {
  if (!renderer || !engine) return;

  const tracks = engine.getAllTracks();
  const timeline = engine.getTimeline();
  const peakProvider = engine.getPeakProvider();

  const maxDurationMs = tracks.length > 0 ? Math.max(...tracks.map((t) => t.durationMs)) : 0;
  timeline.durationMs = maxDurationMs;

  const trackLaneData = tracks.map((track) => ({
    trackId: track.id,
    trackName: track.name,
    peaks: peakProvider.getCached(track.id)?.peaks,
    durationMs: track.durationMs,
    regions: track.getSelectedRegions().map((r) => ({
      id: r.id,
      startMs: r.startMs,
      endMs: r.endMs,
      isSelected: true,
      type: 'selection' as const,
    })),
    volume: track.volume,
    muted: track.muted,
    solo: track.solo,
    color: track.color,
  }));

  renderer.setData({
    tracks: trackLaneData,
    durationMs: maxDurationMs,
    playheadMs: timeline.playheadMs,
    scrollMs: timeline.scrollMs,
    zoom: timeline.zoom,
    isPlaying,
  });
  renderer.render();
}

function handleResize() {
  if (!renderer) return;
  const rect = container.getBoundingClientRect();
  renderer.resize(rect.width, rect.height);
}

function recomputePeaks() {
  if (!engine) return;
  for (const track of engine.getAllTracks()) {
    const clip = track.getClip();
    if (!clip) continue;
    const peaks = engine.getPeakProvider().computePeaks(clip.getAudioBuffer());
    engine.getPeakProvider().setCached(track.id, peaks);
  }

  const timeline = engine.getTimeline();
  const canvasEl = renderer?.getCanvas();
  if (!canvasEl) return;
  const displayWidth = canvasEl.width / (window.devicePixelRatio || 1);
  const tracks = engine.getAllTracks();
  const maxDurationMs = tracks.length > 0 ? Math.max(...tracks.map((t) => t.durationMs)) : 0;
  if (displayWidth > 0 && maxDurationMs > 0) {
    timeline.zoom = (displayWidth * 1000) / maxDurationMs;
  }
  timeline.durationMs = maxDurationMs;
}

function initEngine() {
  engine = new KroppAudioEngine();

  renderer = new Canvas2DRenderer(container, {
    waveColor: '#4a90d9',
    selectionColor: 'rgba(255, 180, 0, 0.3)',
    playheadColor: '#ff4444',
    backgroundColor: '#0d0d1a',
    trackHeight: 200,
    timeRulerHeight: 30,
  });

  engine.on('decode:complete', ({ trackId, duration }) => {
    const durationMs = duration * 1000;

    const track = engine?.getTrack(trackId);
    if (track) {
      const clip = track.getClip();
      if (clip) {
        const peakProvider = engine?.getPeakProvider();
        if (peakProvider) {
          const peaks = peakProvider.computePeaks(clip.getAudioBuffer());
          peakProvider.setCached(trackId, peaks);
        }
      }
    }

    const timeline = engine?.getTimeline();
    const canvasEl = renderer?.getCanvas();
    if (!timeline || !canvasEl) return;
    const displayWidth = canvasEl.width / (window.devicePixelRatio || 1);
    if (displayWidth > 0 && durationMs > 0) {
      timeline.zoom = (displayWidth * 1000) / durationMs;
    }

    updateTrackHeaders();
    setActiveTrack(trackId);
    updateInfoBar();
    enableToolbar();
    handleResize();
    renderFrame();
    infoStatus.textContent = `Loaded (${formatTime(durationMs)})`;
  });

  engine.on('decode:error', ({ error }) => {
    infoStatus.textContent = `Error: ${error.message}`;
    loading.hidden = true;
  });

  engine.on('selection:changed', () => {
    updateInfoBar();
    renderFrame();
  });

  engine.on('selections:changed', () => {
    updateInfoBar();
    renderFrame();
  });

  engine.on('selections:cleared', () => {
    updateInfoBar();
    renderFrame();
  });

  engine.on('playback:time', ({ timeMs }) => {
    infoTime.textContent = formatTime(timeMs);
    renderFrame();
  });

  engine.on('playback:started', () => {
    isPlaying = true;
    infoStatus.textContent = 'Playing...';
  });

  engine.on('playback:paused', () => {
    isPlaying = false;
    infoStatus.textContent = 'Paused';
    renderFrame();
  });

  engine.on('playback:stopped', () => {
    isPlaying = false;
    infoTime.textContent = '00:00.000';
    infoStatus.textContent = 'Stopped';
    renderFrame();
  });

  engine.on('playback:ended', () => {
    isPlaying = false;
    infoStatus.textContent = 'Finished';
    renderFrame();
  });

  engine.on('edit:cut', () => {
    infoStatus.textContent = 'Cut applied';
    recomputePeaks();
    renderFrame();
    updateInfoBar();
  });

  engine.on('edit:trim', () => {
    infoStatus.textContent = 'Trim applied';
    recomputePeaks();
    renderFrame();
    updateInfoBar();
  });

  engine.on('edit:undo', () => {
    infoStatus.textContent = 'Undo';
    recomputePeaks();
    renderFrame();
    updateInfoBar();
  });

  engine.on('edit:redo', () => {
    infoStatus.textContent = 'Redo';
    recomputePeaks();
    renderFrame();
    updateInfoBar();
  });

  engine.on('export:complete', ({ blob }) => {
    downloadBlob(blob, 'kropp-audio-export.wav');
    infoStatus.textContent = 'Export complete!';
  });

  engine.on('export:error', ({ error }) => {
    infoStatus.textContent = `Export error: ${error.message}`;
  });

  engine.on('track:added', () => updateTrackHeaders());
  engine.on('track:removed', () => {
    updateTrackHeaders();
    renderFrame();
  });
  engine.on('track:reordered', () => updateTrackHeaders());
  (window as Window & { kroppEngine?: KroppAudioEngine }).kroppEngine = engine;
}

fileInput.addEventListener('change', async (e) => {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file || !engine) return;

  loading.hidden = false;
  infoStatus.textContent = 'Decoding...';

  try {
    const track = await engine.addTrackFromFile(file);
    fileName.textContent = file.name;
    updateTrackHeaders();
    setActiveTrack(track.id);
  } catch (err) {
    infoStatus.textContent = `Error: ${(err as Error).message}`;
  } finally {
    loading.hidden = true;
    fileInput.value = '';
  }
});

btnPlay.addEventListener('click', () => engine?.play());
btnPlaySelection.addEventListener('click', () => engine?.playSelection());
btnPause.addEventListener('click', () => engine?.pause());
btnStop.addEventListener('click', () => engine?.stop());

btnCut.addEventListener('click', () => {
  if (!engine || !activeTrackId) return;
  const track = engine.getTrack(activeTrackId);
  if (track && track.getSelectedRegions().length > 0) {
    track.cut();
  }
});

btnTrim.addEventListener('click', () => {
  if (!engine || !activeTrackId) return;
  const track = engine.getTrack(activeTrackId);
  if (track && track.getSelectedRegions().length > 0) {
    track.trim();
  }
});

btnSplit.addEventListener('click', () => {
  if (!engine || !activeTrackId) return;
  const track = engine.getTrack(activeTrackId);
  if (track) {
    try {
      const [clip1, clip2] = track.split(engine.getTimeline().playheadMs);
      track.setClip(clip1);

      const newTrack = engine.addTrack(clip2, { name: `${track.name} (Split)` });

      const peakProvider = engine.getPeakProvider();
      peakProvider.setCached(track.id, peakProvider.computePeaks(clip1.getAudioBuffer()));
      peakProvider.setCached(newTrack.id, peakProvider.computePeaks(clip2.getAudioBuffer()));

      renderFrame();
      updateInfoBar();
      infoStatus.textContent = 'Track split successfully';
    } catch (err) {
      infoStatus.textContent = `Split error: ${(err as Error).message}`;
    }
  }
});

btnFadeIn.addEventListener('click', () => {
  if (!engine || !activeTrackId) return;
  const track = engine.getTrack(activeTrackId);
  if (track) {
    track.setFadeIn(2000, 'linear');
    renderFrame();
    infoStatus.textContent = 'Fade In applied';
  }
});

btnFadeOut.addEventListener('click', () => {
  if (!engine || !activeTrackId) return;
  const track = engine.getTrack(activeTrackId);
  if (track) {
    track.setFadeOut(2000, 'linear');
    renderFrame();
    infoStatus.textContent = 'Fade Out applied';
  }
});

btnVolDrop.addEventListener('click', () => {
  if (!engine || !activeTrackId) return;
  const track = engine.getTrack(activeTrackId);
  if (track) {
    const start = engine.getTimeline().playheadMs;
    // Simple ducking automation example
    track.addVolumePoint(start, track.volume);
    track.addVolumePoint(start + 500, track.volume * 0.2);
    track.addVolumePoint(start + 2500, track.volume * 0.2);
    track.addVolumePoint(start + 3000, track.volume);
    infoStatus.textContent = 'Volume drop automation added';
  }
});

btnUndo.addEventListener('click', () => {
  engine?.undo();
  updateUndoButtons();
});

btnRedo.addEventListener('click', () => {
  engine?.redo();
  updateUndoButtons();
});

btnExport.addEventListener('click', async (e) => {
  if (!engine || !activeTrackId) return;

  const track = engine.getTrack(activeTrackId);
  const regions = track?.getSelectedRegions() ?? [];
  const bitDepth = (e as MouseEvent).shiftKey ? 24 : 16;

  infoStatus.textContent = 'Exporting...';
  try {
    if (regions.length > 0) {
      const startMs = Math.min(...regions.map((r) => r.startMs));
      const endMs = Math.max(...regions.map((r) => r.endMs));
      await engine.exportWAV({ bitDepth, region: { startMs, endMs } });
      infoStatus.textContent = `Exported ${bitDepth}-bit selection!`;
    } else {
      await engine.exportWAV({ bitDepth });
      infoStatus.textContent = `Exported ${bitDepth}-bit WAV!`;
    }
  } catch (err) {
    infoStatus.textContent = `Export error: ${(err as Error).message}`;
  }
});

document.getElementById('btn-add-track')?.addEventListener('click', () => fileInput.click());

btnExportMix?.addEventListener('click', async () => {
  if (!engine) return;
  infoStatus.textContent = 'Exporting mixdown...';
  try {
    await engine.exportWAV({ bitDepth: 16, mixdown: true });
    infoStatus.textContent = 'Mixdown exported!';
  } catch (err) {
    infoStatus.textContent = `Export error: ${(err as Error).message}`;
  }
});

const btnZoomIn = document.getElementById('btn-zoom-in') as HTMLButtonElement;
const btnZoomOut = document.getElementById('btn-zoom-out') as HTMLButtonElement;
const btnZoomFit = document.getElementById('btn-zoom-fit') as HTMLButtonElement;

let isDragging = false;
let dragStartTime = 0;
let dragStartPx = 0;
let currentDragMode: 'create' | 'move-left' | 'move-right' | 'move-body' = 'create';
let currentDragRegionId: string | null = null;

const HANDLE_THRESHOLD_PX = 8;

function detectHandleAt(
  x: number,
  track: { getSelectedRegions(): Array<{ id: string; startMs: number; endMs: number }> },
): { mode: 'move-left' | 'move-right' | 'move-body'; regionId: string } | null {
  if (!engine || !renderer) return null;
  const timeline = engine.getTimeline();
  const zoom = timeline.zoom;
  const pixelsPerMs = zoom / 1000;
  const regions = track.getSelectedRegions();

  for (const region of regions) {
    const leftEdgePx = (region.startMs - timeline.scrollMs) * pixelsPerMs;
    const rightEdgePx = (region.endMs - timeline.scrollMs) * pixelsPerMs;

    if (Math.abs(x - leftEdgePx) < HANDLE_THRESHOLD_PX) {
      return { mode: 'move-left', regionId: region.id };
    }
    if (Math.abs(x - rightEdgePx) < HANDLE_THRESHOLD_PX) {
      return { mode: 'move-right', regionId: region.id };
    }
    if (x > leftEdgePx + HANDLE_THRESHOLD_PX && x < rightEdgePx - HANDLE_THRESHOLD_PX) {
      return { mode: 'move-body', regionId: region.id };
    }
  }
  return null;
}

function setupCanvasInteraction() {
  const canvasEl = renderer?.getCanvas();
  if (!canvasEl) return;

  canvasEl.addEventListener(
    'wheel',
    (e: WheelEvent) => {
      e.preventDefault();
      if (!engine || !renderer) return;

      const timeline = engine.getTimeline();
      const rect = canvasEl.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;

      const timeAtMouse = renderer.getTimeFromX(mouseX);

      const zoomFactor = e.deltaY < 0 ? 1.2 : 1 / 1.2;
      const newZoom = Math.max(0.01, Math.min(1000, timeline.zoom * zoomFactor));
      timeline.zoom = newZoom;

      const newScrollMs = Math.max(0, timeAtMouse - (mouseX * 1000) / newZoom);
      timeline.scrollMs = newScrollMs;

      renderFrame();
    },
    { passive: false },
  );

  canvasEl.addEventListener('mousedown', (e: MouseEvent) => {
    if (!engine || !renderer || !activeTrackId) return;
    const rect = canvasEl.getBoundingClientRect();
    const x = e.clientX - rect.left;

    const track = engine.getTrack(activeTrackId);
    if (!track) return;

    const timeMs = renderer.getTimeFromX(x);

    const handle = detectHandleAt(x, track);

    if (handle) {
      isDragging = true;
      currentDragMode = handle.mode;
      currentDragRegionId = handle.regionId;
      dragStartTime = timeMs;
      dragStartPx = x;
    } else {
      isDragging = true;
      currentDragMode = 'create';
      currentDragRegionId = null;
      dragStartTime = timeMs;
      dragStartPx = x;

      if (e.shiftKey) {
        track.addSelection(timeMs, timeMs);
      } else {
        track.setSelection(timeMs, timeMs);
      }
    }
  });

  canvasEl.addEventListener('mousemove', (e: MouseEvent) => {
    if (!engine || !renderer || !activeTrackId) return;
    const rect = canvasEl.getBoundingClientRect();
    const x = e.clientX - rect.left;

    if (!isDragging) {
      const track = engine.getTrack(activeTrackId);
      if (track) {
        const handle = detectHandleAt(x, track);
        if (handle) {
          canvasEl.style.cursor = handle.mode === 'move-body' ? 'grab' : 'ew-resize';
        } else {
          canvasEl.style.cursor = 'crosshair';
        }
      }
      return;
    }

    const timeMs = renderer.getTimeFromX(x);
    const track = engine.getTrack(activeTrackId);
    if (!track) return;

    const regionMgr = track.regions;

    if (currentDragMode === 'create') {
      const start = Math.min(dragStartTime, timeMs);
      const end = Math.max(dragStartTime, timeMs);
      const regions = track.getSelectedRegions();
      if (regions.length > 0) {
        const last = regions[regions.length - 1];
        regionMgr.updateRegion(last.id, { startMs: start, endMs: end });
      }
    } else if (currentDragRegionId) {
      const region = regionMgr.getRegion(currentDragRegionId);
      if (!region) return;

      if (currentDragMode === 'move-left') {
        const newStart = Math.min(timeMs, region.endMs - 1);
        regionMgr.updateRegion(currentDragRegionId, { startMs: Math.max(0, newStart) });
      } else if (currentDragMode === 'move-right') {
        const newEnd = Math.max(timeMs, region.startMs + 1);
        regionMgr.updateRegion(currentDragRegionId, { endMs: newEnd });
      } else if (currentDragMode === 'move-body') {
        const delta = timeMs - dragStartTime;
        regionMgr.moveRegion(currentDragRegionId, delta);
        dragStartTime = timeMs;
      }
    }

    renderFrame();
    updateInfoBar();
  });

  canvasEl.addEventListener('mouseup', (e: MouseEvent) => {
    if (!isDragging || !engine || !renderer || !activeTrackId) return;

    const rect = canvasEl.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const dragDistance = Math.abs(x - dragStartPx);

    if (dragDistance < 3 && currentDragMode === 'create') {
      const timeMs = renderer.getTimeFromX(x);
      const timeline = engine.getTimeline();
      const track = engine.getTrack(activeTrackId);
      const maxMs = track?.durationMs ?? 0;
      timeline.playheadMs = Math.max(0, Math.min(timeMs, maxMs));
      infoTime.textContent = formatTime(timeline.playheadMs);
      renderFrame();
    }

    isDragging = false;
    currentDragMode = 'create';
    currentDragRegionId = null;
  });

  canvasEl.addEventListener('mouseleave', () => {
    isDragging = false;
    currentDragMode = 'create';
    currentDragRegionId = null;
  });

  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (!engine) return;
    const timeline = engine.getTimeline();

    if (activeTrackId) {
      const track = engine.getTrack(activeTrackId);
      if (track) {
        if (e.key === 'Escape') {
          track.clearSelections();
          renderFrame();
          updateInfoBar();
          return;
        }

        if (e.key === 'Delete' || e.key === 'Backspace') {
          if (track.getSelectedRegions().length > 0) {
            track.cut();
          }
          return;
        }
      }
    }

    if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
      e.preventDefault();
      engine.undo();
      return;
    }

    if ((e.ctrlKey || e.metaKey) && ((e.key === 'Z' && e.shiftKey) || e.key === 'y')) {
      e.preventDefault();
      engine.redo();
      return;
    }

    if (e.key === ' ' && e.target === document.body) {
      e.preventDefault();
      if (isPlaying) {
        engine.pause();
      } else {
        engine.play();
      }
      return;
    }

    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const canvasRef = renderer?.getCanvas();
      if (!canvasRef) return;
      const displayWidth = canvasRef.width / (window.devicePixelRatio || 1);
      const scrollAmount = (displayWidth * 0.1 * 1000) / timeline.zoom;
      if (e.key === 'ArrowLeft') {
        timeline.scrollMs = Math.max(0, timeline.scrollMs - scrollAmount);
      } else {
        timeline.scrollMs = timeline.scrollMs + scrollAmount;
      }
      renderFrame();
    }
  });

  btnZoomIn.addEventListener('click', () => {
    if (!engine) return;
    engine.getTimeline().zoom *= 1.5;
    renderFrame();
  });

  btnZoomOut.addEventListener('click', () => {
    if (!engine) return;
    engine.getTimeline().zoom /= 1.5;
    renderFrame();
  });

  btnZoomFit.addEventListener('click', () => {
    if (!engine) return;
    const tracks = engine.getAllTracks();
    const maxDurationMs = tracks.length > 0 ? Math.max(...tracks.map((t) => t.durationMs)) : 0;
    const canvasRef = renderer?.getCanvas();
    if (!canvasRef) return;
    const displayWidth = canvasRef.width / (window.devicePixelRatio || 1);
    const timeline = engine.getTimeline();
    if (maxDurationMs > 0 && displayWidth > 0) {
      timeline.zoom = (displayWidth * 1000) / maxDurationMs;
      timeline.scrollMs = 0;
    }
    renderFrame();
  });
}

window.addEventListener('resize', () => {
  handleResize();
  renderFrame();
});

initEngine();
handleResize();
setupCanvasInteraction();
infoStatus.textContent = 'Ready \u2014 Open an audio file to begin';
