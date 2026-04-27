import type { ExportOptions, KroppAudioEngineOptions } from '@kropp-audio/core';
import { KroppAudioEngine } from '@kropp-audio/core';
import { onMounted, onUnmounted, type Ref, ref } from 'vue';

export interface UseKroppAudioOptions extends KroppAudioEngineOptions {}

export function useKroppAudio(options?: UseKroppAudioOptions) {
  const engine: Ref<KroppAudioEngine | null> = ref(null);
  const isReady = ref(false);
  const isPlaying = ref(false);

  onMounted(() => {
    engine.value = new KroppAudioEngine(options);

    engine.value.on('playback:started', () => {
      isPlaying.value = true;
    });
    engine.value.on('playback:stopped', () => {
      isPlaying.value = false;
    });
    engine.value.on('playback:ended', () => {
      isPlaying.value = false;
    });

    isReady.value = true;
  });

  onUnmounted(() => {
    engine.value?.destroy();
    engine.value = null;
    isReady.value = false;
  });

  async function addTrackFromFile(file: File) {
    return engine.value?.addTrackFromFile(file);
  }

  async function play() {
    return engine.value?.play();
  }
  function pause() {
    engine.value?.pause();
  }
  function stop() {
    engine.value?.stop();
  }
  function undo() {
    return engine.value?.undo();
  }
  function redo() {
    return engine.value?.redo();
  }
  async function exportWAV(opts?: ExportOptions) {
    return engine.value?.exportWAV(opts);
  }

  return {
    engine,
    isReady,
    isPlaying,
    addTrackFromFile,
    play,
    pause,
    stop,
    undo,
    redo,
    exportWAV,
  };
}
